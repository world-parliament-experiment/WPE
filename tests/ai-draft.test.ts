import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { config } from '../src/lib/server/config.js';
import { closeDatabase, db, runMigrations } from '../src/lib/server/db/index.js';
import { categories, users } from '../src/lib/server/db/schema.js';
import { AiError, aiDraftingEnabled, draftProposal, plainText } from '../src/lib/server/integrations/ai.js';
import { PERSONAS } from '../src/lib/server/integrations/personas.js';

type Call = { url: string; headers: Record<string, string>; body: any };
let calls: Call[] = [];

/** Fake Gemini: answers with `reply` (the model's text) or a raw Response. */
function stubGemini(reply: string | (() => Response)) {
	calls = [];
	vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
		calls.push({
			url: String(input),
			headers: init.headers as Record<string, string>,
			body: JSON.parse(String(init.body))
		});
		if (typeof reply === 'function') return reply();
		return new Response(
			JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] }, finishReason: 'STOP' }] }),
			{
				status: 200,
				headers: { 'content-type': 'application/json' }
			}
		);
	});
}

const draftJson = (summary: string, body: string) => JSON.stringify({ summary, body });
const BODY =
	'1. Purpose\n\nEvery country sets a carbon price.\n\n2. Measures\n\n– A floor of 50 USD per tonne\n– Revenue goes back to citizens';

let categoryId: number;
let verified: {
	id: number;
	username: string;
	role: 'user';
	isAi: boolean;
	emailVerifiedAt: Date;
	phoneVerifiedAt: Date | null;
};

beforeAll(async () => {
	await runMigrations();
	[{ id: categoryId }] = await db.insert(categories).values({ name: 'Climate', slug: 'climate' }).returning();
	const [u] = await db
		.insert(users)
		.values({
			username: 'drafter',
			displayName: 'Drafter',
			email: 'd@example.org',
			passwordHash: 'x',
			emailVerifiedAt: new Date()
		})
		.returning();
	verified = {
		id: u.id,
		username: u.username,
		role: 'user',
		isAi: false,
		emailVerifiedAt: u.emailVerifiedAt!,
		phoneVerifiedAt: null
	};
	Object.assign(config.ai, { provider: 'gemini', geminiApiKey: 'test-key', geminiModel: 'gemini-2.5-flash' });
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

afterAll(() => {
	Object.assign(config.ai, { provider: 'none', geminiApiKey: '' });
	return closeDatabase();
});

describe('plainText', () => {
	it('removes Markdown the model may still produce', () => {
		expect(plainText('## 1. Purpose\n**Bold** and *italic* text\n- item\n* other\n\n\n\nEnd')).toBe(
			'1. Purpose\nBold and italic text\n– item\n– other\n\nEnd'
		);
		expect(plainText('Rates of 5*3 stay')).toBe('Rates of 5*3 stay');
	});
});

describe('draftProposal', () => {
	it('asks Gemini like the legacy app, in the persona’s voice, and returns plain text', async () => {
		stubGemini(draftJson('A global carbon price.', BODY));
		const draft = await draftProposal({
			topic: 'A global carbon price',
			notes: '- floor price\n- dividend',
			persona: 'environmentalist',
			area: 'Climate'
		});
		expect(draft).toEqual({ summary: 'A global carbon price.', body: BODY, persona: 'environmentalist' });

		const [call] = calls;
		expect(call.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
		expect(call.url).not.toContain('test-key');
		expect(call.headers['x-goog-api-key']).toBe('test-key');
		expect(call.body.system_instruction.parts[0].text).toBe(PERSONAS.environmentalist.systemPrompt);
		expect(call.body.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
		expect(call.body.generationConfig).toMatchObject({
			temperature: 0.7,
			topK: 40,
			topP: 0.95,
			responseMimeType: 'application/json'
		});
		const prompt: string = call.body.contents[0].parts[0].text;
		expect(prompt).toContain(`persona as ${PERSONAS.environmentalist.name}`);
		expect(prompt).toContain('about: A global carbon price.');
		expect(prompt).toContain('topic area "Climate"');
		expect(prompt).toContain('- floor price\n- dividend');
	});

	it('falls back to the neutral drafter for unknown personas (the old menu offered "socialist")', async () => {
		stubGemini(draftJson('S', BODY));
		expect((await draftProposal({ topic: 'Topic', persona: 'socialist' })).persona).toBe('neutral');
		expect(calls[0].body.system_instruction.parts[0].text).toBe(PERSONAS.neutral.systemPrompt);
	});

	it('copes with code fences, Markdown and over-long summaries', async () => {
		stubGemini('```json\n' + draftJson('x'.repeat(400), '### Section\n**Text**') + '\n```');
		const draft = await draftProposal({ topic: 'Topic' });
		expect(draft.body).toBe('Section\nText');
		expect(draft.summary.length).toBeLessThanOrEqual(280);
	});

	it('uses the raw text when the model ignores the JSON format', async () => {
		stubGemini('# Proposal\nJust text, no JSON.');
		expect(await draftProposal({ topic: 'Topic' })).toMatchObject({
			summary: '',
			body: 'Proposal\nJust text, no JSON.'
		});
	});

	it('reports API errors and blocked or empty answers', async () => {
		stubGemini(() => new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 }));
		await expect(draftProposal({ topic: 'Topic' })).rejects.toThrow(/Gemini 400: API key not valid/);
		stubGemini(() => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 }));
		await expect(draftProposal({ topic: 'Topic' })).rejects.toThrow(/no text \(SAFETY\)/);
	});

	it('is off unless Gemini is configured; the legacy placeholder key counts as not configured', async () => {
		Object.assign(config.ai, { geminiApiKey: 'your_api_key_here' });
		expect(aiDraftingEnabled()).toBe(false);
		await expect(draftProposal({ topic: 'Topic' })).rejects.toBeInstanceOf(AiError);
		Object.assign(config.ai, { provider: 'none', geminiApiKey: 'test-key' });
		expect(aiDraftingEnabled()).toBe(false);
		Object.assign(config.ai, { provider: 'gemini' });
		expect(aiDraftingEnabled()).toBe(true);
	});
});

describe('new proposal page', () => {
	const event = (user: object | null, form: Record<string, string>) => {
		const body = new FormData();
		for (const [k, v] of Object.entries(form)) body.set(k, v);
		return {
			url: new URL('http://localhost/initiatives/new'),
			cookies: { get: () => undefined, set: () => {}, delete: () => {} },
			locals: { user, locale: 'en' },
			request: new Request('http://localhost/initiatives/new', { method: 'POST', body }),
			getClientAddress: () => '127.0.0.1'
		} as never;
	};
	async function outcome(run: () => unknown) {
		try {
			return { result: (await run()) as any };
		} catch (err) {
			if (err && typeof err === 'object' && 'location' in err) return { redirect: String(err.location) };
			throw err;
		}
	}

	it('offers the seven legacy personas only when Gemini is configured', async () => {
		const page = await import('../src/routes/initiatives/new/+page.server.js');
		const data = (await page.load(event(verified, {}))) as any;
		expect(data.ai.personas.map((p: { key: string }) => p.key)).toEqual(Object.keys(PERSONAS));
		Object.assign(config.ai, { provider: 'none' });
		expect(((await page.load(event(verified, {}))) as any).ai).toBeNull();
		Object.assign(config.ai, { provider: 'gemini' });
	});

	it('fills summary and text, keeps the title, and publishes nothing', async () => {
		const page = await import('../src/routes/initiatives/new/+page.server.js');
		stubGemini(draftJson('A global carbon price.', BODY));
		const { result } = await outcome(() =>
			page.actions.draft(
				event(verified, {
					title: 'A global carbon price',
					categoryId: String(categoryId),
					persona: 'libertarian',
					body: ''
				})
			)
		);
		expect(result).toMatchObject({
			drafted: true,
			persona: 'libertarian',
			values: { title: 'A global carbon price', summary: 'A global carbon price.', body: BODY, categoryId }
		});
		expect(calls[0].body.contents[0].parts[0].text).toContain('topic area "Climate"');
	});

	it('needs a title, a verified account and stays within the limits', async () => {
		const page = await import('../src/routes/initiatives/new/+page.server.js');
		stubGemini(draftJson('S', BODY));
		expect((await outcome(() => page.actions.draft(event(verified, { title: '' })))).result).toMatchObject({
			status: 400,
			data: { errors: { title: 'propose.ai.needTopic' } }
		});
		const unverified = { ...verified, id: verified.id + 1000, emailVerifiedAt: null };
		expect(
			(await outcome(() => page.actions.draft(event(unverified, { title: 'A good topic' })))).result
		).toMatchObject({ status: 403 });

		const limited = { ...verified, id: verified.id + 2000 };
		for (let i = 0; i < 10; i++) await page.actions.draft(event(limited, { title: 'A good topic' }));
		expect((await outcome(() => page.actions.draft(event(limited, { title: 'A good topic' })))).result).toMatchObject({
			status: 429,
			data: { errors: { form: 'propose.ai.limit' } }
		});
		expect(calls).toHaveLength(10);
	});

	it('shows a friendly error when Gemini fails and keeps what was typed', async () => {
		const page = await import('../src/routes/initiatives/new/+page.server.js');
		vi.spyOn(console, 'error').mockImplementation(() => {});
		stubGemini(() => new Response('{}', { status: 503 }));
		const { result } = await outcome(() =>
			page.actions.draft(event({ ...verified, id: verified.id + 3000 }, { title: 'A good topic', body: 'my notes' }))
		);
		expect(result).toMatchObject({
			status: 502,
			data: { errors: { form: 'propose.ai.failed' }, values: { body: 'my notes' } }
		});
	});

	it('still publishes through the renamed "publish" action', async () => {
		const page = await import('../src/routes/initiatives/new/+page.server.js');
		const { redirect } = await outcome(() =>
			page.actions.publish(
				event(verified, {
					title: 'A global carbon price for everyone',
					categoryId: String(categoryId),
					body: BODY + ' '.repeat(10) + 'More.'
				})
			)
		);
		expect(redirect).toMatch(/^\/initiatives\/a-global-carbon-price/);
	});
});
