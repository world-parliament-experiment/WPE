import { and, count, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { slugify } from '../text.js';
import { db } from './db/index.js';
import { auditLog, categories, comments, follows, initiatives, users, votings, type Voting } from './db/schema.js';
import { aiAssistant } from './integrations/ai.js';
import { queueSocialPosts } from './integrations/social.js';
import { subscribedTopics } from './subscriptions.js';
import { createProposalVoting } from './voting/service.js';

export type Stage = (typeof initiatives.stage.enumValues)[number];
export const STAGES = initiatives.stage.enumValues;

export class ContentRejected extends Error {
	constructor(public reason: string) {
		super(reason);
	}
}

async function uniqueSlug(base: string): Promise<string> {
	const slug = slugify(base);
	const rows = await db
		.select({ slug: initiatives.slug })
		.from(initiatives)
		.where(or(eq(initiatives.slug, slug), ilike(initiatives.slug, `${slug}-%`)));
	const taken = new Set(rows.map((r) => r.slug));
	if (!taken.has(slug)) return slug;
	for (let i = 2; ; i++) if (!taken.has(`${slug}-${i}`)) return `${slug}-${i}`;
}

export async function createInitiative(input: {
	authorId: number | null;
	categoryId: number;
	title: string;
	summary: string;
	body: string;
	sourceUrl?: string | null;
	skipModeration?: boolean;
}) {
	if (!input.skipModeration) {
		const verdict = await aiAssistant.moderate(`${input.title}\n${input.summary}\n${input.body}`);
		if (!verdict.allowed) throw new ContentRejected(verdict.reason ?? 'rejected');
	}
	const slug = await uniqueSlug(input.title);
	return db.transaction(async (tx) => {
		const [initiative] = await tx
			.insert(initiatives)
			.values({
				slug,
				categoryId: input.categoryId,
				authorId: input.authorId,
				title: input.title,
				summary: input.summary,
				body: input.body,
				sourceUrl: input.sourceUrl ?? null,
				stage: 'proposal'
			})
			.returning();
		await createProposalVoting(initiative.id, tx);
		await tx.insert(auditLog).values({
			actorId: input.authorId,
			action: 'initiative.created',
			entity: 'initiative',
			entityId: initiative.id
		});
		await queueSocialPosts(tx, initiative.id, 'proposal');
		return initiative;
	});
}

export type SortKey = 'new' | 'popular' | 'closing' | 'discussed' | 'decided';

export interface ListOptions {
	stage?: Stage | Stage[];
	categoryId?: number;
	authorId?: number;
	q?: string;
	sort?: SortKey;
	page?: number;
	pageSize?: number;
	includeHidden?: boolean;
	onlyHidden?: boolean;
	ids?: number[];
	/** Only initiatives in topics this member subscribed to. */
	subscriberId?: number;
}

const commentCount = sql<number>`(select count(*)::int from ${comments} c where c.initiative_id = ${initiatives.id} and c.state = 'visible')`;
const activeClosesAt = sql`(select min(v.closes_at) from ${votings} v where v.initiative_id = ${initiatives.id} and v.state = 'open')`;
const supportCount = sql`(select coalesce(max(v.yes), 0) from ${votings} v where v.initiative_id = ${initiatives.id} and v.kind = 'support')`;

export async function listInitiatives(opts: ListOptions = {}) {
	const page = Math.max(1, opts.page ?? 1);
	const pageSize = Math.min(60, opts.pageSize ?? 12);
	const where: SQL[] = [];
	if (opts.onlyHidden) where.push(eq(initiatives.hidden, true));
	else if (!opts.includeHidden) where.push(eq(initiatives.hidden, false));
	if (opts.stage) {
		where.push(Array.isArray(opts.stage) ? inArray(initiatives.stage, opts.stage) : eq(initiatives.stage, opts.stage));
	}
	if (opts.categoryId) where.push(eq(initiatives.categoryId, opts.categoryId));
	if (opts.authorId) where.push(eq(initiatives.authorId, opts.authorId));
	if (opts.subscriberId) where.push(inArray(initiatives.categoryId, subscribedTopics(opts.subscriberId)));
	if (opts.ids) where.push(opts.ids.length ? inArray(initiatives.id, opts.ids) : sql`false`);
	if (opts.q?.trim()) {
		const term = `%${opts.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
		where.push(or(ilike(initiatives.title, term), ilike(initiatives.summary, term), ilike(initiatives.body, term))!);
	}
	const order = {
		new: [desc(initiatives.createdAt)],
		popular: [desc(supportCount), desc(initiatives.views)],
		closing: [sql`${activeClosesAt} asc nulls last`],
		discussed: [desc(commentCount), desc(initiatives.createdAt)],
		decided: [sql`${initiatives.decidedAt} desc nulls last`]
	}[opts.sort ?? 'new'];

	const condition = where.length ? and(...where) : undefined;
	const [rows, [{ total }]] = await Promise.all([
		db
			.select({
				id: initiatives.id,
				slug: initiatives.slug,
				title: initiatives.title,
				summary: sql<string>`coalesce(nullif(${initiatives.summary}, ''), left(${initiatives.body}, 280))`,
				stage: initiatives.stage,
				hidden: initiatives.hidden,
				views: initiatives.views,
				createdAt: initiatives.createdAt,
				decidedAt: initiatives.decidedAt,
				category: {
					id: categories.id,
					name: categories.name,
					slug: categories.slug,
					scope: categories.scope,
					countryCode: categories.countryCode
				},
				comments: commentCount
			})
			.from(initiatives)
			.innerJoin(categories, eq(categories.id, initiatives.categoryId))
			.where(condition)
			.orderBy(...order, desc(initiatives.id))
			.limit(pageSize)
			.offset((page - 1) * pageSize),
		db.select({ total: count() }).from(initiatives).where(condition)
	]);

	const vs = rows.length
		? await db
				.select()
				.from(votings)
				.where(
					inArray(
						votings.initiativeId,
						rows.map((r) => r.id)
					)
				)
		: [];
	const items = rows.map((r) => ({ ...r, ...pickVotings(vs.filter((v) => v.initiativeId === r.id)) }));
	return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export type InitiativeListItem = Awaited<ReturnType<typeof listInitiatives>>['items'][number];

/** Public view of a voting: decision results stay sealed until the voting is closed. */
export function publicVoting(v: Voting | undefined) {
	if (!v) return null;
	const sealed = v.kind === 'decision' && v.state !== 'closed';
	return {
		id: v.id,
		kind: v.kind,
		state: v.state,
		opensAt: v.opensAt,
		closesAt: v.closesAt,
		quorum: v.quorum,
		outcome: v.outcome,
		talliedAt: v.talliedAt,
		countedAt: v.countedAt,
		eligible: v.eligible,
		results: sealed
			? null
			: {
					yes: v.yes,
					no: v.no,
					abstain: v.abstain,
					yesDelegated: v.yesDelegated,
					noDelegated: v.noDelegated,
					abstainDelegated: v.abstainDelegated
				}
	};
}

export type PublicVoting = NonNullable<ReturnType<typeof publicVoting>>;

function pickVotings(vs: Voting[]) {
	return {
		support: publicVoting(vs.find((v) => v.kind === 'support')),
		decision: publicVoting(vs.find((v) => v.kind === 'decision'))
	};
}

export async function getInitiative(slug: string, { includeHidden = false } = {}) {
	const [row] = await db
		.select({
			initiative: initiatives,
			category: categories,
			author: { id: users.id, username: users.username, displayName: users.displayName, isAi: users.isAi }
		})
		.from(initiatives)
		.innerJoin(categories, eq(categories.id, initiatives.categoryId))
		.leftJoin(users, eq(users.id, initiatives.authorId))
		.where(and(eq(initiatives.slug, slug), includeHidden ? undefined : eq(initiatives.hidden, false)));
	if (!row) return null;
	const vs = await db.select().from(votings).where(eq(votings.initiativeId, row.initiative.id));
	return { ...row, raw: vs, ...pickVotings(vs) };
}

export async function countView(id: number) {
	await db
		.update(initiatives)
		.set({ views: sql`${initiatives.views} + 1` })
		.where(eq(initiatives.id, id));
}

export async function isFollowing(userId: number, initiativeId: number) {
	const [row] = await db
		.select({ userId: follows.userId })
		.from(follows)
		.where(and(eq(follows.userId, userId), eq(follows.initiativeId, initiativeId)));
	return !!row;
}

export async function toggleFollow(userId: number, initiativeId: number) {
	if (await isFollowing(userId, initiativeId)) {
		await db.delete(follows).where(and(eq(follows.userId, userId), eq(follows.initiativeId, initiativeId)));
		return false;
	}
	await db.insert(follows).values({ userId, initiativeId }).onConflictDoNothing();
	return true;
}

export async function followedIds(userId: number) {
	const rows = await db.select({ id: follows.initiativeId }).from(follows).where(eq(follows.userId, userId));
	return rows.map((r) => r.id);
}

interface PlatformStats {
	citizens: number;
	countries: number;
	open_ballots: number;
	proposals: number;
	adopted: number;
	delegations: number;
}

export async function platformStats() {
	const [row] = await db
		.execute(
			sql`select
		(select count(*)::int from ${users} where not disabled and not is_ai) as citizens,
		(select count(distinct country)::int from ${users} where country is not null and not disabled) as countries,
		(select count(*)::int from ${initiatives} where stage = 'ballot' and not hidden) as open_ballots,
		(select count(*)::int from ${initiatives} where stage = 'proposal' and not hidden) as proposals,
		(select count(*)::int from ${initiatives} where stage = 'adopted' and not hidden) as adopted,
		(select count(*)::int from delegations) as delegations`
		)
		.then((r) => rowsOf<PlatformStats>(r));
	return row;
}

/** postgres-js returns an array, PGlite returns `{ rows }`. */
export function rowsOf<T>(result: unknown): T[] {
	return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}
