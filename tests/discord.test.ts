import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { authenticate, isVerified } from '../src/lib/server/auth.js';
import { config } from '../src/lib/server/config.js';
import { closeDatabase, db, runMigrations } from '../src/lib/server/db/index.js';
import {
	categories,
	discordAccounts,
	discordChannels,
	discordThreads,
	initiatives,
	users
} from '../src/lib/server/db/schema.js';
import { linkDiscord, suggestUsername, unlinkDiscord, userByDiscordId } from '../src/lib/server/discordauth.js';
import { createInitiative } from '../src/lib/server/initiatives.js';
import {
	discordThreadUrl,
	syncDiscordChannels,
	syncDiscordRoles,
	syncDiscordThreads
} from '../src/lib/server/integrations/discord.js';
import { changePassword, registerUser, userHasPassword } from '../src/lib/server/users.js';

type Call = { method: string; path: string; body: unknown };
let calls: Call[] = [];
let categoryId: number;
let authorId: number;
const MINUTE = 60_000;

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

type FakeChannel = {
	id: string;
	type: number;
	name: string;
	parent_id?: string | null;
	permission_overwrites?: unknown[];
};
/** The channels on the fake server; new ones are numbered chan-1, chan-2, … across the whole file. */
let guild: FakeChannel[] = [];
let channelSeq = 0;
let threadSeq = 0;

/** Fake Discord API; `overrides` answer single requests by "METHOD path-fragment". */
function stubDiscord(overrides: Record<string, () => Response> = {}) {
	calls = [];
	vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
		const url = new URL(String(input));
		const method = init.method ?? 'GET';
		const path = url.pathname.replace('/api/v10', '');
		const isJson = (init.headers as Record<string, string> | undefined)?.['Content-Type'] === 'application/json';
		calls.push({
			method,
			path,
			body: init.body ? (isJson ? JSON.parse(String(init.body)) : String(init.body)) : undefined
		});
		for (const [key, respond] of Object.entries(overrides)) {
			const [m, fragment] = key.split(' ');
			if (m === method && path.includes(fragment)) return respond();
		}
		if (path === '/guilds/guild/channels') {
			if (method === 'GET') return json(guild);
			const channel = { id: `chan-${++channelSeq}`, ...(calls.at(-1)!.body as Omit<FakeChannel, 'id'>) };
			guild.push(channel);
			return json(channel, 201);
		}
		const known = (id: string) => guild.some((c) => c.id === id);
		const [, , channelId] = path.split('/');
		if (method === 'PATCH' && path.startsWith('/channels/') && !path.startsWith('/channels/thread-')) {
			return known(channelId) ? json({}) : json({ code: 10003, message: 'Unknown Channel' }, 404);
		}
		if (method === 'POST' && path.endsWith('/threads')) {
			return known(channelId)
				? json({ id: `thread-${++threadSeq}` }, 201)
				: json({ code: 10003, message: 'Unknown Channel' }, 404);
		}
		if (method === 'POST' && /\/channels\/thread-\d+\/messages$/.test(path)) return json({ id: 'msg' });
		if (method === 'PATCH' && path.startsWith('/channels/thread-')) return json({});
		if (path.includes('/roles/')) return new Response(null, { status: 204 });
		return json({ message: 'unexpected' }, 404);
	});
}

async function signUpWithDiscord(username: string, discordId: string) {
	const { user } = await registerUser(
		{ username, displayName: username, email: `${username}@example.org`, password: null },
		{ emailVerified: true }
	);
	await linkDiscord(user!.id, { id: discordId, username });
	return user!;
}

beforeAll(async () => {
	await runMigrations();
	[{ id: categoryId }] = await db.insert(categories).values({ name: 'Climate', slug: 'climate' }).returning();
	[{ id: authorId }] = await db
		.insert(users)
		.values({ username: 'author', displayName: 'Author', email: 'a@example.org', passwordHash: 'x' })
		.returning();
	Object.assign(config.discord, {
		clientId: 'client',
		clientSecret: 'secret',
		botToken: 'bot',
		guildId: 'guild',
		memberRoleId: 'role-member',
		verifiedRoleId: 'role-verified'
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
	config.phone.required = false;
});

afterAll(() => closeDatabase());

describe('accounts created with Discord', () => {
	it('need the phone check to vote, even though Discord confirmed the e-mail', async () => {
		config.phone.required = true;
		const user = await signUpWithDiscord('ada', 'd-ada');
		expect(user.emailVerifiedAt).toBeInstanceOf(Date);
		expect(isVerified(user)).toBe(false);
		expect(isVerified({ ...user, phoneVerifiedAt: new Date() })).toBe(true);
	});

	it('have no password until they set one, without a current password', async () => {
		const [user] = await db.select().from(users).where(eq(users.username, 'ada'));
		expect(await userHasPassword(user.id)).toBe(false);
		expect(await authenticate('ada', '')).toBeNull();
		expect(await authenticate('ada', '!')).toBeNull();
		expect(await changePassword(user.id, '', 'a-long-new-password')).toBeNull();
		expect(await userHasPassword(user.id)).toBe(true);
		expect(await authenticate('ada', 'a-long-new-password')).not.toBeNull();
		expect(await changePassword(user.id, '', 'another-long-password')).toBe('wrong_password');
	});

	it('link one Discord account to one WPE account', async () => {
		const bob = await signUpWithDiscord('bob', 'd-bob');
		const [carol] = await db
			.insert(users)
			.values({ username: 'carol', displayName: 'Carol', email: 'c@example.org', passwordHash: 'x' })
			.returning();
		expect(await linkDiscord(carol.id, { id: 'd-bob', username: 'bob' })).toBe('taken');
		expect(await linkDiscord(bob.id, { id: 'd-other', username: 'other' })).toBe('other_linked');
		expect((await userByDiscordId('d-bob'))?.id).toBe(bob.id);
	});

	it('suggest a free, valid username', async () => {
		expect(await suggestUsername('Zoë the 🦊')).toBe('Zoethe');
		expect(await suggestUsername('ada')).toMatch(/^ada\d{1,3}$/);
		expect(await suggestUsername('x')).toBe('citizenx');
	});
});

describe('Discord roles', () => {
	it('give the voter role only once the phone is verified', async () => {
		config.phone.required = true;
		await db.update(discordAccounts).set({ syncedRoles: null });
		stubDiscord();
		await syncDiscordRoles();
		const ada = calls.filter((c) => c.path.includes('/members/d-ada/'));
		expect(ada).toEqual([
			{ method: 'PUT', path: '/guilds/guild/members/d-ada/roles/role-member', body: undefined },
			{ method: 'DELETE', path: '/guilds/guild/members/d-ada/roles/role-verified', body: undefined }
		]);

		stubDiscord();
		await syncDiscordRoles();
		expect(calls).toHaveLength(0); // nothing changed

		await db.update(users).set({ phoneVerifiedAt: new Date() }).where(eq(users.username, 'ada'));
		stubDiscord();
		await syncDiscordRoles();
		expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
			'PUT /guilds/guild/members/d-ada/roles/role-member',
			'PUT /guilds/guild/members/d-ada/roles/role-verified'
		]);
	});

	it('remove the roles of disabled accounts and treat people who left the server as done', async () => {
		await db.update(users).set({ disabled: true }).where(eq(users.username, 'ada'));
		stubDiscord({ 'DELETE /members/d-ada/': () => json({ code: 10007, message: 'Unknown Member' }, 404) });
		await syncDiscordRoles();
		const [row] = await db.select().from(discordAccounts).where(eq(discordAccounts.discordId, 'd-ada'));
		expect(row.syncedRoles).toBe('');
		expect(row.syncError).toBeNull();
	});

	it('back off after errors', async () => {
		await db.update(discordAccounts).set({ syncedRoles: null }).where(eq(discordAccounts.discordId, 'd-bob'));
		stubDiscord({ 'PUT /members/d-bob/': () => json({ message: 'Missing Permissions', code: 50013 }, 403) });
		await syncDiscordRoles();
		const [row] = await db.select().from(discordAccounts).where(eq(discordAccounts.discordId, 'd-bob'));
		expect(row.syncError).toMatch(/403 Missing Permissions/);
		expect(row.nextSyncAt!.getTime()).toBeGreaterThan(Date.now() + MINUTE);
	});

	it('are taken away when Discord is disconnected', async () => {
		const [bob] = await db.select().from(users).where(eq(users.username, 'bob'));
		stubDiscord();
		await unlinkDiscord(bob.id);
		expect(calls.map((c) => c.method)).toEqual(['DELETE', 'DELETE']);
		expect(await userByDiscordId('d-bob')).toBeNull();
	});
});

describe('Discord topic channels', () => {
	const overwrites = [{ id: 'everyone', type: 0, allow: '0', deny: '2048' }];
	let germanyId: number;
	let franceId: number;
	const channelOf = async (id: number) =>
		(await db.select().from(discordChannels).where(eq(discordChannels.categoryId, id)))[0];

	it('gives every topic a forum channel, grouped by scope, adopting existing ones', async () => {
		[{ id: germanyId }, { id: franceId }] = await db
			.insert(categories)
			.values([
				{ name: 'Germany', slug: 'germany', scope: 'national', countryCode: 'DE' },
				{ name: 'France', slug: 'france', scope: 'national', countryCode: 'FR', description: 'Topics about France.' }
			])
			.returning();
		guild = [
			{ id: 'cat-global', type: 4, name: 'Global topics', permission_overwrites: overwrites },
			{ id: 'old-germany', type: 15, name: 'germany', parent_id: null }
		];
		stubDiscord();
		expect(await syncDiscordChannels()).toEqual({ created: 2, adopted: 1, updated: 0, failed: 0 });

		const created = calls.filter((c) => c.method === 'POST').map((c) => c.body);
		expect(created).toEqual([
			{ name: 'climate', type: 15, parent_id: 'cat-global', permission_overwrites: overwrites },
			{ name: 'National topics', type: 4 },
			{ name: 'france', type: 15, parent_id: 'chan-2', topic: 'Topics about France.', permission_overwrites: [] }
		]);
		expect((await channelOf(categoryId)).channelId).toBe('chan-1');
		expect((await channelOf(germanyId)).channelId).toBe('old-germany');
		expect((await channelOf(franceId)).channelId).toBe('chan-3');

		stubDiscord();
		await syncDiscordChannels();
		expect(calls).toHaveLength(0); // nothing changed, not even a lookup
	});

	it('follows changes to the topic and moves the channel when its scope changes', async () => {
		await db.update(categories).set({ description: 'Warming.' }).where(eq(categories.id, categoryId));
		await db.update(categories).set({ scope: 'supranational' }).where(eq(categories.id, franceId));
		stubDiscord();
		expect((await syncDiscordChannels()).updated).toBe(2);
		expect(calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.path, c.body])).toEqual([
			['PATCH', '/channels/chan-1', { name: 'climate', topic: 'Warming.' }],
			['POST', '/guilds/guild/channels', { name: 'Supranational topics', type: 4 }],
			['PATCH', '/channels/chan-3', { name: 'france', topic: 'Topics about France.', parent_id: 'chan-4' }]
		]);
	});

	it('continues in a new category when one is full', async () => {
		for (let i = guild.filter((c) => c.parent_id === 'chan-2').length; i < 50; i++) {
			guild.push({ id: `filler-${i}`, type: 15, name: `filler-${i}`, parent_id: 'chan-2' });
		}
		const [{ id: italyId }] = await db
			.insert(categories)
			.values({ name: 'Italy', slug: 'italy', scope: 'national', countryCode: 'IT' })
			.returning();
		stubDiscord();
		await syncDiscordChannels();
		expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
			{ name: 'National topics 2', type: 4 },
			{ name: 'italy', type: 15, parent_id: 'chan-5', permission_overwrites: [] }
		]);
		expect((await channelOf(italyId)).channelId).toBe('chan-6');
	});

	it('creates a channel again that was deleted on Discord', async () => {
		await db.update(categories).set({ description: 'Climate change.' }).where(eq(categories.id, categoryId));
		guild = guild.filter((c) => c.id !== 'chan-1');
		stubDiscord();
		await syncDiscordChannels();
		expect((await channelOf(categoryId)).channelId).toBeNull();
		stubDiscord();
		await syncDiscordChannels();
		expect((await channelOf(categoryId)).channelId).toBe('chan-7');
	});
});

describe('Discord posts per proposal', () => {
	let id: number;

	it('opens one post per proposal in its topic channel', async () => {
		({ id } = await createInitiative({
			authorId,
			categoryId,
			title: 'A global carbon price',
			summary: 'Price CO2 everywhere.',
			body: 'Body',
			skipModeration: true
		}));
		stubDiscord();
		expect(await syncDiscordThreads()).toEqual({ created: 1, updated: 0, failed: 0, paused: false });
		const post = calls.find((c) => c.path.endsWith('/threads'))!;
		expect(post.path).toBe('/channels/chan-7/threads');
		expect(post.body).toMatchObject({ name: 'A global carbon price', auto_archive_duration: 1440 });
		expect(await discordThreadUrl(id)).toBe('https://discord.com/channels/guild/thread-1');

		stubDiscord();
		expect(await syncDiscordThreads()).toEqual({ created: 0, updated: 0, failed: 0, paused: false });
	});

	it('does the same for national topics', async () => {
		const [germany] = await db.select().from(categories).where(eq(categories.slug, 'germany'));
		await createInitiative({
			authorId,
			categoryId: germany.id,
			title: 'Speed limit on motorways',
			summary: '',
			body: 'Body',
			skipModeration: true
		});
		stubDiscord();
		await syncDiscordThreads();
		expect(calls.map((c) => c.path)).toEqual(['/channels/old-germany/threads']);
	});

	it('announces stage changes in the post', async () => {
		await db.update(initiatives).set({ stage: 'ballot' }).where(eq(initiatives.id, id));
		stubDiscord();
		await syncDiscordThreads();
		expect(calls).toHaveLength(1);
		expect(calls[0].path).toBe('/channels/thread-1/messages');
		expect(String((calls[0].body as { content: string }).content)).toMatch(/Voting has started/);
	});

	it('locks the post while the proposal is hidden and reopens it afterwards', async () => {
		await db.update(initiatives).set({ hidden: true }).where(eq(initiatives.id, id));
		stubDiscord();
		await syncDiscordThreads();
		expect(calls[0]).toMatchObject({ method: 'PATCH', body: { locked: true, archived: true } });
		expect(await discordThreadUrl(id)).toBeNull();

		await db.update(initiatives).set({ hidden: false }).where(eq(initiatives.id, id));
		stubDiscord();
		await syncDiscordThreads();
		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject({ method: 'PATCH', body: { locked: false, archived: false } });
	});

	it('leaves posts alone that a moderator deleted on Discord', async () => {
		await db.update(initiatives).set({ stage: 'adopted' }).where(eq(initiatives.id, id));
		stubDiscord({ 'POST /messages': () => json({ code: 10003, message: 'Unknown Channel' }, 404) });
		await syncDiscordThreads();
		const [row] = await db.select().from(discordThreads).where(eq(discordThreads.initiativeId, id));
		expect(row.announced).toBe('deleted');
		stubDiscord();
		await syncDiscordThreads();
		expect(calls).toHaveLength(0);
	});

	it('retries failed posts later', async () => {
		const { id: other } = await createInitiative({
			authorId,
			categoryId,
			title: 'Open borders for climate refugees',
			summary: '',
			body: 'Body',
			skipModeration: true
		});
		stubDiscord({ 'POST /threads': () => json({ message: 'Internal Server Error' }, 500) });
		expect((await syncDiscordThreads()).failed).toBe(1);
		const [row] = await db.select().from(discordThreads).where(eq(discordThreads.initiativeId, other));
		expect(row.threadId).toBeNull();
		expect(row.error).toMatch(/500 Internal Server Error/);

		stubDiscord();
		expect((await syncDiscordThreads()).created).toBe(0); // backing off
		expect((await syncDiscordThreads(new Date(Date.now() + 10 * MINUTE))).created).toBe(1);
	});

	it('works through a backlog, pausing when Discord asks to slow down', async () => {
		const old = new Date(Date.now() - 30 * 24 * 60 * MINUTE);
		const ids: number[] = [];
		for (let i = 0; i < 12; i++) {
			const { id: n } = await createInitiative({
				authorId,
				categoryId,
				title: `Old proposal ${i}`,
				summary: '',
				body: 'Body',
				skipModeration: true
			});
			await db.update(initiatives).set({ createdAt: old }).where(eq(initiatives.id, n));
			ids.push(n);
		}
		let posted = 0;
		stubDiscord({
			'POST /threads': () =>
				++posted > 4
					? json({ message: 'You are being rate limited.', retry_after: 2.5 }, 429)
					: json({ id: `thread-backlog-${posted}` }, 201)
		});
		expect(await syncDiscordThreads()).toEqual({ created: 4, updated: 0, failed: 0, paused: true });
		expect(calls.filter((c) => c.path.endsWith('/threads'))).toHaveLength(5); // stopped at the first 429
		const first = calls.find((c) => c.path.endsWith('/threads'))!;
		expect(first.body).toMatchObject({ auto_archive_duration: 60 }); // old proposals archive after an hour
		const errors = await db.select({ error: discordThreads.error }).from(discordThreads);
		expect(errors.every((r) => !r.error?.includes('rate limited'))).toBe(true);

		stubDiscord({
			'POST /threads': () => json({ code: 160006, message: 'Maximum number of active threads reached' }, 400)
		});
		expect((await syncDiscordThreads(new Date(Date.now() + 2 * MINUTE))).paused).toBe(true);

		stubDiscord();
		const later = await syncDiscordThreads(new Date(Date.now() + 4 * MINUTE));
		expect(later).toEqual({ created: 8, updated: 0, failed: 0, paused: false });
	});
});

describe('Continue with Discord (route handlers)', () => {
	/** Minimal stand-in for SvelteKit's cookies, enough for the handlers. */
	function jar() {
		const values = new Map<string, string>();
		return {
			values,
			get: (name: string) => values.get(name),
			set: (name: string, value: string) => void values.set(name, value),
			delete: (name: string) => void values.delete(name),
			getAll: () => [...values].map(([name, value]) => ({ name, value })),
			serialize: () => ''
		};
	}
	type Cookies = ReturnType<typeof jar>;

	/** Run a handler and return where it redirects to. */
	async function redirectOf(run: () => unknown) {
		try {
			await run();
		} catch (err) {
			if (err && typeof err === 'object' && 'location' in err) return String(err.location);
			throw err;
		}
		throw new Error('expected a redirect');
	}

	const event = (cookies: Cookies, path: string, extra: Record<string, unknown> = {}) =>
		({
			url: new URL(`http://localhost${path}`),
			cookies,
			locals: { user: null, locale: 'en' },
			getClientAddress: () => '127.0.0.1',
			...extra
		}) as never;

	function stubOAuth(me: Record<string, unknown>) {
		stubDiscord({
			'POST /oauth2/token': () => json({ access_token: 'user-token', token_type: 'Bearer' }),
			'GET /users/@me': () => json(me),
			'PUT /guilds/guild/members/': () => json({}, 201)
		});
	}

	async function toDiscordAndBack(cookies: Cookies, next = '/initiatives') {
		const start = await import('../src/routes/auth/discord/+server.js');
		const callback = await import('../src/routes/auth/discord/callback/+server.js');
		const authorize = new URL(await redirectOf(() => start.GET(event(cookies, `/auth/discord?next=${next}`))));
		expect(authorize.origin).toBe('https://discord.com');
		expect(authorize.searchParams.get('scope')).toBe('identify email guilds.join');
		const state = authorize.searchParams.get('state');
		return redirectOf(() => callback.GET(event(cookies, `/auth/discord/callback?code=abc&state=${state}`)));
	}

	it('signs up in two steps, joins the server and signs in again later', async () => {
		const register = await import('../src/routes/register/+page.server.js');
		const cookies = jar();
		stubOAuth({ id: 'd-new', username: 'newbie', global_name: 'New Bie', email: 'newbie@example.org', verified: true });
		expect(await toDiscordAndBack(cookies)).toBe('/register');

		const page = (await register.load(event(cookies, '/register'))) as { discord: Record<string, string> };
		expect(page.discord).toEqual({ name: 'New Bie', username: 'newbie', email: 'newbie@example.org' });

		const form = new FormData();
		for (const [k, v] of Object.entries({
			discord: '1',
			displayName: 'New Bie',
			username: 'newbie',
			email: 'newbie@example.org',
			country: 'DE',
			oneHuman: 'on',
			principles: 'on',
			terms: 'on'
		}))
			form.set(k, v);
		const request = new Request('http://localhost/register', { method: 'POST', body: form });
		expect(await redirectOf(() => register.actions.default(event(cookies, '/register', { request })))).toBe(
			'/dashboard'
		);

		const [user] = await db.select().from(users).where(eq(users.username, 'newbie'));
		expect(user.emailVerifiedAt).toBeInstanceOf(Date);
		expect(user.phoneVerifiedAt).toBeNull();
		expect(await userHasPassword(user.id)).toBe(false);
		expect((await userByDiscordId('d-new'))?.id).toBe(user.id);
		expect(calls.some((c) => c.method === 'PUT' && c.path === '/guilds/guild/members/d-new')).toBe(true);
		expect(cookies.values.has('wpe_session')).toBe(true);
		expect(cookies.values.has('wpe_discord_signup')).toBe(false);

		// Later: straight in, back to where they came from.
		const later = jar();
		stubOAuth({ id: 'd-new', username: 'newbie', email: 'newbie@example.org', verified: true });
		expect(await toDiscordAndBack(later, '/topics')).toBe('/topics');
		expect(later.values.has('wpe_session')).toBe(true);
	});

	it('does not take over an existing account with the same e-mail', async () => {
		const cookies = jar();
		stubOAuth({ id: 'd-intruder', username: 'intruder', email: 'c@example.org', verified: true });
		expect(await toDiscordAndBack(cookies)).toBe('/login');
		expect(await userByDiscordId('d-intruder')).toBeNull();
		expect(cookies.values.has('wpe_session')).toBe(false);
	});

	it('rejects callbacks without the matching state', async () => {
		const callback = await import('../src/routes/auth/discord/callback/+server.js');
		const cookies = jar();
		stubOAuth({ id: 'd-new', username: 'newbie' });
		expect(await redirectOf(() => callback.GET(event(cookies, '/auth/discord/callback?code=abc&state=forged')))).toBe(
			'/login'
		);
		expect(calls).toHaveLength(0);
		expect(cookies.values.has('wpe_session')).toBe(false);
	});
});
