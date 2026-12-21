import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ballotKey } from '../src/lib/server/crypto.js';
import { closeDatabase, db, runMigrations } from '../src/lib/server/db/index.js';
import { ballots, categories, publicVotes, users, votings } from '../src/lib/server/db/schema.js';
import { createInitiative, rowsOf } from '../src/lib/server/initiatives.js';
import {
	castBallot,
	incomingDelegations,
	ownDelegate,
	ownBallot,
	publicRecord,
	retractBallot,
	setDelegation,
	tallyVoting,
	VotingError
} from '../src/lib/server/voting/service.js';

let categoryId: number;
const ids: Record<string, number> = {};

async function decisionFor(initiativeId: number) {
	const [support] = await db.select().from(votings).where(eq(votings.initiativeId, initiativeId));
	await castBallot(ids.alice, support.id, 1);
	await tallyVoting(support.id);
	const [decision] = await db
		.select()
		.from(votings)
		.where(sql`${votings.initiativeId} = ${initiativeId} and ${votings.kind} = 'decision'`);
	return decision;
}

beforeAll(async () => {
	await runMigrations();
	[{ id: categoryId }] = await db.insert(categories).values({ name: 'Health', slug: 'health' }).returning();
	for (const name of ['alice', 'bob', 'carol', 'dave', 'erin', 'unverified', 'robot']) {
		const [u] = await db
			.insert(users)
			.values({
				username: name,
				displayName: name,
				email: `${name}@example.org`,
				passwordHash: 'x',
				emailVerifiedAt: name === 'unverified' ? null : new Date(),
				isAi: name === 'robot'
			})
			.returning();
		ids[name] = u.id;
	}
});

afterAll(() => closeDatabase());

describe('secret ballots and liquid delegation', () => {
	it('stores ballots without any link to the voter', async () => {
		const initiative = await createInitiative({
			authorId: ids.alice,
			categoryId,
			title: 'Secret',
			summary: '',
			body: '',
			skipModeration: true
		});
		const decision = await decisionFor(initiative.id);
		await castBallot(ids.bob, decision.id, -1);

		const cols = rowsOf<{ column_name: string }>(
			await db.execute(sql`select column_name from information_schema.columns where table_name = 'ballots'`)
		).map((c) => c.column_name);
		expect(cols.sort()).toEqual(['ballot_key', 'choice_enc', 'id', 'voting_id']);

		const [row] = await db.select().from(ballots).where(eq(ballots.votingId, decision.id));
		expect(row.choiceEnc).not.toContain('-1');
		expect(row.ballotKey).toBe(ballotKey(ids.bob, decision.id));
		expect(await ownBallot(ids.bob, decision.id)).toBe(-1);

		await castBallot(ids.bob, decision.id, 1);
		expect(await ownBallot(ids.bob, decision.id)).toBe(1);
		await retractBallot(ids.bob, decision.id);
		expect(await ownBallot(ids.bob, decision.id)).toBeNull();
	});

	it('rejects ineligible voters and support-phase "no" votes', async () => {
		const initiative = await createInitiative({
			authorId: ids.alice,
			categoryId,
			title: 'Eligibility',
			summary: '',
			body: '',
			skipModeration: true
		});
		const [support] = await db.select().from(votings).where(eq(votings.initiativeId, initiative.id));
		await expect(castBallot(ids.unverified, support.id, 1)).rejects.toBeInstanceOf(VotingError);
		await expect(castBallot(ids.robot, support.id, 1)).rejects.toBeInstanceOf(VotingError);
		await expect(castBallot(ids.bob, support.id, -1)).rejects.toThrow('invalid_choice');
	});

	it('publishes only ballots that carried delegated votes and anonymises the rest', async () => {
		const initiative = await createInitiative({
			authorId: ids.alice,
			categoryId,
			title: 'Tally',
			summary: '',
			body: '',
			skipModeration: true
		});
		const decision = await decisionFor(initiative.id);

		await setDelegation({ delegatorId: ids.dave, delegateUsername: 'carol', scope: 'platform' });
		await setDelegation({ delegatorId: ids.erin, delegateUsername: 'dave', scope: 'category', categoryId });
		await setDelegation({
			delegatorId: ids.bob,
			delegateUsername: 'carol',
			scope: 'initiative',
			initiativeId: initiative.id
		});

		// Erin sees only her direct delegate, not that dave passes her vote on to carol.
		expect(await ownDelegate(ids.erin, initiative.id, categoryId)).toMatchObject({
			delegate: { username: 'dave' },
			cycle: false
		});

		// Carol learns how many people trust her, never who they are.
		const incoming = await incomingDelegations(ids.carol);
		expect(incoming.people).toBe(2);
		expect(JSON.stringify(incoming)).not.toMatch(/dave|bob|Dave|Bob/);

		await castBallot(ids.carol, decision.id, 1); // carries dave + erin (via dave)
		await castBallot(ids.bob, decision.id, -1); // overrides own delegation – stays secret
		await castBallot(ids.alice, decision.id, 0); // secret

		const report = await tallyVoting(decision.id, new Date(decision.closesAt.getTime() + 1));
		expect(report).toMatchObject({ final: true, outcome: 'accepted' });

		const [closed] = await db.select().from(votings).where(eq(votings.id, decision.id));
		expect(closed).toMatchObject({ eligible: 5, yes: 3, no: 1, abstain: 1, yesDelegated: 2, state: 'closed' });

		const published = await db.select().from(publicVotes).where(eq(publicVotes.votingId, decision.id));
		expect(published).toEqual([{ votingId: decision.id, userId: ids.carol, choice: 1, weight: 3 }]);

		// The public record names the delegate, their choice and weight – never the people they represented.
		const record = await publicRecord(decision.id);
		expect(record).toEqual([
			{ userId: ids.carol, username: 'carol', displayName: expect.any(String), choice: 1, weight: 3 }
		]);
		const [{ traces }] = rowsOf<{ traces: string | null }>(
			await db.execute(sql`select to_regclass('delegated_votes')::text as traces`)
		);
		expect(traces).toBeNull();

		const remaining = await db.select().from(ballots).where(eq(ballots.votingId, decision.id));
		expect(remaining).toHaveLength(3);
		expect(remaining.every((b) => b.ballotKey === null)).toBe(true);
		expect(await ownBallot(ids.bob, decision.id)).toBeNull();
		await expect(castBallot(ids.alice, decision.id, 1)).rejects.toThrow('not_open');
	});

	it('prevents self-delegation and unknown delegates', async () => {
		await expect(
			setDelegation({ delegatorId: ids.alice, delegateUsername: 'alice', scope: 'platform' })
		).rejects.toThrow('self_delegation');
		await expect(
			setDelegation({ delegatorId: ids.alice, delegateUsername: 'nobody', scope: 'platform' })
		).rejects.toThrow('unknown_delegate');
	});
});
