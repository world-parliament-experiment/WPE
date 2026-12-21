/**
 * Pure liquid-democracy engine: no database access, fully unit-tested.
 *
 * Rules
 * - Every eligible human has exactly one vote per voting.
 * - A direct vote always wins over any delegation (delegations can be overridden at any time).
 * - Otherwise the most specific delegation applies: initiative > category > platform.
 * - Delegations are transitive; the vote is carried by the first direct voter in the chain.
 * - Chains that end without a direct voter, or that loop, are not counted.
 */

export type Choice = 1 | 0 | -1;
export const YES: Choice = 1;
export const ABSTAIN: Choice = 0;
export const NO: Choice = -1;

export const isChoice = (value: unknown): value is Choice => value === 1 || value === 0 || value === -1;

export type DelegationScope = 'platform' | 'category' | 'initiative';

export interface DelegationEdge {
	delegatorId: number;
	delegateId: number;
	scope: DelegationScope;
	categoryId: number | null;
	initiativeId: number | null;
}

/** Reduce all delegations to the single one that applies to the given initiative per delegator. */
export function effectiveDelegations(
	edges: Iterable<DelegationEdge>,
	initiativeId: number,
	categoryId: number
): Map<number, number> {
	const rank: Record<DelegationScope, number> = { initiative: 3, category: 2, platform: 1 };
	const best = new Map<number, { delegateId: number; rank: number }>();
	for (const e of edges) {
		if (e.delegatorId === e.delegateId) continue;
		if (e.scope === 'initiative' && e.initiativeId !== initiativeId) continue;
		if (e.scope === 'category' && e.categoryId !== categoryId) continue;
		const current = best.get(e.delegatorId);
		if (!current || rank[e.scope] > current.rank) {
			best.set(e.delegatorId, { delegateId: e.delegateId, rank: rank[e.scope] });
		}
	}
	return new Map([...best].map(([k, v]) => [k, v.delegateId]));
}

export type Resolution =
	| { kind: 'direct' }
	| { kind: 'delegated'; delegateId: number; path: number[] }
	| { kind: 'none'; reason: 'no_delegation' | 'no_vote_in_chain' | 'cycle'; path: number[] };

/** Follow a delegation chain starting at `userId`. */
export function resolveVoter(
	userId: number,
	directVoters: ReadonlySet<number> | ReadonlyMap<number, unknown>,
	delegations: ReadonlyMap<number, number>
): Resolution {
	if (directVoters.has(userId)) return { kind: 'direct' };
	const path = [userId];
	const seen = new Set(path);
	let current = userId;
	for (;;) {
		const next = delegations.get(current);
		if (next === undefined) {
			return { kind: 'none', reason: path.length === 1 ? 'no_delegation' : 'no_vote_in_chain', path };
		}
		path.push(next);
		if (seen.has(next)) return { kind: 'none', reason: 'cycle', path };
		if (directVoters.has(next)) return { kind: 'delegated', delegateId: next, path };
		seen.add(next);
		current = next;
	}
}

type Resolved = number | 'no_delegation' | 'no_vote_in_chain' | 'cycle';

/** Resolve every user in O(users + delegations) by memoising chain results. */
function resolveAll(
	users: Iterable<number>,
	voters: ReadonlyMap<number, Choice>,
	delegations: ReadonlyMap<number, number>
): Map<number, Resolved> {
	const memo = new Map<number, Resolved>();
	for (const start of users) {
		if (memo.has(start) || voters.has(start)) continue;
		const stack: number[] = [];
		const onStack = new Set<number>();
		let current = start;
		let result: Resolved;
		for (;;) {
			if (voters.has(current)) {
				result = current;
				break;
			}
			const known = memo.get(current);
			if (known !== undefined) {
				result = known === 'no_delegation' ? 'no_vote_in_chain' : known;
				break;
			}
			if (onStack.has(current)) {
				result = 'cycle';
				break;
			}
			const next = delegations.get(current);
			if (next === undefined) {
				result = current === start ? 'no_delegation' : 'no_vote_in_chain';
				break;
			}
			stack.push(current);
			onStack.add(current);
			current = next;
		}
		for (const node of stack) memo.set(node, result);
		if (!memo.has(start)) memo.set(start, result);
	}
	return memo;
}

const MAX_TRACE = 64;

/** Delegation path from delegator to delegate; very long chains are abbreviated in the middle. */
function tracePath(from: number, to: number, delegations: ReadonlyMap<number, number>): number[] {
	const path = [from];
	let current = from;
	while (current !== to && path.length < MAX_TRACE) {
		current = delegations.get(current)!;
		path.push(current);
	}
	if (current !== to) path.push(to);
	return path;
}

export interface TallyInput {
	eligible: ReadonlySet<number>;
	/** Direct votes by user id. Votes from ineligible users are ignored. */
	direct: ReadonlyMap<number, Choice>;
	/** Effective delegation per delegator (see `effectiveDelegations`). */
	delegations: ReadonlyMap<number, number>;
}

export interface Totals {
	eligible: number;
	yes: number;
	no: number;
	abstain: number;
	yesDelegated: number;
	noDelegated: number;
	abstainDelegated: number;
}

export interface TallyResult {
	totals: Totals;
	/** Weight (own vote + carried votes) for every direct voter. */
	weights: Map<number, number>;
	delegated: { delegatorId: number; delegateId: number; path: number[] }[];
	unresolved: { userId: number; reason: 'no_delegation' | 'no_vote_in_chain' | 'cycle' }[];
}

export function tally({ eligible, direct, delegations }: TallyInput): TallyResult {
	const voters = new Map<number, Choice>();
	for (const [userId, choice] of direct) if (eligible.has(userId)) voters.set(userId, choice);

	const weights = new Map<number, number>();
	for (const userId of voters.keys()) weights.set(userId, 1);

	const delegated: TallyResult['delegated'] = [];
	const unresolved: TallyResult['unresolved'] = [];
	const resolved = resolveAll(eligible, voters, delegations);

	for (const userId of eligible) {
		if (voters.has(userId)) continue;
		const r = resolved.get(userId)!;
		if (typeof r === 'number') {
			weights.set(r, (weights.get(r) ?? 1) + 1);
			delegated.push({ delegatorId: userId, delegateId: r, path: tracePath(userId, r, delegations) });
		} else {
			unresolved.push({ userId, reason: r });
		}
	}

	const totals: Totals = {
		eligible: eligible.size,
		yes: 0,
		no: 0,
		abstain: 0,
		yesDelegated: 0,
		noDelegated: 0,
		abstainDelegated: 0
	};
	for (const [userId, choice] of voters) {
		const w = weights.get(userId) ?? 1;
		const key = choice === YES ? 'yes' : choice === NO ? 'no' : 'abstain';
		totals[key] += w;
		totals[`${key}Delegated`] += w - 1;
	}

	return { totals, weights, delegated, unresolved };
}

export type Outcome = 'pending' | 'accepted' | 'rejected' | 'no_quorum';

export const turnout = (t: Totals) => (t.eligible === 0 ? 0 : (t.yes + t.no + t.abstain) / t.eligible);

/**
 * Support phase: a proposal advances as soon as its support share exceeds the quorum,
 * and expires when the phase ends without enough support.
 *
 * Decision phase: decided at closing time. Turnout must exceed the quorum and
 * "yes" needs an absolute majority of all votes cast (abstentions count as not-yes).
 */
export function decideOutcome(kind: 'support' | 'decision', totals: Totals, quorum: number, closed: boolean): Outcome {
	if (kind === 'support') {
		if (totals.eligible > 0 && totals.yes / totals.eligible > quorum) return 'accepted';
		return closed ? 'no_quorum' : 'pending';
	}
	if (!closed) return 'pending';
	if (turnout(totals) <= quorum) return 'no_quorum';
	return totals.yes > totals.no + totals.abstain ? 'accepted' : 'rejected';
}
