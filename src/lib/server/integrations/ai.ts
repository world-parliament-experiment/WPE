import { excerpt } from '../../text.js';
import { config } from '../config.js';
import { isPersona, PERSONAS, type PersonaKey } from './personas.js';

export interface ModerationResult {
	allowed: boolean;
	reason?: string;
}

/**
 * AI assistant integration. Moderation is still the local stub; plug a real provider in here via
 * AI_PROVIDER. The proposal drafting assistant below uses Gemini like the legacy app.
 */
export interface AiAssistant {
	moderate(text: string): Promise<ModerationResult>;
	summarize(text: string): Promise<string | null>;
}

/** Conservative local fallback: blocks only obvious spam patterns, never calls out. */
class LocalAssistant implements AiAssistant {
	async moderate(text: string): Promise<ModerationResult> {
		const links = text.match(/https?:\/\//gi)?.length ?? 0;
		if (links > 8) return { allowed: false, reason: 'too_many_links' };
		if (/(.)\1{30,}/.test(text)) return { allowed: false, reason: 'repetition' };
		return { allowed: true };
	}

	async summarize(): Promise<string | null> {
		return null;
	}
}

class GeminiAssistant extends LocalAssistant {
	// TODO: call the Gemini API (config.ai.geminiApiKey) for moderation and summaries.
}

export const aiAssistant: AiAssistant =
	config.ai.provider === 'gemini' && config.ai.geminiApiKey ? new GeminiAssistant() : new LocalAssistant();

// ---------------------------------------------------------------- Gemini

export class AiError extends Error {}

/** The legacy app's placeholder value: treated as "not configured". */
const PLACEHOLDER_KEY = 'your_api_key_here';

export const aiDraftingEnabled = () =>
	config.ai.provider === 'gemini' && !!config.ai.geminiApiKey && config.ai.geminiApiKey !== PLACEHOLDER_KEY;

/** One request to the Gemini API (generateContent), with the same settings as the legacy app. */
async function gemini(systemPrompt: string, prompt: string, { json = false } = {}): Promise<string> {
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${config.ai.geminiModel}:generateContent`;
	const res = await fetch(url, {
		method: 'POST',
		// The key goes in a header, not the URL, so it never ends up in proxy or error logs.
		headers: { 'content-type': 'application/json', 'x-goog-api-key': config.ai.geminiApiKey },
		body: JSON.stringify({
			system_instruction: { parts: [{ text: systemPrompt }] },
			contents: [{ role: 'user', parts: [{ text: prompt }] }],
			generationConfig: {
				temperature: 0.7,
				topK: 40,
				topP: 0.95,
				maxOutputTokens: 8192,
				// "Thinking" would use up the output budget and slow drafts down; plain drafting doesn't need it.
				// Only flash models allow switching it off (pro models reject a budget of 0).
				...(/flash/.test(config.ai.geminiModel) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
				...(json ? { responseMimeType: 'application/json' } : {})
			}
		}),
		signal: AbortSignal.timeout(90_000)
	});
	const data = (await res.json().catch(() => ({}))) as {
		error?: { message?: string };
		candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
		promptFeedback?: { blockReason?: string };
	};
	if (!res.ok) throw new AiError(`Gemini ${res.status}: ${data.error?.message ?? res.statusText}`);
	const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
	if (!text.trim()) {
		const reason = data.promptFeedback?.blockReason ?? data.candidates?.[0]?.finishReason ?? 'empty response';
		throw new AiError(`Gemini returned no text (${reason})`);
	}
	return text;
}

// ---------------------------------------------------------------- proposal drafting assistant

export const MAX_SUMMARY = 280;
export const MAX_BODY = 20_000;

/** The personas offered in the drafting assistant. */
export const draftingPersonas = () =>
	Object.entries(PERSONAS).map(([key, p]) => ({ key, name: p.name, description: p.description }));

/** Proposals are stored as plain text (paragraphs, line breaks, links), so leftover Markdown is removed. */
export function plainText(text: string): string {
	return text
		.replace(/\r\n?/g, '\n')
		.replace(/^```\w*\n?|\n?```$/g, '')
		.replace(/^#{1,6}\s+/gm, '')
		.replace(/\*\*(.+?)\*\*|__(.+?)__/g, '$1$2')
		.replace(/(^|[\s(])\*(\S[^*\n]*?)\*(?=[\s).,;:!?]|$)/gm, '$1$2')
		.replace(/^\s*[*•]\s+/gm, '– ')
		.replace(/^\s*-\s+/gm, '– ')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** Like the legacy cleanJson(): models sometimes wrap JSON in prose or code fences. */
function parseJsonObject(text: string): Record<string, unknown> | null {
	const start = text.indexOf('{');
	const end = text.lastIndexOf('}');
	if (start < 0 || end <= start) return null;
	try {
		const value = JSON.parse(text.slice(start, end + 1));
		return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/**
 * Draft the summary and text of a proposal from a topic (the title the person typed) and optional notes
 * (whatever is already in the text field), from the perspective of one of the personas.
 */
export async function draftProposal({
	topic,
	notes = '',
	persona = 'neutral',
	area
}: {
	topic: string;
	notes?: string;
	persona?: string;
	/** Name of the WPE topic the proposal is filed under, e.g. "Climate" or "Germany". */
	area?: string;
}): Promise<{ summary: string; body: string; persona: PersonaKey }> {
	if (!aiDraftingEnabled())
		throw new AiError('The AI drafting assistant is not configured (AI_PROVIDER, GEMINI_API_KEY).');
	const key: PersonaKey = isPersona(persona) ? persona : 'neutral';
	const p = PERSONAS[key];
	const prompt = [
		`Based on your persona as ${p.name}, draft a legislative proposal for the World Parliament about: ${topic}.`,
		area ? `It is filed under the topic area "${area}".` : '',
		notes.trim()
			? `Use the following notes or earlier draft by the author as the basis, keep their intent and improve them:\n"""\n${notes.trim().slice(0, 8000)}\n"""`
			: '',
		'Write a professional, structured and comprehensive draft of the proposal.',
		'You MUST respond with a JSON object: {"summary": "...", "body": "..."}.',
		`"summary": one or two sentences that tell readers what the proposal wants, at most ${MAX_SUMMARY} characters.`,
		'"body": the full proposal as PLAIN TEXT without any Markdown (no #, *, ** or _ characters): a short preamble, then numbered sections, each section title on its own line (e.g. "1. Purpose"), paragraphs separated by a blank line, list items on their own lines starting with "– ". At most 12,000 characters.',
		'Write both in the same language as the topic. Return ONLY the raw JSON, without any introduction or closing remarks.'
	]
		.filter(Boolean)
		.join('\n\n');

	const raw = await gemini(p.systemPrompt, prompt, { json: true });
	const data = parseJsonObject(raw);
	const body = typeof data?.body === 'string' ? data.body : data ? '' : raw;
	if (!body.trim()) throw new AiError('Gemini returned a draft without text');
	const summary = typeof data?.summary === 'string' ? plainText(data.summary) : '';
	return {
		summary: summary.length > MAX_SUMMARY ? excerpt(summary, MAX_SUMMARY - 1) : summary,
		body: plainText(body).slice(0, MAX_BODY),
		persona: key
	};
}
