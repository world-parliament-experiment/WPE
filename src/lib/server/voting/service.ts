import { and, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import { eligibleUserWhere } from '../auth.js';
import { config } from '../config.js';
import { ballotKey, decrypt, encrypt } from '../crypto.js';
import { db, type Database } from '../db/index.js';
import {
	auditLog,
	ballots,
	categories,
	delegations,
	initiatives,
	publicVotes,
	users,
	votings,
	type Voting
} from '../db/schema.js';
import { queueSocialPosts } from '../integrations/social.js';
import {
	decideOutcome,
	effectiveDelegations,
	isChoice,
	tally,
	type Choice,
	type DelegationEdge,
	type Outcome
} from './engine.js';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Conn = Database | Tx;

const DAY = 86_400_000;

export class VotingError extends Error {
	constructor(
		public code: 'not_found' | 'not_open' | 'not_eligible' | 'invalid_choice' | 'self_delegation' | 'unknown_delegate'
	) {
		super(code);
	}
}

const eligibleWhere = eligibleUserWhere;

export async function eligibleUserIds(conn: Conn = db): Promise<Set<number>> {
	const rows = await conn.select({ id: users.id }).from(users).where(eligibleWhere());
	return new Set(rows.map((r) => r.id));
}

export async function isEligible(userId: number, conn: Conn = db): Promise<boolean> {
	const [row] = await conn
		.select({ id: users.id })
		.from(users)
		.where(and(eq(users.id, userId), eligibleWhere()));
	return !!row;
}

export const isOpen = (v: Pick<Voting, 'state' | 'opensAt' | 'closesAt'>, now = new Date()) =>
	v.state === 'open' && v.opensAt <= now && v.closesAt > now;

export async function createProposalVoting(initiativeId: number, conn: Conn = db, now = new Date()) {
	const [voting] = await conn
		.insert(votings)
		.values({
			initiativeId,
			kind: 'support',
			state: 'open',
			opensAt: now,
			closesAt: new Date(now.getTime() + config.voting.supportDays * DAY),
			quorum: config.voting.quorum
		})
		.returning();
	return voting;
}

async function loadOpenVoting(votingId: number, conn: Conn, now: Date) {
	const [voting] = await conn.select().from(votings).where(eq(votings.id, votingId));
	if (!voting) throw new VotingError('not_found');
	if (!isOpen(voting, now)) throw new VotingError('not_open');
	return voting;
}

/** Cast or change a secret ballot. */
export async function castBallot(userId: number, votingId: number, choice: Choice, now = new Date()) {
	if (!isChoice(choice)) throw new VotingError('invalid_choice');
	const voting = await loadOpenVoting(votingId, db, now);
	if (voting.kind === 'support' && choice !== 1) throw new VotingError('invalid_choice');
	if (!(await isEligible(userId))) throw new VotingError('not_eligible');

	const choiceEnc = encrypt(String(choice));
	await db
		.insert(ballots)
		.values({ votingId, ballotKey: ballotKey(userId, votingId), choiceEnc })
		.onConflictDoUpdate({ target: [ballots.votingId, ballots.ballotKey], set: { choiceEnc } });
}

/** Withdraw a ballot – any delegation applies again. */
export async function retractBallot(userId: number, votingId: number, now = new Date()) {
	await loadOpenVoting(votingId, db, now);
	await db
		.delete(ballots)
		.where(and(eq(ballots.votingId, votingId), eq(ballots.ballotKey, ballotKey(userId, votingId))));
}

/** The caller's own ballot while the voting is open (null if none / already anonymised). */
export async function ownBallot(userId: number, votingId: number): Promise<Choice | null> {
	const [row] = await db
		.select({ choiceEnc: ballots.choiceEnc })
		.from(ballots)
		.where(and(eq(ballots.votingId, votingId), eq(ballots.ballotKey, ballotKey(userId, votingId))));
	if (!row) return null;
	const value = Number(decrypt(row.choiceEnc));
	return isChoice(value) ? value : null;
}

async function delegationEdgesFor(conn: Conn, initiativeId: number, categoryId: number) {
	return conn
		.select({
			delegatorId: delegations.delegatorId,
			delegateId: delegations.delegateId,
			scope: delegations.scope,
			categoryId: delegations.categoryId,
			initiativeId: delegations.initiativeId
		})
		.from(delegations)
		.where(
			or(
				eq(delegations.scope, 'platform'),
				and(eq(delegations.scope, 'category'), eq(delegations.categoryId, categoryId)),
				and(eq(delegations.scope, 'initiative'), eq(delegations.initiativeId, initiativeId))
			)
		) as Promise<DelegationEdge[]>;
}

export interface ChainLink {
	id: number;
	username: string;
	displayName: string;
	scope: DelegationEdge['scope'];
}

/**
 * Who would receive `userId`'s vote on an initiative if they don't vote. Only the direct delegate is
 * returned: whether and to whom that person delegates onwards is their own private decision. The
 * chain is still followed to detect loops, in which case the vote would not count.
 */
export async function ownDelegate(
	userId: number,
	initiativeId: number,
	categoryId: number
): Promise<{ delegate: ChainLink | null; cycle: boolean }> {
	const { links, cycle } = await delegationChain(userId, initiativeId, categoryId);
	return { delegate: links[0] ?? null, cycle };
}

async function delegationChain(
	userId: number,
	initiativeId: number,
	categoryId: number,
	maxDepth = 25
): Promise<{ links: ChainLink[]; cycle: boolean }> {
	const links: ChainLink[] = [];
	const seen = new Set([userId]);
	let current = userId;
	for (let depth = 0; depth < maxDepth; depth++) {
		const rows = await db
			.select({
				scope: delegations.scope,
				id: users.id,
				username: users.username,
				displayName: users.displayName
			})
			.from(delegations)
			.innerJoin(users, eq(users.id, delegations.delegateId))
			.where(
				and(
					eq(delegations.delegatorId, current),
					or(
						eq(delegations.scope, 'platform'),
						and(eq(delegations.scope, 'category'), eq(delegations.categoryId, categoryId)),
						and(eq(delegations.scope, 'initiative'), eq(delegations.initiativeId, initiativeId))
					)
				)
			);
		const rank = { initiative: 3, category: 2, platform: 1 } as const;
		const next = rows.sort((a, b) => rank[b.scope] - rank[a.scope])[0];
		if (!next) return { links, cycle: false };
		links.push(next);
		if (seen.has(next.id)) return { links, cycle: true };
		seen.add(next.id);
		current = next.id;
	}
	return { links, cycle: false };
}

export interface TallyReport {
	votingId: number;
	outcome: Outcome;
	final: boolean;
}

/**
 * Count a voting. Interim counts are only stored for support phases.
 * When the outcome is final, ballots that carried delegated votes are published,
 * all ballot keys are wiped (irreversibly anonymising the remaining ballots)
 * and the initiative advances through its lifecycle.
 */
export async function tallyVoting(votingId: number, now = new Date()): Promise<TallyReport> {
	return db.transaction(async (tx) => {
		const [voting] = await tx.select().from(votings).where(eq(votings.id, votingId)).for('update');
		if (!voting) throw new VotingError('not_found');
		if (voting.state === 'closed') return { votingId, outcome: voting.outcome, final: true };

		const [initiative] = await tx
			.select({ id: initiatives.id, categoryId: initiatives.categoryId })
			.from(initiatives)
			.where(eq(initiatives.id, voting.initiativeId));

		const eligible = await eligibleUserIds(tx);
		const rows = await tx
			.select({ key: ballots.ballotKey, choiceEnc: ballots.choiceEnc })
			.from(ballots)
			.where(and(eq(ballots.votingId, votingId), isNotNull(ballots.ballotKey)));
		const byKey = new Map(rows.map((r) => [r.key!, r.choiceEnc]));

		const direct = new Map<number, Choice>();
		if (byKey.size > 0) {
			for (const userId of eligible) {
				const enc = byKey.get(ballotKey(userId, votingId));
				if (enc === undefined) continue;
				const value = Number(decrypt(enc));
				if (isChoice(value)) direct.set(userId, value);
			}
		}

		const edges = await delegationEdgesFor(tx, initiative.id, initiative.categoryId);
		const result = tally({
			eligible,
			direct,
			delegations: effectiveDelegations(edges, initiative.id, initiative.categoryId)
		});
		const closed = voting.closesAt <= now;
		const outcome = decideOutcome(voting.kind, result.totals, voting.quorum, closed);

		if (outcome === 'pending') {
			if (voting.kind === 'support') {
				await tx
					.update(votings)
					.set({ ...result.totals, countedAt: now })
					.where(eq(votings.id, votingId));
			}
			return { votingId, outcome, final: false };
		}

		await tx
			.update(votings)
			.set({ ...result.totals, outcome, state: 'closed', countedAt: now, talliedAt: now })
			.where(eq(votings.id, votingId));

		const carriers = [...result.weights].filter(([, w]) => w > 1);
		if (carriers.length) {
			await tx
				.insert(publicVotes)
				.values(carriers.map(([userId, weight]) => ({ votingId, userId, weight, choice: direct.get(userId)! })));
		}
		// Who delegated to whom is never stored with the result: delegations stay anonymous.
		await tx.update(ballots).set({ ballotKey: null }).where(eq(ballots.votingId, votingId));

		await advanceInitiative(tx, voting, outcome, now);
		await tx.insert(auditLog).values({
			action: 'voting.tallied',
			entity: 'voting',
			entityId: votingId,
			details: { kind: voting.kind, outcome, ...result.totals }
		});
		return { votingId, outcome, final: true };
	});
}

async function advanceInitiative(tx: Tx, voting: Voting, outcome: Outcome, now: Date) {
	const id = voting.initiativeId;
	if (voting.kind === 'support' && outcome === 'accepted') {
		await tx.update(initiatives).set({ stage: 'ballot', updatedAt: now }).where(eq(initiatives.id, id));
		await tx.insert(votings).values({
			initiativeId: id,
			kind: 'decision',
			state: 'open',
			opensAt: now,
			closesAt: new Date(now.getTime() + config.voting.ballotDays * DAY),
			quorum: voting.quorum
		});
		await queueSocialPosts(tx, id, 'ballot');
		return;
	}
	const stage = voting.kind === 'decision' && outcome === 'accepted' ? 'adopted' : 'rejected';
	await tx.update(initiatives).set({ stage, decidedAt: now, updatedAt: now }).where(eq(initiatives.id, id));
}

/** Open scheduled votings and count/close open ones. Safe to run concurrently. */
export async function runLifecycle(now = new Date()) {
	const report = { opened: 0, counted: 0, closed: 0 };
	const recountBefore = new Date(now.getTime() - config.voting.recountMinutes * 60_000);

	const opened = await db
		.update(votings)
		.set({ state: 'open' })
		.where(and(eq(votings.state, 'scheduled'), lte(votings.opensAt, now)))
		.returning({ id: votings.id, initiativeId: votings.initiativeId, kind: votings.kind });
	report.opened = opened.length;
	for (const v of opened) await queueSocialPosts(db, v.initiativeId, v.kind === 'support' ? 'proposal' : 'ballot');

	const due = await db
		.select({ id: votings.id })
		.from(votings)
		.where(
			and(
				eq(votings.state, 'open'),
				or(
					lte(votings.closesAt, now),
					and(eq(votings.kind, 'support'), or(isNull(votings.countedAt), lte(votings.countedAt, recountBefore)))
				)
			)
		);
	for (const { id } of due) {
		const r = await tallyVoting(id, now);
		if (r.final) report.closed++;
		else report.counted++;
	}
	return report;
}

/**
 * Public record for a closed voting: every delegate who carried votes, their choice and how many votes
 * they cast in total (their own plus those entrusted to them). Never the people they represented.
 */
export async function publicRecord(votingId: number) {
	const carriers = await db
		.select({
			userId: publicVotes.userId,
			choice: publicVotes.choice,
			weight: publicVotes.weight,
			username: users.username,
			displayName: users.displayName
		})
		.from(publicVotes)
		.innerJoin(users, eq(users.id, publicVotes.userId))
		.where(eq(publicVotes.votingId, votingId))
		.orderBy(sql`${publicVotes.weight} desc`, users.displayName);

	return carriers.map((c) => ({ ...c, choice: c.choice as Choice }));
}

/** Set (or replace) a delegation. Pass scope target ids as needed. */
export async function setDelegation(input: {
	delegatorId: number;
	delegateUsername: string;
	scope: DelegationEdge['scope'];
	categoryId?: number | null;
	initiativeId?: number | null;
}) {
	const [delegate] = await db
		.select({ id: users.id })
		.from(users)
		.where(and(sql`lower(${users.username}) = lower(${input.delegateUsername})`, eligibleWhere()));
	if (!delegate) throw new VotingError('unknown_delegate');
	if (delegate.id === input.delegatorId) throw new VotingError('self_delegation');
	if (!(await isEligible(input.delegatorId))) throw new VotingError('not_eligible');

	const categoryId = input.scope === 'category' ? (input.categoryId ?? null) : null;
	const initiativeId = input.scope === 'initiative' ? (input.initiativeId ?? null) : null;
	if (input.scope === 'category' && !categoryId) throw new VotingError('not_found');
	if (input.scope === 'initiative' && !initiativeId) throw new VotingError('not_found');

	await db.transaction(async (tx) => {
		await tx.delete(delegations).where(scopeFilter(input.delegatorId, input.scope, categoryId, initiativeId));
		await tx.insert(delegations).values({
			delegatorId: input.delegatorId,
			delegateId: delegate.id,
			scope: input.scope,
			categoryId,
			initiativeId
		});
	});
	return delegate.id;
}

export async function removeDelegation(
	delegatorId: number,
	scope: DelegationEdge['scope'],
	categoryId: number | null,
	initiativeId: number | null
) {
	await db.delete(delegations).where(scopeFilter(delegatorId, scope, categoryId, initiativeId));
}

function scopeFilter(
	delegatorId: number,
	scope: DelegationEdge['scope'],
	categoryId: number | null,
	initiativeId: number | null
) {
	return and(
		eq(delegations.delegatorId, delegatorId),
		eq(delegations.scope, scope),
		categoryId === null ? isNull(delegations.categoryId) : eq(delegations.categoryId, categoryId),
		initiativeId === null ? isNull(delegations.initiativeId) : eq(delegations.initiativeId, initiativeId)
	);
}

export async function delegationsOf(userId: number) {
	return db
		.select({
			id: delegations.id,
			scope: delegations.scope,
			categoryId: delegations.categoryId,
			initiativeId: delegations.initiativeId,
			createdAt: delegations.createdAt,
			delegate: { id: users.id, username: users.username, displayName: users.displayName },
			categoryName: categories.name,
			categorySlug: categories.slug,
			initiativeTitle: initiatives.title,
			initiativeSlug: initiatives.slug
		})
		.from(delegations)
		.innerJoin(users, eq(users.id, delegations.delegateId))
		.leftJoin(categories, eq(categories.id, delegations.categoryId))
		.leftJoin(initiatives, eq(initiatives.id, delegations.initiativeId))
		.where(eq(delegations.delegatorId, userId))
		.orderBy(delegations.scope, delegations.createdAt);
}

/**
 * How many people delegate directly to `userId`, per scope and target. Delegates never learn who
 * these people are: delegations are anonymous, like the vote in a representative democracy.
 */
export async function incomingDelegations(userId: number) {
	const rows = await db
		.select({
			scope: delegations.scope,
			categoryName: categories.name,
			initiativeTitle: initiatives.title,
			count: sql<number>`count(*)::int`
		})
		.from(delegations)
		.innerJoin(users, eq(users.id, delegations.delegatorId))
		.leftJoin(categories, eq(categories.id, delegations.categoryId))
		.leftJoin(initiatives, eq(initiatives.id, delegations.initiativeId))
		.where(and(eq(delegations.delegateId, userId), eligibleWhere()))
		.groupBy(delegations.scope, categories.name, initiatives.title)
		.orderBy(delegations.scope, categories.name, initiatives.title);
	const [people] = await db
		.select({ count: sql<number>`count(distinct ${delegations.delegatorId})::int` })
		.from(delegations)
		.innerJoin(users, eq(users.id, delegations.delegatorId))
		.where(and(eq(delegations.delegateId, userId), eligibleWhere()));
	return {
		people: Number(people?.count ?? 0),
		byTarget: rows.map((r) => ({ ...r, count: Number(r.count) }))
	};
}

/**
 * How many eligible people would reach `userId` through their delegation chains on this initiative.
 * Deliberately ignores who has voted, so it never leaks anything about secret ballots.
 */
export async function potentialWeight(userId: number, initiativeId: number, categoryId: number) {
	const [edges, eligible] = await Promise.all([delegationEdgesFor(db, initiativeId, categoryId), eligibleUserIds()]);
	const reverse = new Map<number, number[]>();
	for (const [from, to] of effectiveDelegations(edges, initiativeId, categoryId)) {
		const list = reverse.get(to);
		if (list) list.push(from);
		else reverse.set(to, [from]);
	}
	const seen = new Set([userId]);
	const queue = [userId];
	let count = 0;
	while (queue.length) {
		for (const from of reverse.get(queue.pop()!) ?? []) {
			if (seen.has(from)) continue;
			seen.add(from);
			if (eligible.has(from)) count++;
			queue.push(from);
		}
	}
	return count;
}

export async function votingsFor(initiativeIds: number[]) {
	if (!initiativeIds.length) return [];
	return db.select().from(votings).where(inArray(votings.initiativeId, initiativeIds));
}
