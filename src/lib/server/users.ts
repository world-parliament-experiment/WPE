import { and, count, desc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { eligibleUserWhere } from './auth.js';
import { hashPassword, hasPassword, NO_PASSWORD, randomToken, verifyPassword } from './crypto.js';
import { db } from './db/index.js';
import {
	auditLog,
	categories,
	categorySubscriptions,
	delegations,
	discordAccounts,
	follows,
	initiatives,
	phoneVerifications,
	publicVotes,
	sessions,
	tokens,
	users,
	votings
} from './db/schema.js';
import { removeDiscordRoles } from './integrations/discord.js';
import { subscribeCountry, subscribeDefaults } from './subscriptions.js';

export const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const MIN_PASSWORD = 10;

export type FieldErrors = Partial<Record<string, string>>;

export async function registerUser(
	input: {
		username: string;
		displayName: string;
		email: string;
		/** null: account without password (signed up with Discord); a password can be set later. */
		password: string | null;
		country?: string | null;
		locale?: string;
	},
	/** `emailVerified`: Discord confirmed the address. Voting still needs the phone check (`isVerified`). */
	{ validateOnly = false, emailVerified = false } = {}
) {
	const errors: FieldErrors = {};
	if (!USERNAME_RE.test(input.username)) errors.username = 'invalid_username';
	if (input.displayName.trim().length < 2 || input.displayName.length > 60) errors.displayName = 'invalid_name';
	if (!EMAIL_RE.test(input.email)) errors.email = 'invalid_email';
	if (input.password !== null && input.password.length < MIN_PASSWORD) errors.password = 'password_too_short';
	if (Object.keys(errors).length) return { errors };

	const [clash] = await db
		.select({ username: users.username, email: users.email })
		.from(users)
		.where(sql`lower(${users.username}) = lower(${input.username}) or lower(${users.email}) = lower(${input.email})`);
	if (clash) {
		if (clash.username.toLowerCase() === input.username.toLowerCase()) errors.username = 'username_taken';
		else errors.email = 'email_taken';
		return { errors };
	}

	if (validateOnly) return { errors };

	const passwordHash = input.password === null ? NO_PASSWORD : await hashPassword(input.password);
	const user = await db.transaction(async (tx) => {
		const [user] = await tx
			.insert(users)
			.values({
				username: input.username,
				displayName: input.displayName.trim(),
				email: input.email.trim(),
				passwordHash,
				emailVerifiedAt: emailVerified ? new Date() : null,
				country: input.country || null,
				locale: input.locale ?? 'en'
			})
			.returning();
		await subscribeDefaults(user.id, user.country, tx);
		return user;
	});
	return { user };
}

export async function getUserByUsername(username: string) {
	const [user] = await db
		.select({
			id: users.id,
			username: users.username,
			displayName: users.displayName,
			bio: users.bio,
			country: users.country,
			city: users.city,
			role: users.role,
			isAi: users.isAi,
			aiPersona: users.aiPersona,
			disabled: users.disabled,
			createdAt: users.createdAt
		})
		.from(users)
		.where(sql`lower(${users.username}) = lower(${username})`);
	return user;
}

export async function profileStats(userId: number) {
	const [[trust], [authored], votes] = await Promise.all([
		db.select({ n: count() }).from(delegations).where(eq(delegations.delegateId, userId)),
		db
			.select({ n: count() })
			.from(initiatives)
			.where(and(eq(initiatives.authorId, userId), eq(initiatives.hidden, false))),
		db
			.select({
				choice: publicVotes.choice,
				weight: publicVotes.weight,
				kind: votings.kind,
				talliedAt: votings.talliedAt,
				outcome: votings.outcome,
				title: initiatives.title,
				slug: initiatives.slug
			})
			.from(publicVotes)
			.innerJoin(votings, eq(votings.id, publicVotes.votingId))
			.innerJoin(initiatives, eq(initiatives.id, votings.initiativeId))
			.where(and(eq(publicVotes.userId, userId), eq(initiatives.hidden, false)))
			.orderBy(desc(votings.talliedAt))
			.limit(50)
	]);
	return { trustedBy: trust.n, authored: authored.n, publicVotes: votes };
}

/** Delegate search for autocompletion: eligible humans only. */
export async function searchDelegates(q: string, excludeUserId?: number, limit = 8) {
	const term = `%${q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
	const trusted = sql<number>`(select count(*)::int from ${delegations} d where d.delegate_id = ${users.id})`;
	return db
		.select({ username: users.username, displayName: users.displayName, country: users.country, trustedBy: trusted })
		.from(users)
		.where(
			and(
				eligibleUserWhere(),
				excludeUserId ? ne(users.id, excludeUserId) : undefined,
				q.trim() ? or(ilike(users.username, term), ilike(users.displayName, term)) : undefined
			)
		)
		.orderBy(desc(trusted), users.displayName)
		.limit(limit);
}

export async function topDelegates(limit = 6) {
	return searchDelegates('', undefined, limit);
}

export async function listCategories() {
	const open = sql<number>`(select count(*)::int from ${initiatives} i where i.category_id = ${categories.id} and not i.hidden and i.stage in ('proposal','ballot'))`;
	const total = sql<number>`(select count(*)::int from ${initiatives} i where i.category_id = ${categories.id} and not i.hidden)`;
	return db
		.select({
			id: categories.id,
			slug: categories.slug,
			name: categories.name,
			description: categories.description,
			scope: categories.scope,
			countryCode: categories.countryCode,
			open,
			total
		})
		.from(categories)
		.orderBy(categories.scope, categories.name);
}

export async function getCategory(slug: string) {
	const [category] = await db.select().from(categories).where(eq(categories.slug, slug));
	return category;
}

export interface ProfileInput {
	displayName: string;
	bio: string;
	country: string | null;
	city: string | null;
	locale: string;
}

export async function getSettings(userId: number) {
	const [row] = await db
		.select({
			displayName: users.displayName,
			bio: users.bio,
			country: users.country,
			city: users.city,
			locale: users.locale,
			email: users.email
		})
		.from(users)
		.where(eq(users.id, userId));
	return row;
}

export async function updateProfile(userId: number, input: ProfileInput) {
	const [before] = await db.select({ country: users.country }).from(users).where(eq(users.id, userId));
	await db.update(users).set(input).where(eq(users.id, userId));
	if (input.country !== before?.country) await subscribeCountry(userId, input.country);
}

export async function userHasPassword(userId: number) {
	const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, userId));
	return !!row && hasPassword(row.hash);
}

export async function changePassword(userId: number, current: string, next: string) {
	const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, userId));
	// Accounts created with Discord have no password yet, so there is nothing to confirm.
	if (!row || (hasPassword(row.hash) && !(await verifyPassword(current, row.hash)))) return 'wrong_password' as const;
	if (next.length < MIN_PASSWORD) return 'password_too_short' as const;
	await db
		.update(users)
		.set({ passwordHash: await hashPassword(next) })
		.where(eq(users.id, userId));
	return null;
}

/**
 * Deleting an account anonymises it: personal data is wiped, the person's delegations (both directions)
 * are removed so delegators get their vote back, and authored content stays attributed to "deleted".
 * Public delegate records of past ballots remain, as they are part of the public record of those votes.
 */
export async function deleteAccount(userId: number) {
	const [discord] = await db
		.select({ discordId: discordAccounts.discordId })
		.from(discordAccounts)
		.where(eq(discordAccounts.userId, userId));
	if (discord) await removeDiscordRoles(discord.discordId);
	await db.transaction(async (tx) => {
		await tx.delete(discordAccounts).where(eq(discordAccounts.userId, userId));
		await tx.delete(delegations).where(or(eq(delegations.delegatorId, userId), eq(delegations.delegateId, userId)));
		await tx.delete(follows).where(eq(follows.userId, userId));
		await tx.delete(categorySubscriptions).where(eq(categorySubscriptions.userId, userId));
		await tx.delete(tokens).where(eq(tokens.userId, userId));
		await tx.delete(phoneVerifications).where(eq(phoneVerifications.userId, userId));
		await tx.delete(sessions).where(eq(sessions.userId, userId));
		await tx
			.update(users)
			.set({
				username: `deleted-${userId}`,
				displayName: 'Deleted user',
				email: `deleted-${userId}@invalid`,
				emailVerifiedAt: null,
				passwordHash: await hashPassword(randomToken()),
				bio: '',
				country: null,
				city: null,
				legalNameEnc: null,
				phoneEnc: null,
				phoneHash: null,
				phoneVerifiedAt: null,
				disabled: true,
				role: 'user'
			})
			.where(eq(users.id, userId));
		await tx.insert(auditLog).values({ actorId: null, action: 'user.deleted', entity: 'user', entityId: userId });
	});
}
