import { and, eq, gt, isNotNull, lt, sql } from 'drizzle-orm';
import { config } from './config.js';
import { hashPassword, isLegacyHash, randomToken, sha256, verifyPassword } from './crypto.js';
import { db } from './db/index.js';
import { phoneVerifications, sessions, tokens, users, type User } from './db/schema.js';

export const SESSION_COOKIE = 'wpe_session';
const SESSION_DAYS = 30;
const DAY = 86_400_000;

export type SessionUser = Pick<
	User,
	| 'id'
	| 'username'
	| 'displayName'
	| 'email'
	| 'role'
	| 'emailVerifiedAt'
	| 'phoneVerifiedAt'
	| 'isAi'
	| 'disabled'
	| 'locale'
>;

const sessionUserColumns = {
	id: users.id,
	username: users.username,
	displayName: users.displayName,
	email: users.email,
	role: users.role,
	emailVerifiedAt: users.emailVerifiedAt,
	phoneVerifiedAt: users.phoneVerifiedAt,
	isAi: users.isAi,
	disabled: users.disabled,
	locale: users.locale
};

/**
 * Eligible voter: confirmed e-mail and – unless PHONE_VERIFICATION=off – a verified mobile number.
 * This applies to every account: signing in with Discord can confirm the e-mail, never the phone check.
 */
export const isVerified = (user: Pick<User, 'emailVerifiedAt' | 'phoneVerifiedAt'>) =>
	!!user.emailVerifiedAt && (!config.phone.required || !!user.phoneVerifiedAt);

/** SQL version of `isVerified`, for active human accounts. */
export const eligibleUserWhere = () =>
	and(
		eq(users.disabled, false),
		eq(users.isAi, false),
		isNotNull(users.emailVerifiedAt),
		config.phone.required ? isNotNull(users.phoneVerifiedAt) : undefined
	);

export const cookieOptions = (expires: Date) => ({
	path: '/',
	httpOnly: true,
	sameSite: 'lax' as const,
	secure: config.isProd,
	expires
});

export async function createSession(userId: number) {
	const token = randomToken();
	const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY);
	await db.insert(sessions).values({ id: sha256(token), userId, expiresAt });
	await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
	return { token, expiresAt };
}

/** Validate a session token, sliding its expiry when it is more than halfway through. */
export async function validateSession(token: string) {
	const id = sha256(token);
	const [row] = await db
		.select({ user: sessionUserColumns, expiresAt: sessions.expiresAt })
		.from(sessions)
		.innerJoin(users, eq(users.id, sessions.userId))
		.where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())));
	if (!row || row.user.disabled) return null;

	let expiresAt = row.expiresAt;
	if (expiresAt.getTime() - Date.now() < (SESSION_DAYS / 2) * DAY) {
		expiresAt = new Date(Date.now() + SESSION_DAYS * DAY);
		await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id));
	}
	return { user: row.user as SessionUser, expiresAt };
}

export async function invalidateSession(token: string) {
	await db.delete(sessions).where(eq(sessions.id, sha256(token)));
}

export async function invalidateUserSessions(userId: number) {
	await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function purgeExpired() {
	const now = new Date();
	await db.delete(sessions).where(lt(sessions.expiresAt, now));
	await db.delete(tokens).where(lt(tokens.expiresAt, now));
	await db.delete(phoneVerifications).where(lt(phoneVerifications.expiresAt, now));
}

export async function findUserByLogin(login: string) {
	const [user] = await db
		.select()
		.from(users)
		.where(sql`lower(${users.username}) = lower(${login}) or lower(${users.email}) = lower(${login})`);
	return user;
}

// Hash used to equalise timing when a login name doesn't exist.
let dummyHash: Promise<string> | undefined;

export async function authenticate(login: string, password: string) {
	const user = await findUserByLogin(login);
	if (!user) {
		dummyHash ??= hashPassword('timing-equaliser');
		await verifyPassword(password, await dummyHash);
		return null;
	}
	if (!(await verifyPassword(password, user.passwordHash)) || user.disabled) return null;
	if (isLegacyHash(user.passwordHash)) {
		await db
			.update(users)
			.set({ passwordHash: await hashPassword(password) })
			.where(eq(users.id, user.id));
	}
	return user;
}

export type TokenPurpose = (typeof tokens.purpose.enumValues)[number];

export async function issueToken(userId: number, purpose: TokenPurpose) {
	const token = randomToken();
	const hours = purpose === 'verify_email' ? 72 : 2;
	await db.delete(tokens).where(and(eq(tokens.userId, userId), eq(tokens.purpose, purpose)));
	await db
		.insert(tokens)
		.values({ id: sha256(token), userId, purpose, expiresAt: new Date(Date.now() + hours * 3_600_000) });
	return token;
}

/** The user id a still valid token belongs to, without using it up (e.g. to show a confirmation page). */
export async function peekToken(token: string, purpose: TokenPurpose) {
	const [row] = await db
		.select({ userId: tokens.userId })
		.from(tokens)
		.where(and(eq(tokens.id, sha256(token)), eq(tokens.purpose, purpose), gt(tokens.expiresAt, new Date())));
	return row?.userId ?? null;
}

/** Consume a single-use token; returns the user id or null. */
export async function consumeToken(token: string, purpose: TokenPurpose) {
	const [row] = await db
		.delete(tokens)
		.where(and(eq(tokens.id, sha256(token)), eq(tokens.purpose, purpose), gt(tokens.expiresAt, new Date())))
		.returning({ userId: tokens.userId });
	return row?.userId ?? null;
}

export const hasRole = (user: Pick<SessionUser, 'role'> | null | undefined, role: SessionUser['role']) => {
	const order = ['user', 'moderator', 'admin', 'superadmin'] as const;
	return !!user && order.indexOf(user.role) >= order.indexOf(role);
};
