import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { config } from '../src/lib/server/config.js';
import { closeDatabase, db, runMigrations } from '../src/lib/server/db/index.js';
import {
	categories,
	initiatives,
	integrationTokens,
	socialPosts,
	users,
	votings
} from '../src/lib/server/db/schema.js';
import { checkFacebookToken } from '../src/lib/server/integrations/facebook.js';
import {
	connectLinkedIn,
	linkedInAuthorizeUrl,
	linkedInTokens,
	linkedInVersionSunset,
	refreshLinkedIn
} from '../src/lib/server/integrations/linkedin.js';
import {
	maintainSocial,
	processSocialQueue,
	retryFailedPosts,
	socialStatus
} from '../src/lib/server/integrations/social.js';
import { createInitiative } from '../src/lib/server/initiatives.js';
import { castBallot, tallyVoting } from '../src/lib/server/voting/service.js';

type Call = { url: string; init: RequestInit };
const DAY = 86_400_000;
let calls: Call[] = [];
let globalId: number;
let nationalId: number;
let authorId: number;

const json = (body: unknown, init: ResponseInit = {}) =>
	new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });

/** Fake LinkedIn/Facebook endpoints; `overrides` replace single routes by URL fragment. */
function stubNetworks(overrides: Record<string, () => Response> = {}) {
	calls = [];
	vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
		const url = String(input);
		calls.push({ url, init });
		for (const [fragment, respond] of Object.entries(overrides)) if (url.includes(fragment)) return respond();
		if (url.includes('/oauth/v2/accessToken')) {
			return json({
				access_token: 'rotated-access',
				expires_in: 60 * 86_400,
				refresh_token: 'env-refresh',
				refresh_token_expires_in: 300 * 86_400
			});
		}
		if (url.includes('/rest/images?action=initializeUpload')) {
			return json({ value: { uploadUrl: 'https://upload.linkedin.test/abc', image: 'urn:li:image:42' } });
		}
		if (url.startsWith('https://upload.linkedin.test/')) return new Response(null, { status: 201 });
		if (url.endsWith('/rest/posts')) {
			return new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:7' } });
		}
		if (url.includes('graph.facebook.com')) return json({ id: '123_456' });
		return new Response('unexpected', { status: 404 });
	});
}

const posts = () => db.select().from(socialPosts).orderBy(socialPosts.id);
const headers = (c: Call) => c.init.headers as Record<string, string>;

async function propose(title: string, categoryId = globalId) {
	return createInitiative({
		authorId,
		categoryId,
		title,
		summary: 'A short summary.',
		body: 'Body',
		skipModeration: true
	});
}

beforeAll(async () => {
	await runMigrations();
	[{ id: globalId }] = await db.insert(categories).values({ name: 'Human rights', slug: 'human-rights' }).returning();
	[{ id: nationalId }] = await db
		.insert(categories)
		.values({ name: 'France', slug: 'france', scope: 'national', countryCode: 'FR' })
		.returning();
	[{ id: authorId }] = await db
		.insert(users)
		.values({
			username: 'borchert',
			displayName: 'Borchert',
			email: 'b@example.org',
			passwordHash: 'x',
			emailVerifiedAt: new Date()
		})
		.returning();
	Object.assign(config.social.linkedin, {
		organization: '1234',
		accessToken: 'env-access',
		refreshToken: 'env-refresh',
		clientId: 'client',
		clientSecret: 'secret',
		apiVersion: '202611'
	});
	Object.assign(config.social.facebook, { pageId: '999', pageToken: 'page-token', appId: '', appSecret: '' });
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

afterAll(() => {
	config.social.enabled = false;
	return closeDatabase();
});

describe('social media posting', () => {
	it('queues nothing while posting is disabled', async () => {
		config.social.enabled = false;
		await propose('Disabled announcement');
		expect(await posts()).toHaveLength(0);
	});

	it('leaves the LinkedIn token alone while posting is disabled', async () => {
		config.social.enabled = false;
		const fetch = vi.fn();
		vi.stubGlobal('fetch', fetch);
		await maintainSocial();
		expect(fetch).not.toHaveBeenCalled();
	});

	it('queues new global proposals once per network, never national ones or re-imports', async () => {
		config.social.enabled = true;
		const initiative = await propose('Universal basic income for everyone');
		await propose('Ban on night flights', nationalId);
		await propose('  universal BASIC income for everyone '); // the scraper importing the same proposal again

		const rows = await posts();
		expect(rows.map((r) => [r.initiativeId, r.event, r.network, r.status])).toEqual([
			[initiative.id, 'proposal', 'linkedin', 'pending'],
			[initiative.id, 'proposal', 'facebook', 'pending']
		]);
	});

	it('posts to LinkedIn and Facebook like the legacy SocialmediaPoster', async () => {
		stubNetworks();
		vi.spyOn(console, 'info').mockImplementation(() => {});
		const report = await processSocialQueue();
		expect(report).toEqual({ sent: 2, failed: 0, skipped: 0 });

		// Unknown expiry of the .env token → rotated first, like `wpe:tokenrefresh --linkedin`.
		const refresh = calls.find((c) => c.url === 'https://www.linkedin.com/oauth/v2/accessToken')!;
		expect(Object.fromEntries(refresh.init.body as URLSearchParams)).toEqual({
			grant_type: 'refresh_token',
			refresh_token: 'env-refresh',
			client_id: 'client',
			client_secret: 'secret'
		});

		const upload = calls.find((c) => c.url.startsWith('https://upload.linkedin.test/'))!;
		expect(headers(upload)).toEqual({ Authorization: 'Bearer rotated-access', 'Content-Type': 'image/jpeg' });

		const post = calls.find((c) => c.url === 'https://api.linkedin.com/rest/posts')!;
		expect(headers(post)).toMatchObject({
			Authorization: 'Bearer rotated-access',
			'LinkedIn-Version': '202611',
			'X-Restli-Protocol-Version': '2.0.0'
		});
		const body = JSON.parse(String(post.init.body));
		expect(body).toMatchObject({
			author: 'urn:li:organization:1234',
			commentary: expect.stringContaining('A new proposal has been published at the World Parliament Experiment'),
			visibility: 'PUBLIC',
			lifecycleState: 'PUBLISHED',
			content: {
				article: {
					source: `${config.publicUrl}/initiatives/universal-basic-income-for-everyone`,
					title: 'Universal basic income for everyone',
					thumbnail: 'urn:li:image:42'
				}
			}
		});

		const fb = calls.find((c) => c.url.includes('graph.facebook.com'))!;
		expect(fb.url).toBe('https://graph.facebook.com/v25.0/999/feed');
		const form = Object.fromEntries(fb.init.body as URLSearchParams);
		expect(form).toMatchObject({
			access_token: 'page-token',
			link: `${config.publicUrl}/initiatives/universal-basic-income-for-everyone`
		});
		expect(form.message.split('\n')).toEqual([
			expect.stringContaining('A new proposal has been published'),
			'Universal basic income for everyone',
			`${config.publicUrl}/initiatives/universal-basic-income-for-everyone`
		]);

		const rows = await posts();
		expect(rows.map((r) => [r.status, r.externalId])).toEqual([
			['sent', 'urn:li:share:7'],
			['sent', '123_456']
		]);
	});

	it('keeps rotated tokens encrypted and still lets new .env tokens win', async () => {
		const [row] = await db.select().from(integrationTokens);
		expect(row.accessTokenEnc).not.toContain('rotated-access');
		expect(row.refreshTokenEnc).not.toContain('env-refresh');
		const tokens = await linkedInTokens();
		expect(tokens?.accessToken).toBe('rotated-access');
		expect(tokens!.accessExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 59 * DAY);
		expect(tokens!.refreshExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 299 * DAY);

		// Fresh token → no refresh needed.
		stubNetworks();
		expect((await refreshLinkedIn()).status).toBe('fresh');
		expect(calls).toHaveLength(0);

		config.social.linkedin.accessToken = 'operator-access';
		expect((await linkedInTokens())?.accessToken).toBe('operator-access');
		expect((await linkedInTokens())?.accessExpiresAt).toBeNull();
	});

	it('records refresh failures and recovers via "Reconnect LinkedIn"', async () => {
		stubNetworks({
			'/oauth/v2/accessToken': () =>
				json({ error: 'invalid_grant', error_description: 'token expired' }, { status: 400 })
		});
		const result = await refreshLinkedIn({ force: true });
		expect(result).toMatchObject({ status: 'failed', message: expect.stringContaining('token expired') });
		expect((await socialStatus()).linkedin.lastError).toContain('Reconnect LinkedIn');

		const url = new URL(linkedInAuthorizeUrl('state-1', 'https://wpe.test/admin/social/linkedin'));
		expect(Object.fromEntries(url.searchParams)).toMatchObject({
			response_type: 'code',
			client_id: 'client',
			state: 'state-1',
			redirect_uri: 'https://wpe.test/admin/social/linkedin',
			scope: 'w_organization_social'
		});

		stubNetworks({
			'/oauth/v2/accessToken': () =>
				json({
					access_token: 'connected',
					expires_in: 5_184_000,
					refresh_token: 'r2',
					refresh_token_expires_in: 31_536_000
				})
		});
		await connectLinkedIn('code-1', 'https://wpe.test/admin/social/linkedin');
		expect(Object.fromEntries(calls[0].init.body as URLSearchParams)).toMatchObject({
			grant_type: 'authorization_code',
			code: 'code-1',
			redirect_uri: 'https://wpe.test/admin/social/linkedin'
		});
		const tokens = await linkedInTokens();
		expect(tokens).toMatchObject({ accessToken: 'connected', refreshToken: 'r2', lastError: null });
	});

	it('retries failed posts with backoff and gives up after five attempts', async () => {
		config.social.linkedin.organization = ''; // Facebook only
		const initiative = await propose('Global minimum wage');
		config.social.linkedin.organization = '1234';
		stubNetworks({
			'graph.facebook.com': () => json({ error: { message: 'Session has expired' } }, { status: 400 })
		});
		vi.spyOn(console, 'error').mockImplementation(() => {});

		let now = Date.now();
		const current = async () =>
			(await db.select().from(socialPosts).where(eq(socialPosts.initiativeId, initiative.id)))[0];
		expect(await processSocialQueue(new Date(now))).toEqual({ sent: 0, failed: 1, skipped: 0 });
		let row = await current();
		expect(row).toMatchObject({
			status: 'pending',
			attempts: 1,
			error: expect.stringContaining('Session has expired')
		});
		expect(row.nextAttemptAt.getTime()).toBe(now + 5 * 60_000);

		// Not due yet.
		expect((await processSocialQueue(new Date(now + 60_000))).failed).toBe(0);
		for (let i = 0; i < 4; i++) {
			now += DAY;
			await processSocialQueue(new Date(now));
		}
		row = await current();
		expect(row).toMatchObject({ status: 'failed', attempts: 5 });

		expect(await retryFailedPosts()).toBe(1);
		stubNetworks();
		expect(await processSocialQueue()).toEqual({ sent: 1, failed: 0, skipped: 0 });
		expect((await current()).status).toBe('sent');
	});

	it('skips posts whose initiative was hidden before sending', async () => {
		const initiative = await propose('Spam that slipped through');
		await db.update(initiatives).set({ hidden: true }).where(eq(initiatives.id, initiative.id));
		stubNetworks();
		expect(await processSocialQueue()).toEqual({ sent: 0, failed: 0, skipped: 2 });
		expect(calls).toHaveLength(0);
	});

	it('announces the start of the ballot when a global proposal passes', async () => {
		const initiative = await propose('World climate treaty');
		const [support] = await db.select().from(votings).where(eq(votings.initiativeId, initiative.id));
		await castBallot(authorId, support.id, 1);
		await tallyVoting(support.id);

		const rows = await db
			.select({ event: socialPosts.event, network: socialPosts.network })
			.from(socialPosts)
			.where(sql`${socialPosts.initiativeId} = ${initiative.id}`)
			.orderBy(socialPosts.id);
		expect(rows).toEqual([
			{ event: 'proposal', network: 'linkedin' },
			{ event: 'proposal', network: 'facebook' },
			{ event: 'ballot', network: 'linkedin' },
			{ event: 'ballot', network: 'facebook' }
		]);

		stubNetworks();
		vi.spyOn(console, 'info').mockImplementation(() => {});
		await processSocialQueue();
		await processSocialQueue();
		const ballotPost = calls.filter((c) => c.url.endsWith('/rest/posts')).at(-1)!;
		expect(JSON.parse(String(ballotPost.init.body)).commentary).toBe(
			'Voting has started at the World Parliament Experiment. Make sure to exercise your voting right as a Global Citizen!'
		);
	});

	it('checks the Facebook page token and knows the LinkedIn version sunset', async () => {
		stubNetworks({ '/999?fields=name': () => json({ name: 'World Parliament Experiment', id: '999' }) });
		expect(await checkFacebookToken()).toEqual({ ok: true, page: 'World Parliament Experiment', expiresAt: null });
		expect(linkedInVersionSunset('202601')?.toISOString().slice(0, 7)).toBe('2027-01');
	});
});
