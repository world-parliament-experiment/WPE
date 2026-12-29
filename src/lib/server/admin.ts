import { and, count, desc, eq, gt, ilike, or, sql } from 'drizzle-orm';
import { slugify } from '../text.js';
import { db } from './db/index.js';
import { auditLog, categories, comments, initiatives, users } from './db/schema.js';
import { subscribeToNewCategory } from './subscriptions.js';

export type Role = (typeof users.role.enumValues)[number];
export const ROLES = users.role.enumValues;
export const SCOPES = categories.scope.enumValues;

export async function audit(
	actorId: number,
	action: string,
	entity: string,
	entityId?: number | null,
	details?: Record<string, unknown>
) {
	await db.insert(auditLog).values({ actorId, action, entity, entityId: entityId ?? null, details: details ?? null });
}

export async function moderationCounts() {
	const [[reported], [hiddenInitiatives], [unverified]] = await Promise.all([
		db
			.select({ n: count() })
			.from(comments)
			.where(and(eq(comments.state, 'visible'), gt(comments.reports, 0))),
		db.select({ n: count() }).from(initiatives).where(eq(initiatives.hidden, true)),
		db
			.select({ n: count() })
			.from(users)
			.where(sql`${users.emailVerifiedAt} is null and not ${users.disabled}`)
	]);
	return { reported: reported.n, hiddenInitiatives: hiddenInitiatives.n, unverified: unverified.n };
}

export async function listUsers({ q = '', page = 1, pageSize = 30 } = {}) {
	const term = `%${q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
	const where = q.trim()
		? or(ilike(users.username, term), ilike(users.displayName, term), ilike(users.email, term))
		: undefined;
	const [rows, [{ total }]] = await Promise.all([
		db
			.select({
				id: users.id,
				username: users.username,
				displayName: users.displayName,
				email: users.email,
				role: users.role,
				verified: sql<boolean>`${users.emailVerifiedAt} is not null`,
				phoneVerified: sql<boolean>`${users.phoneVerifiedAt} is not null`,
				disabled: users.disabled,
				isAi: users.isAi,
				createdAt: users.createdAt,
				lastLoginAt: users.lastLoginAt
			})
			.from(users)
			.where(where)
			.orderBy(desc(users.createdAt))
			.limit(pageSize)
			.offset((page - 1) * pageSize),
		db.select({ total: count() }).from(users).where(where)
	]);
	return { rows, total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getUserBrief(id: number) {
	const [row] = await db
		.select({ id: users.id, role: users.role, username: users.username })
		.from(users)
		.where(eq(users.id, id));
	return row;
}

export async function updateUser(
	id: number,
	patch: Partial<{ role: Role; disabled: boolean; emailVerifiedAt: Date; phoneVerifiedAt: Date }>
) {
	await db.update(users).set(patch).where(eq(users.id, id));
}

export async function createCategory(input: {
	name: string;
	description: string;
	scope: (typeof SCOPES)[number];
	countryCode: string | null;
}) {
	const [row] = await db
		.insert(categories)
		.values({ ...input, slug: slugify(input.name) })
		.returning({ id: categories.id });
	await subscribeToNewCategory(row.id);
	return row.id;
}

export async function updateCategory(
	id: number,
	input: { name: string; description: string; scope: (typeof SCOPES)[number]; countryCode: string | null }
) {
	await db.update(categories).set(input).where(eq(categories.id, id));
}

/** Returns false if the category still has initiatives. */
export async function deleteCategory(id: number) {
	const [{ n }] = await db.select({ n: count() }).from(initiatives).where(eq(initiatives.categoryId, id));
	if (n > 0) return false;
	await db.delete(categories).where(eq(categories.id, id));
	return true;
}

export async function setInitiativeHidden(id: number, hidden: boolean) {
	await db.update(initiatives).set({ hidden }).where(eq(initiatives.id, id));
}

export async function moderationQueue() {
	return db
		.select({
			id: comments.id,
			body: comments.body,
			state: comments.state,
			reports: comments.reports,
			createdAt: comments.createdAt,
			author: { username: users.username, displayName: users.displayName },
			initiative: { title: initiatives.title, slug: initiatives.slug }
		})
		.from(comments)
		.innerJoin(initiatives, eq(initiatives.id, comments.initiativeId))
		.leftJoin(users, eq(users.id, comments.authorId))
		.where(or(and(eq(comments.state, 'visible'), gt(comments.reports, 0)), eq(comments.state, 'hidden')))
		.orderBy(desc(comments.reports), desc(comments.createdAt))
		.limit(100);
}

export async function approveComment(id: number) {
	await db.update(comments).set({ state: 'visible', reports: 0, updatedAt: new Date() }).where(eq(comments.id, id));
}

export async function auditEntries(limit = 200) {
	return db
		.select({
			id: auditLog.id,
			action: auditLog.action,
			entity: auditLog.entity,
			entityId: auditLog.entityId,
			details: auditLog.details,
			createdAt: auditLog.createdAt,
			actor: users.username
		})
		.from(auditLog)
		.leftJoin(users, eq(users.id, auditLog.actorId))
		.orderBy(desc(auditLog.createdAt), desc(auditLog.id))
		.limit(limit);
}
