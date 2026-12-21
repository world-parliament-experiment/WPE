import { describe, expect, it } from 'vitest';
import {
	decideOutcome,
	effectiveDelegations,
	resolveVoter,
	tally,
	type Choice,
	type DelegationEdge
} from '../src/lib/server/voting/engine.js';

const edge = (
	delegatorId: number,
	delegateId: number,
	scope: DelegationEdge['scope'] = 'platform',
	target: number | null = null
): DelegationEdge => ({
	delegatorId,
	delegateId,
	scope,
	categoryId: scope === 'category' ? target : null,
	initiativeId: scope === 'initiative' ? target : null
});

const users = (n: number) => new Set(Array.from({ length: n }, (_, i) => i + 1));

describe('effectiveDelegations', () => {
	it('prefers initiative over category over platform', () => {
		const map = effectiveDelegations(
			[edge(1, 2), edge(1, 3, 'category', 10), edge(1, 4, 'initiative', 100), edge(5, 2), edge(5, 3, 'category', 10)],
			100,
			10
		);
		expect(map.get(1)).toBe(4);
		expect(map.get(5)).toBe(3);
	});

	it('ignores delegations for other topics and self-delegations', () => {
		const map = effectiveDelegations([edge(1, 3, 'category', 11), edge(2, 2), edge(4, 5, 'initiative', 7)], 100, 10);
		expect(map.size).toBe(0);
	});
});

describe('resolveVoter', () => {
	it('follows transitive chains to the first direct voter', () => {
		const r = resolveVoter(
			1,
			new Set([4]),
			new Map([
				[1, 2],
				[2, 3],
				[3, 4],
				[4, 5]
			])
		);
		expect(r).toEqual({ kind: 'delegated', delegateId: 4, path: [1, 2, 3, 4] });
	});

	it('detects cycles', () => {
		const r = resolveVoter(
			1,
			new Set(),
			new Map([
				[1, 2],
				[2, 3],
				[3, 1]
			])
		);
		expect(r.kind).toBe('none');
		expect(r.kind === 'none' && r.reason).toBe('cycle');
	});

	it('reports chains that end without a vote', () => {
		const r = resolveVoter(1, new Set(), new Map([[1, 2]]));
		expect(r.kind === 'none' && r.reason).toBe('no_vote_in_chain');
	});
});

describe('tally', () => {
	it('gives every human exactly one vote and lets direct votes override delegations', () => {
		// 1 → 2 → 3 (3 votes yes). 2 votes no directly, so 1's vote lands with 2.
		const result = tally({
			eligible: users(5),
			direct: new Map<number, Choice>([
				[2, -1],
				[3, 1]
			]),
			delegations: new Map([
				[1, 2],
				[2, 3],
				[4, 3]
			])
		});
		expect(result.weights.get(2)).toBe(2);
		expect(result.weights.get(3)).toBe(2);
		expect(result.totals).toMatchObject({ eligible: 5, yes: 2, no: 2, abstain: 0, yesDelegated: 1, noDelegated: 1 });
		expect(result.unresolved).toEqual([{ userId: 5, reason: 'no_delegation' }]);
		const totalWeight = [...result.weights.values()].reduce((a, b) => a + b, 0);
		expect(totalWeight + result.unresolved.length).toBe(5);
	});

	it('ignores votes and delegations of ineligible users', () => {
		const result = tally({
			eligible: new Set([1, 2]),
			direct: new Map<number, Choice>([
				[2, 1],
				[99, 1]
			]),
			delegations: new Map([[98, 2]])
		});
		expect(result.totals.yes).toBe(1);
		expect(result.weights.has(99)).toBe(false);
	});

	it('handles long chains without recursion limits', () => {
		const n = 20_000;
		const delegations = new Map<number, number>();
		for (let i = 1; i < n; i++) delegations.set(i, i + 1);
		const result = tally({ eligible: users(n), direct: new Map<number, Choice>([[n, 1]]), delegations });
		expect(result.totals.yes).toBe(n);
		expect(result.delegated[0].path.at(-1)).toBe(n);
	});

	it('matches the reference resolver on random delegation graphs', () => {
		let seed = 42;
		const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
		for (let round = 0; round < 200; round++) {
			const n = 2 + Math.floor(rand() * 30);
			const eligible = users(n);
			const direct = new Map<number, Choice>();
			const delegations = new Map<number, number>();
			for (const u of eligible) {
				const r = rand();
				if (r < 0.25) direct.set(u, ([1, 0, -1] as Choice[])[Math.floor(rand() * 3)]);
				else if (r < 0.85) delegations.set(u, 1 + Math.floor(rand() * n));
				if (delegations.get(u) === u) delegations.delete(u);
			}
			const result = tally({ eligible, direct, delegations });
			for (const u of eligible) {
				const ref = resolveVoter(u, direct, delegations);
				const got = result.delegated.find((d) => d.delegatorId === u);
				const miss = result.unresolved.find((d) => d.userId === u);
				if (ref.kind === 'delegated') expect(got?.delegateId).toBe(ref.delegateId);
				else if (ref.kind === 'none') expect(miss?.reason).toBe(ref.reason);
			}
			const weight = [...result.weights.values()].reduce((a, b) => a + b, 0);
			expect(weight + result.unresolved.length).toBe(n);
		}
	});
});

describe('decideOutcome', () => {
	const t = (yes: number, no: number, abstain: number, eligible = 100) => ({
		eligible,
		yes,
		no,
		abstain,
		yesDelegated: 0,
		noDelegated: 0,
		abstainDelegated: 0
	});

	it('advances proposals once support exceeds the quorum', () => {
		expect(decideOutcome('support', t(2, 0, 0), 0.02, false)).toBe('pending');
		expect(decideOutcome('support', t(3, 0, 0), 0.02, false)).toBe('accepted');
		expect(decideOutcome('support', t(1, 0, 0), 0.02, true)).toBe('no_quorum');
	});

	it('decides ballots only at closing with an absolute majority', () => {
		expect(decideOutcome('decision', t(50, 0, 0), 0.02, false)).toBe('pending');
		expect(decideOutcome('decision', t(1, 0, 0), 0.02, true)).toBe('no_quorum');
		expect(decideOutcome('decision', t(6, 3, 2), 0.02, true)).toBe('accepted');
		expect(decideOutcome('decision', t(5, 3, 2), 0.02, true)).toBe('rejected');
	});
});
