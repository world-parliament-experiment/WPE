import { and, desc, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { excerpt } from '../../text.js';
import { config } from '../config.js';
import { sha256 } from '../crypto.js';
import { db } from '../db/index.js';
import { categories, discordAccounts, discordChannels, discordThreads, initiatives, users } from '../db/schema.js';

/**
 * Discord: "Continue with Discord", the WPE server membership and roles, one forum channel per topic and
 * one post per proposal in it.
 * Only the REST API is used (no gateway connection), so everything runs from the in-process scheduler:
 * each run compares what Discord should show with what was last applied and fixes the difference.
 */

const API = 'https://discord.com/api/v10';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Spread a backlog (first start, scraper runs) over several minutes instead of hitting rate limits. */
const THREADS_PER_RUN = 10;
const MEMBERS_PER_RUN = 10;
/** Roles are re-applied daily, which also covers people who left and rejoined the server. */
const RESYNC_AFTER = DAY;

// Discord JSON error codes we handle explicitly.
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MEMBER = 10007;
const MAX_ACTIVE_THREADS = 160006;
const RATE_LIMITED = 429;

/** Discord asks to slow down: pause this kind of work for a while instead of counting it as a failure. */
const isBusy = (err: unknown) =>
	err instanceof DiscordError && (err.status === RATE_LIMITED || err.code === MAX_ACTIVE_THREADS);

export const discordLoginEnabled = () => !!(config.discord.clientId && config.discord.clientSecret);
const botEnabled = () => !!(config.discord.botToken && config.discord.guildId);
export const discordThreadsEnabled = botEnabled;
const rolesEnabled = () => botEnabled() && !!(config.discord.memberRoleId || config.discord.verifiedRoleId);

export class DiscordError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code?: number
	) {
		super(message);
	}
}

async function request<T>(
	path: string,
	{ method = 'GET', json, auth }: { method?: string; json?: unknown; auth?: string } = {}
): Promise<T> {
	const res = await fetch(`${API}${path}`, {
		method,
		headers: {
			Authorization: auth ?? `Bot ${config.discord.botToken}`,
			...(json === undefined ? {} : { 'Content-Type': 'application/json' })
		},
		body: json === undefined ? undefined : JSON.stringify(json),
		signal: AbortSignal.timeout(30_000)
	});
	if (res.status === 204) return undefined as T;
	const data = (await res.json().catch(() => ({}))) as T & { message?: string; code?: number; retry_after?: number };
	if (!res.ok) {
		const detail = res.status === 429 ? `rate limited, retry after ${data.retry_after ?? '?'}s` : data.message;
		throw new DiscordError(
			`Discord ${method} ${path}: ${res.status} ${detail ?? res.statusText}`,
			res.status,
			data.code
		);
	}
	return data;
}

// ---------------------------------------------------------------- OAuth (sign in with Discord)

/** Must be listed under OAuth2 › Redirects of the Discord app. */
export const discordCallbackUrl = () => `${config.publicUrl}/auth/discord/callback`;

/** `guilds.join` lets the bot add the person to the WPE server right after they sign in. */
export function discordAuthorizeUrl(state: string) {
	const params = new URLSearchParams({
		response_type: 'code',
		client_id: config.discord.clientId,
		redirect_uri: discordCallbackUrl(),
		scope: botEnabled() ? 'identify email guilds.join' : 'identify email',
		state,
		prompt: 'none'
	});
	return `https://discord.com/oauth2/authorize?${params}`;
}

export interface DiscordProfile {
	id: string;
	username: string;
	globalName: string | null;
	email: string | null;
	emailVerified: boolean;
	accessToken: string;
}

/** Exchange the authorization code and read the person's Discord profile. */
export async function fetchDiscordProfile(code: string): Promise<DiscordProfile> {
	const res = await fetch(`${API}/oauth2/token`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			grant_type: 'authorization_code',
			code,
			redirect_uri: discordCallbackUrl(),
			client_id: config.discord.clientId,
			client_secret: config.discord.clientSecret
		}),
		signal: AbortSignal.timeout(30_000)
	});
	const token = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
	if (!res.ok || !token.access_token) {
		throw new DiscordError(`Discord token exchange: ${res.status} ${token.error_description ?? ''}`.trim(), res.status);
	}
	const me = await request<{
		id: string;
		username: string;
		global_name?: string | null;
		email?: string | null;
		verified?: boolean;
	}>('/users/@me', { auth: `Bearer ${token.access_token}` });
	return {
		id: me.id,
		username: me.username,
		globalName: me.global_name ?? null,
		email: me.email ?? null,
		emailVerified: !!me.email && !!me.verified,
		accessToken: token.access_token
	};
}

/**
 * Add the person to the WPE server (no-op if they're already on it). Best effort: if it fails, the invite
 * link still works. Roles follow on the next scheduler run.
 */
export async function joinGuild(discordId: string, accessToken: string): Promise<boolean> {
	if (!botEnabled()) return false;
	try {
		await request(`/guilds/${config.discord.guildId}/members/${discordId}`, {
			method: 'PUT',
			json: { access_token: accessToken }
		});
		return true;
	} catch (err) {
		console.error('[discord] adding member to the server failed:', (err as Error).message);
		return false;
	}
}

// ---------------------------------------------------------------- roles

const ROLE_MEMBER = 'member';
const ROLE_VERIFIED = 'verified';

/** The roles a linked account should have, as stored in `synced_roles`; must match `wantedRoles`. */
const wantedRolesSql = () =>
	sql<string>`case
		when ${users.disabled} then ''
		when not ${users.isAi} and ${users.emailVerifiedAt} is not null
			${config.phone.required ? sql`and ${users.phoneVerifiedAt} is not null` : sql``}
			then ${sql.raw(`'${ROLE_MEMBER},${ROLE_VERIFIED}'`)}
		else ${sql.raw(`'${ROLE_MEMBER}'`)}
	end`;

async function setRole(discordId: string, roleId: string, on: boolean) {
	if (!roleId) return;
	await request(`/guilds/${config.discord.guildId}/members/${discordId}/roles/${roleId}`, {
		method: on ? 'PUT' : 'DELETE'
	});
}

async function applyRoles(discordId: string, wanted: string) {
	const set = new Set(wanted.split(',').filter(Boolean));
	await setRole(discordId, config.discord.memberRoleId, set.has(ROLE_MEMBER));
	await setRole(discordId, config.discord.verifiedRoleId, set.has(ROLE_VERIFIED));
}

const backoff = (attempts: number, now: Date) => new Date(now.getTime() + Math.min(2 ** attempts, 24 * 60) * MINUTE);

/** Bring the WPE roles of linked accounts in line with their status (verified voter, disabled …). */
export async function syncDiscordRoles(now = new Date()) {
	const report = { synced: 0, failed: 0 };
	if (!rolesEnabled()) return report;
	const wanted = wantedRolesSql();
	const due = await db
		.select({
			userId: discordAccounts.userId,
			discordId: discordAccounts.discordId,
			attempts: discordAccounts.syncAttempts,
			wanted
		})
		.from(discordAccounts)
		.innerJoin(users, eq(users.id, discordAccounts.userId))
		.where(
			and(
				or(isNull(discordAccounts.nextSyncAt), lte(discordAccounts.nextSyncAt, now)),
				or(
					isNull(discordAccounts.syncedRoles),
					ne(discordAccounts.syncedRoles, wanted),
					lte(discordAccounts.syncedAt, new Date(now.getTime() - RESYNC_AFTER))
				)
			)
		)
		.orderBy(sql`${discordAccounts.syncedAt} asc nulls first`)
		.limit(MEMBERS_PER_RUN);

	for (const row of due) {
		try {
			await applyRoles(row.discordId, row.wanted);
		} catch (err) {
			// Not (or no longer) on the server: nothing to apply. Rejoining via "Continue with Discord" re-syncs.
			if (!(err instanceof DiscordError && err.code === UNKNOWN_MEMBER)) {
				const message = (err as Error).message.slice(0, 500);
				console.error(`[discord] role sync for user ${row.userId} failed:`, message);
				await db
					.update(discordAccounts)
					.set({ syncAttempts: row.attempts + 1, nextSyncAt: backoff(row.attempts + 1, now), syncError: message })
					.where(eq(discordAccounts.userId, row.userId));
				report.failed++;
				continue;
			}
		}
		await db
			.update(discordAccounts)
			.set({ syncedRoles: row.wanted, syncedAt: now, syncAttempts: 0, nextSyncAt: null, syncError: null })
			.where(eq(discordAccounts.userId, row.userId));
		report.synced++;
	}
	return report;
}

/** Take the WPE roles away right now (unlinking, account deletion). Best effort. */
export async function removeDiscordRoles(discordId: string) {
	if (!rolesEnabled()) return;
	try {
		await applyRoles(discordId, '');
	} catch (err) {
		if (!(err instanceof DiscordError && err.code === UNKNOWN_MEMBER)) {
			console.error('[discord] removing roles failed:', (err as Error).message);
		}
	}
}

// ---------------------------------------------------------------- topic channels

const GUILD_CATEGORY = 4;
const GUILD_FORUM = 15;
/** Discord allows 50 channels per category; a full one is continued as "National topics 2" etc. */
const CHANNELS_PER_CATEGORY = 50;
const CHANNELS_PER_RUN = 5;

const SCOPE_TITLES: Record<(typeof categories.scope.enumValues)[number], string> = {
	global: 'Global topics',
	supranational: 'Supranational topics',
	national: 'National topics',
	regional: 'Regional topics',
	local: 'Local topics'
};

type GuildChannel = {
	id: string;
	type: number;
	name: string;
	parent_id?: string | null;
	permission_overwrites?: unknown[];
};

type Topic = {
	id: number;
	slug: string;
	scope: keyof typeof SCOPE_TITLES;
	description: string;
	channelId: string | null;
	synced: string | null;
	attempts: number | null;
};

/** What a topic's channel should reflect; any change is applied on the next run. */
const channelState = (t: Pick<Topic, 'slug' | 'scope' | 'description'>) =>
	`${t.slug}|${t.scope}|${sha256(t.description)}`;

const channelTopic = (description: string) => (description ? excerpt(description, 1000) : undefined);

/** The Discord category for a scope with room left, created if there is none. */
async function parentFor(scope: Topic['scope'], channels: GuildChannel[]) {
	const base = SCOPE_TITLES[scope].toLowerCase();
	const candidates = channels
		.filter(
			(c) => c.type === GUILD_CATEGORY && (c.name.toLowerCase() === base || c.name.toLowerCase().startsWith(`${base} `))
		)
		.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
	const free = candidates.find((c) => channels.filter((ch) => ch.parent_id === c.id).length < CHANNELS_PER_CATEGORY);
	if (free) return free;
	const name = candidates.length ? `${SCOPE_TITLES[scope]} ${candidates.length + 1}` : SCOPE_TITLES[scope];
	const created = await request<GuildChannel>(`/guilds/${config.discord.guildId}/channels`, {
		method: 'POST',
		json: { name, type: GUILD_CATEGORY }
	});
	channels.push(created);
	return created;
}

/**
 * One forum channel per topic. A forum channel named like the topic's slug is adopted as it is; otherwise
 * the bot creates one in the category of the topic's scope, with that category's permissions.
 */
export async function syncDiscordChannels(now = new Date()) {
	const report = { created: 0, adopted: 0, updated: 0, failed: 0 };
	if (!discordThreadsEnabled()) return report;
	const topics: Topic[] = await db
		.select({
			id: categories.id,
			slug: categories.slug,
			scope: categories.scope,
			description: categories.description,
			channelId: discordChannels.channelId,
			synced: discordChannels.synced,
			attempts: discordChannels.attempts
		})
		.from(categories)
		.leftJoin(discordChannels, eq(discordChannels.categoryId, categories.id))
		.where(or(isNull(discordChannels.nextAttemptAt), lte(discordChannels.nextAttemptAt, now)))
		.orderBy(categories.id);
	const todo = topics.filter((t) => !t.channelId || t.synced !== channelState(t)).slice(0, CHANNELS_PER_RUN);
	if (!todo.length) return report;

	const channels = await request<GuildChannel[]>(`/guilds/${config.discord.guildId}/channels`);
	for (const t of todo) {
		try {
			if (!t.channelId) {
				const existing = channels.find((c) => c.type === GUILD_FORUM && c.name.toLowerCase() === t.slug);
				if (existing) {
					await saveChannel(t.id, {
						channelId: existing.id,
						synced: channelState(t),
						attempts: 0,
						nextAttemptAt: null,
						error: null
					});
					report.adopted++;
					continue;
				}
				const parent = await parentFor(t.scope, channels);
				const created = await request<GuildChannel>(`/guilds/${config.discord.guildId}/channels`, {
					method: 'POST',
					json: {
						name: t.slug,
						type: GUILD_FORUM,
						parent_id: parent.id,
						topic: channelTopic(t.description),
						permission_overwrites: parent.permission_overwrites ?? []
					}
				});
				channels.push(created);
				await saveChannel(t.id, {
					channelId: created.id,
					synced: channelState(t),
					attempts: 0,
					nextAttemptAt: null,
					error: null
				});
				report.created++;
			} else {
				const movedScope = t.synced?.split('|')[1] !== t.scope;
				const parent = movedScope ? await parentFor(t.scope, channels) : null;
				await request(`/channels/${t.channelId}`, {
					method: 'PATCH',
					json: { name: t.slug, topic: channelTopic(t.description) ?? '', ...(parent ? { parent_id: parent.id } : {}) }
				});
				await saveChannel(t.id, { synced: channelState(t), attempts: 0, nextAttemptAt: null, error: null });
				report.updated++;
			}
		} catch (err) {
			if (isBusy(err)) break; // the remaining channels follow on the next run
			if (err instanceof DiscordError && err.code === UNKNOWN_CHANNEL && t.channelId) {
				// Deleted on Discord: every topic has a channel, so it is created again on the next run.
				await saveChannel(t.id, { channelId: null, synced: null, error: null });
				continue;
			}
			const message = (err as Error).message.slice(0, 500);
			const attempts = (t.attempts ?? 0) + 1;
			console.error(`[discord] channel for topic ${t.slug} failed (attempt ${attempts}):`, message);
			await saveChannel(t.id, { attempts, nextAttemptAt: backoff(attempts, now), error: message });
			report.failed++;
		}
	}
	return report;
}

async function saveChannel(categoryId: number, patch: Partial<typeof discordChannels.$inferInsert>) {
	await db
		.insert(discordChannels)
		.values({ categoryId, ...patch })
		.onConflictDoUpdate({ target: discordChannels.categoryId, set: { ...patch, updatedAt: new Date() } });
}

// ---------------------------------------------------------------- one post per proposal

const OPEN_STAGES = ['proposal', 'ballot'] as const;
const LOCKED = 'locked';
/** The post was deleted on Discord by a moderator: leave it alone. */
const DELETED = 'deleted';

const initiativeUrl = (slug: string) => `${config.publicUrl}/initiatives/${slug}`;

const STAGE_MESSAGES: Record<string, (url: string) => string> = {
	ballot: (url) => `🗳️ **Voting has started** on this proposal. Cast your vote on the website: ${url}`,
	adopted: (url) => `✅ **This proposal was adopted** by the World Parliament Experiment. Results: ${url}`,
	rejected: (url) => `❌ **This proposal was not adopted.** Results: ${url}`,
	proposal: (url) => `This proposal is open for support again: ${url}`
};

/** Link to the forum post, or null when there is none (yet). */
export async function discordThreadUrl(initiativeId: number): Promise<string | null> {
	if (!config.discord.guildId) return null;
	const [row] = await db
		.select({ threadId: discordThreads.threadId, announced: discordThreads.announced })
		.from(discordThreads)
		.where(eq(discordThreads.initiativeId, initiativeId));
	if (!row?.threadId || row.announced === DELETED || row.announced === LOCKED) return null;
	return `https://discord.com/channels/${config.discord.guildId}/${row.threadId}`;
}

type ThreadWork = {
	id: number;
	categoryId: number;
	slug: string;
	title: string;
	summary: string;
	createdAt: Date;
	stage: string;
	hidden: boolean;
	category: string;
	channelId: string | null;
	threadId: string | null;
	announced: string | null;
	attempts: number | null;
};

/**
 * A server may have at most 1,000 active threads. Posts for proposals from before the bot reached them
 * (the backlog after switching Discord on) archive after an hour without activity; they stay listed in
 * the channel and reopen when someone replies. New proposals stay active for a day.
 */
const archiveAfter = (createdAt: Date, now: Date) => (now.getTime() - createdAt.getTime() > DAY ? 60 : 1440);

async function createThread(w: ThreadWork, now: Date) {
	const url = initiativeUrl(w.slug);
	const thread = await request<{ id: string }>(`/channels/${w.channelId}/threads`, {
		method: 'POST',
		json: {
			name: w.title.length > 100 ? `${w.title.slice(0, 99)}…` : w.title,
			auto_archive_duration: archiveAfter(w.createdAt, now),
			message: {
				content:
					w.stage === 'ballot'
						? `🗳️ Voting is open on this proposal. Discuss it here and vote on the website: ${url}`
						: `📜 New proposal on the World Parliament Experiment. Discuss it here and support it on the website: ${url}`,
				embeds: [
					{
						title: w.title.slice(0, 256),
						url,
						description: w.summary ? excerpt(w.summary, 1000) : undefined,
						footer: { text: `Topic: ${w.category}` }
					}
				],
				allowed_mentions: { parse: [] }
			}
		}
	});
	return thread.id;
}

async function updateThread(w: ThreadWork, wanted: string) {
	const thread = w.threadId!;
	if (wanted === LOCKED) {
		await request(`/channels/${thread}`, { method: 'PATCH', json: { locked: true, archived: true } });
		return;
	}
	if (w.announced === LOCKED) {
		// Unhidden by a moderator: reopen without repeating announcements.
		await request(`/channels/${thread}`, { method: 'PATCH', json: { locked: false, archived: false } });
		return;
	}
	const message = STAGE_MESSAGES[wanted];
	if (message) {
		await request(`/channels/${thread}/messages`, {
			method: 'POST',
			json: { content: message(initiativeUrl(w.slug)), allowed_mentions: { parse: [] } }
		});
	}
}

/** Open a post for each open proposal in its topic's channel and follow stage changes and moderation. */
export async function syncDiscordThreads(now = new Date()) {
	const report = { created: 0, updated: 0, failed: 0, paused: false };
	if (!discordThreadsEnabled()) return report;
	const wanted = sql<string>`case when ${initiatives.hidden} then ${LOCKED} else ${initiatives.stage}::text end`;
	const work: ThreadWork[] = await db
		.select({
			id: initiatives.id,
			categoryId: initiatives.categoryId,
			slug: initiatives.slug,
			title: initiatives.title,
			summary: initiatives.summary,
			createdAt: initiatives.createdAt,
			stage: initiatives.stage,
			hidden: initiatives.hidden,
			category: categories.name,
			channelId: discordChannels.channelId,
			threadId: discordThreads.threadId,
			announced: discordThreads.announced,
			attempts: discordThreads.attempts
		})
		.from(initiatives)
		.innerJoin(categories, eq(categories.id, initiatives.categoryId))
		.leftJoin(discordChannels, eq(discordChannels.categoryId, initiatives.categoryId))
		.leftJoin(discordThreads, eq(discordThreads.initiativeId, initiatives.id))
		.where(
			and(
				or(isNull(discordThreads.nextAttemptAt), lte(discordThreads.nextAttemptAt, now)),
				or(
					// no post yet: open, visible proposals whose topic channel exists
					and(
						isNull(discordThreads.threadId),
						isNotNull(discordChannels.channelId),
						eq(initiatives.hidden, false),
						inArray(initiatives.stage, [...OPEN_STAGES])
					),
					and(
						isNotNull(discordThreads.threadId),
						ne(discordThreads.announced, DELETED),
						ne(discordThreads.announced, wanted)
					)
				)
			)
		)
		.orderBy(desc(initiatives.id))
		.limit(THREADS_PER_RUN);

	for (const w of work) {
		const target = w.hidden ? LOCKED : w.stage;
		try {
			if (!w.threadId) {
				const threadId = await createThread(w, now);
				await saveThread(w.id, { threadId, announced: target, attempts: 0, nextAttemptAt: null, error: null });
				report.created++;
			} else {
				await updateThread(w, target);
				await saveThread(w.id, { announced: target, attempts: 0, nextAttemptAt: null, error: null });
				report.updated++;
			}
		} catch (err) {
			if (isBusy(err)) {
				// Try this one again in a minute and leave the rest of the batch for later runs.
				await saveThread(w.id, { nextAttemptAt: new Date(now.getTime() + MINUTE), error: null });
				report.paused = true;
				break;
			}
			if (err instanceof DiscordError && err.code === UNKNOWN_CHANNEL) {
				if (w.threadId) {
					await saveThread(w.id, { announced: DELETED, error: 'The post was deleted on Discord.' });
				} else {
					// The topic's channel is gone: recreate it, then post there.
					await saveChannel(w.categoryId, { channelId: null, synced: null, error: null });
				}
				continue;
			}
			const message = (err as Error).message.slice(0, 500);
			const attempts = (w.attempts ?? 0) + 1;
			console.error(`[discord] forum post for initiative ${w.id} failed (attempt ${attempts}):`, message);
			await saveThread(w.id, { attempts, nextAttemptAt: backoff(attempts, now), error: message });
			report.failed++;
		}
	}
	return report;
}

async function saveThread(initiativeId: number, patch: Partial<typeof discordThreads.$inferInsert>) {
	await db
		.insert(discordThreads)
		.values({ initiativeId, ...patch })
		.onConflictDoUpdate({ target: discordThreads.initiativeId, set: { ...patch, updatedAt: new Date() } });
}

// ---------------------------------------------------------------- scheduler and admin

export async function maintainDiscord(now = new Date()) {
	const channels = await syncDiscordChannels(now);
	if (channels.created || channels.adopted || channels.updated || channels.failed)
		console.info('[discord] channels', channels);
	const threads = await syncDiscordThreads(now);
	if (threads.created || threads.updated || threads.failed || threads.paused) console.info('[discord] posts', threads);
	const roles = await syncDiscordRoles(now);
	if (roles.failed) console.info('[discord] roles', roles);
}

/** Overview for Admin › Social media. */
export async function discordStatus() {
	const { discord } = config;
	const [[accounts], [threads], [channels], postFailures, channelFailures] = await Promise.all([
		db
			.select({
				linked: sql<number>`count(*)::int`,
				failing: sql<number>`count(*) filter (where ${discordAccounts.syncError} is not null)::int`
			})
			.from(discordAccounts),
		db.select({ posts: sql<number>`count(${discordThreads.threadId})::int` }).from(discordThreads),
		db
			.select({
				linked: sql<number>`count(${discordChannels.channelId})::int`,
				topics: sql<number>`count(*)::int`
			})
			.from(categories)
			.leftJoin(discordChannels, eq(discordChannels.categoryId, categories.id)),
		db
			.select({ slug: initiatives.slug, title: initiatives.title, error: discordThreads.error })
			.from(discordThreads)
			.innerJoin(initiatives, eq(initiatives.id, discordThreads.initiativeId))
			.where(and(isNotNull(discordThreads.error), ne(discordThreads.announced, DELETED)))
			.orderBy(desc(discordThreads.updatedAt))
			.limit(10),
		db
			.select({ slug: categories.slug, title: categories.name, error: discordChannels.error })
			.from(discordChannels)
			.innerJoin(categories, eq(categories.id, discordChannels.categoryId))
			.where(isNotNull(discordChannels.error))
			.limit(10)
	]);
	return {
		login: discordLoginEnabled(),
		bot: botEnabled(),
		forum: discordThreadsEnabled(),
		roles: rolesEnabled(),
		inviteUrl: discord.inviteUrl,
		linked: accounts?.linked ?? 0,
		failingAccounts: accounts?.failing ?? 0,
		channels: channels?.linked ?? 0,
		topics: channels?.topics ?? 0,
		posts: threads?.posts ?? 0,
		failures: [
			...channelFailures.map((f) => ({ href: `/topics/${f.slug}`, title: f.title, error: f.error })),
			...postFailures.map((f) => ({ href: `/initiatives/${f.slug}`, title: f.title, error: f.error }))
		]
	};
}
