import type { Cookies } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { config } from './config.js';
import { decrypt, encrypt, randomToken } from './crypto.js';
import { db } from './db/index.js';
import { discordAccounts, users } from './db/schema.js';
import { discordAuthorizeUrl, joinGuild, removeDiscordRoles, type DiscordProfile } from './integrations/discord.js';
import { USERNAME_RE } from './users.js';

/**
 * "Continue with Discord": signing in, signing up and linking. Discord can confirm a person's e-mail
 * address, but never replaces the phone check that voting requires (see `isVerified`).
 */

const STATE_COOKIE = 'wpe_discord_state';
const SIGNUP_COOKIE = 'wpe_discord_signup';
const STATE_MINUTES = 10;
/** Time to fill in the sign-up form after coming back from Discord. */
const SIGNUP_MINUTES = 30;

const cookie = (path: string, minutes: number) => ({
	path,
	httpOnly: true,
	sameSite: 'lax' as const,
	secure: config.isProd,
	maxAge: minutes * 60
});

/** Encrypted, so the access token and e-mail in it can't be read or forged in the browser. */
function sealed<T>(cookies: Cookies, name: string): T | null {
	const raw = cookies.get(name);
	if (!raw) return null;
	try {
		const value = JSON.parse(decrypt(raw)) as T & { expires: number };
		return value.expires > Date.now() ? value : null;
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------- OAuth round trip

type AuthState = { state: string; link: boolean; next: string; expires: number };

/** Remember where to return to and start the Discord authorisation. */
export function beginDiscordAuth(cookies: Cookies, { link, next }: { link: boolean; next: string }) {
	const state = randomToken(24);
	const value: AuthState = { state, link, next, expires: Date.now() + STATE_MINUTES * 60_000 };
	cookies.set(STATE_COOKIE, encrypt(JSON.stringify(value)), cookie('/auth/discord', STATE_MINUTES));
	return discordAuthorizeUrl(state);
}

/** The pending authorisation, if `state` matches (single use). */
export function takeDiscordAuth(cookies: Cookies, state: string | null): AuthState | null {
	const value = sealed<AuthState>(cookies, STATE_COOKIE);
	cookies.delete(STATE_COOKIE, { path: '/auth/discord' });
	return value && state && value.state === state ? value : null;
}

// ---------------------------------------------------------------- sign-up in two steps

export type PendingSignup = DiscordProfile & { expires: number };

export function savePendingSignup(cookies: Cookies, profile: DiscordProfile) {
	const value: PendingSignup = { ...profile, expires: Date.now() + SIGNUP_MINUTES * 60_000 };
	cookies.set(SIGNUP_COOKIE, encrypt(JSON.stringify(value)), cookie('/', SIGNUP_MINUTES));
}

export const pendingSignup = (cookies: Cookies) => sealed<PendingSignup>(cookies, SIGNUP_COOKIE);

export const clearPendingSignup = (cookies: Cookies) => cookies.delete(SIGNUP_COOKIE, { path: '/' });

/** A free username close to the Discord one, as a suggestion for the sign-up form. */
export async function suggestUsername(discordUsername: string) {
	let base = discordUsername
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '') // é → e
		.replace(/[^a-zA-Z0-9_.-]/g, '')
		.slice(0, 28);
	if (base.length < 3) base = `citizen${base}`;
	for (const candidate of [base, ...Array.from({ length: 5 }, () => `${base}${Math.floor(Math.random() * 1000)}`)]) {
		if (!USERNAME_RE.test(candidate)) continue;
		const [taken] = await db
			.select({ id: users.id })
			.from(users)
			.where(sql`lower(${users.username}) = lower(${candidate})`);
		if (!taken) return candidate;
	}
	return '';
}

// ---------------------------------------------------------------- linked accounts

export async function userByDiscordId(discordId: string) {
	const [row] = await db
		.select({ id: users.id, disabled: users.disabled })
		.from(discordAccounts)
		.innerJoin(users, eq(users.id, discordAccounts.userId))
		.where(eq(discordAccounts.discordId, discordId));
	return row ?? null;
}

export async function userByEmail(email: string) {
	const [row] = await db
		.select({ id: users.id })
		.from(users)
		.where(sql`lower(${users.email}) = lower(${email})`);
	return row ?? null;
}

export async function discordLinkOf(userId: number) {
	const [row] = await db
		.select({ discordId: discordAccounts.discordId, username: discordAccounts.discordUsername })
		.from(discordAccounts)
		.where(eq(discordAccounts.userId, userId));
	return row ?? null;
}

/**
 * Link a Discord account to a WPE account. Fails if either side is already linked elsewhere.
 * `syncedRoles: null` makes the scheduler apply the roles on its next run.
 */
export async function linkDiscord(userId: number, profile: Pick<DiscordProfile, 'id' | 'username'>) {
	const existing = await discordLinkOf(userId);
	if (existing && existing.discordId !== profile.id) return 'other_linked' as const;
	const owner = await userByDiscordId(profile.id);
	if (owner && owner.id !== userId) return 'taken' as const;
	await db
		.insert(discordAccounts)
		.values({ userId, discordId: profile.id, discordUsername: profile.username })
		.onConflictDoUpdate({
			target: discordAccounts.userId,
			set: { discordUsername: profile.username, syncedRoles: null, nextSyncAt: null, syncAttempts: 0 }
		});
	return null;
}

/** After every Discord sign-in: join the server (if they left) and refresh name and roles. */
export async function afterDiscordSignIn(userId: number, profile: DiscordProfile) {
	await joinGuild(profile.id, profile.accessToken);
	await db
		.update(discordAccounts)
		.set({ discordUsername: profile.username, syncedRoles: null, nextSyncAt: null, syncAttempts: 0 })
		.where(eq(discordAccounts.userId, userId));
}

export async function unlinkDiscord(userId: number) {
	const link = await discordLinkOf(userId);
	if (!link) return;
	await removeDiscordRoles(link.discordId);
	await db.delete(discordAccounts).where(eq(discordAccounts.userId, userId));
}
