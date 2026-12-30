import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from './db/index.js';
import { comments, users } from './db/schema.js';
import { aiAssistant } from './integrations/ai.js';
import { ContentRejected } from './initiatives.js';

export const MAX_COMMENT = 4000;

export async function listComments(initiativeId: number, { includeHidden = false } = {}) {
	const rows = await db
		.select({
			id: comments.id,
			parentId: comments.parentId,
			body: comments.body,
			state: comments.state,
			reports: comments.reports,
			createdAt: comments.createdAt,
			author: { id: users.id, username: users.username, displayName: users.displayName, isAi: users.isAi }
		})
		.from(comments)
		.leftJoin(users, eq(users.id, comments.authorId))
		.where(
			and(eq(comments.initiativeId, initiativeId), includeHidden ? undefined : sql`${comments.state} <> 'deleted'`)
		)
		.orderBy(asc(comments.createdAt));

	const visible = rows.map((c) => (c.state === 'visible' || includeHidden ? c : { ...c, body: '', author: null }));
	type Node = (typeof visible)[number] & { replies: typeof visible };
	const roots: Node[] = [];
	const byId = new Map<number, Node>();
	for (const c of visible) byId.set(c.id, { ...c, replies: [] });
	for (const c of byId.values()) {
		const parent = c.parentId ? byId.get(c.parentId) : undefined;
		if (parent) parent.replies.push(c);
		else roots.push(c);
	}
	return roots;
}

export async function addComment(input: {
	initiativeId: number;
	authorId: number;
	body: string;
	parentId?: number | null;
}) {
	const body = input.body.trim();
	if (!body || body.length > MAX_COMMENT) throw new ContentRejected('length');
	const verdict = await aiAssistant.moderate(body);
	if (!verdict.allowed) throw new ContentRejected(verdict.reason ?? 'rejected');

	let parentId: number | null = null;
	if (input.parentId) {
		// Only one level of replies keeps threads readable on small screens.
		const [parent] = await db
			.select({ id: comments.id, parentId: comments.parentId })
			.from(comments)
			.where(and(eq(comments.id, input.parentId), eq(comments.initiativeId, input.initiativeId)));
		parentId = parent ? (parent.parentId ?? parent.id) : null;
	}
	const [comment] = await db
		.insert(comments)
		.values({ initiativeId: input.initiativeId, authorId: input.authorId, body, parentId })
		.returning();
	return comment;
}

export async function reportComment(id: number) {
	await db
		.update(comments)
		.set({ reports: sql`${comments.reports} + 1` })
		.where(eq(comments.id, id));
}

export async function setCommentState(id: number, state: 'visible' | 'hidden' | 'deleted') {
	await db.update(comments).set({ state, updatedAt: new Date() }).where(eq(comments.id, id));
}

/** Authors erase their own comment: unlike a moderator's "delete", the text is gone for good. */
export async function deleteOwnComment(id: number, userId: number) {
	await db
		.update(comments)
		.set({ state: 'deleted', body: '', updatedAt: new Date() })
		.where(and(eq(comments.id, id), eq(comments.authorId, userId)));
}
