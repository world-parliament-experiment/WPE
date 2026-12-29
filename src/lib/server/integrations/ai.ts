import { config } from '../config.js';

export interface ModerationResult {
	allowed: boolean;
	reason?: string;
}

/**
 * AI assistant integration (stub). The legacy app used Gemini for content moderation,
 * AI agent personas and avatar generation. Plug a real provider in here via AI_PROVIDER.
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
