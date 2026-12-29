import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticate } from '../src/lib/server/auth.js';
import { decrypt } from '../src/lib/server/crypto.js';
import { createDatabase, db, runMigrations, useDatabase } from '../src/lib/server/db/index.js';
import {
	categories,
	categorySubscriptions,
	comments,
	delegations,
	follows,
	initiatives,
	publicVotes,
	users,
	votings
} from '../src/lib/server/db/schema.js';
import { rowsOf } from '../src/lib/server/initiatives.js';
import {
	decryptLegacyUserField,
	decryptLegacyVote,
	importLegacy,
	legacyRole,
	phpArray,
	zonedDate,
	type LegacyImportReport
} from '../src/lib/server/legacy/import.js';
import { ownBallot } from '../src/lib/server/voting/service.js';
import { phoneHash } from '../src/lib/server/phone.js';

const SECRET = 'legacy-test-secret';

// PHP-compatible encryption, mirroring the legacy UserEncryptionService / VoteEncryptionService.
const hex = createHash('sha256').update(SECRET).digest('hex');
const key = Buffer.from(hex.slice(0, 32), 'latin1');
function phpEncryptUser(value: string) {
	const iv = Buffer.from(
		createHash('sha256').update(`${hex}deterministic_user_iv`).digest('hex').slice(0, 16),
		'latin1'
	);
	const c = createCipheriv('aes-256-cbc', key, iv);
	const b64 = Buffer.concat([c.update(value, 'utf8'), c.final()]).toString('base64');
	return Buffer.from(`enc::${b64}`, 'latin1').toString('base64');
}
function phpEncryptVote(value: number) {
	const iv = randomBytes(16);
	const c = createCipheriv('aes-256-cbc', key, iv);
	const b64 = Buffer.concat([c.update(String(value), 'utf8'), c.final()]).toString('base64');
	return Buffer.concat([Buffer.from(`${b64}::`, 'latin1'), iv]).toString('base64');
}

const legacy = new PGlite();
const source = async (query: string) => (await legacy.query<Record<string, unknown>>(query)).rows;
let report: LegacyImportReport;

beforeAll(async () => {
	const hash = (await bcrypt.hash('test', 4)).replace(/^\$2b\$/, '$2y$');
	await legacy.exec(`
		create table fos_user (id int primary key, username varchar, username_canonical varchar, firstname varchar, lastname varchar,
			email varchar, email_canonical varchar, enabled boolean, password varchar, roles text, registered_at timestamp,
			last_login timestamp, verified_at timestamp, country varchar, city varchar, description text, is_ai boolean default false,
			ai_persona varchar, gender varchar, birthday date, mobile_number varchar);
		create table category (id int primary key, name varchar, description text, type smallint, country varchar, slug varchar);
		create table initiative (id int primary key, category_id int, title varchar, description text, type smallint, state smallint,
			views int, created_by int, created_at timestamp, updated_at timestamp, published_at timestamp, decided_at timestamp, slug varchar);
		create table voting (id int primary key, initiative_id int, type smallint, state smallint, startdate timestamp, enddate timestamp,
			quorum float, eligible_voters int, votes_total int, votes_acception int, votes_acception_delegated int, votes_rejection int,
			votes_rejection_delegated int, votes_abstention int, votes_abstention_delegated int, accepted boolean, rejected boolean);
		create table vote (id serial primary key, voting_id int, user_id int, value varchar, voted_at timestamp);
		create table voter (voting_id int, user_id int, type varchar(255), weight int, delegate_user_ids text, reason varchar);
		create table delegation (id int primary key, user_id int, truster_id int, category_id int, initiative_id int, scope smallint, valid_until timestamp);
		create table comment (id int primary key, parent_id int, initiative_id int, message text, state smallint, reported int,
			created_by int, created_at timestamp, updated_at timestamp);
		create table favourite (id int primary key, user_id int, type smallint, friend_id int, initiative_id int);
		create table user_category_subscription (user_id int, category_id int, primary key (user_id, category_id));
	`);
	const q = (text: string, params: unknown[]) => legacy.query(text, params);
	const user = (id: number, username: string, email: string, roles: string, enabled = true, ai = false) =>
		q(
			`insert into fos_user (id, username, firstname, lastname, email, enabled, password, roles, registered_at, country, is_ai, gender)
			 values ($1, $2, 'Real', 'Name', $3, $4, $5, $6, '2023-03-01 10:00:00', 'de', $7, 'FEMALE')`,
			[id, username, phpEncryptUser(email), enabled, hash, roles, ai]
		);
	await user(1, 'borchert', 'admin@example.org', 'a:1:{i:0;s:15:"ROLE_SUPERADMIN";}');
	await user(2, 'alice', 'Alice@Example.org', 'a:0:{}');
	await user(3, 'bob', 'bob@example.org', 'a:1:{i:0;s:14:"ROLE_MODERATOR";}');
	await user(4, 'carol', 'carol@example.org', 'a:0:{}', false);
	await user(5, 'robot', 'robot@example.org', 'a:0:{}', true, true);
	const mobile = (id: number, number: string) =>
		q(`update fos_user set mobile_number = $1 where id = $2`, [phpEncryptUser(number), id]);
	await mobile(1, '+49 170 1234567');
	await mobile(2, '0151 23456789');
	await mobile(3, '0049 170 1234567');
	await mobile(4, '0160 1234567');

	await legacy.exec(`
		insert into category values (1, 'Human rights', '<p>Rights</p>', 0, null, 'human-rights'), (2, 'Germany', null, 2, 'DE', 'germany');
		insert into initiative values
			(10, 1, 'Open proposal', '<p>Body <b>ten</b></p>', 0, 1, 5, 2, '2025-01-01 00:00:00', null, null, null, 'open-proposal'),
			(11, 1, 'Running ballot', 'Body eleven', 1, 1, 0, 2, '2025-01-01 00:00:00', null, null, null, 'running-ballot'),
			(12, 2, 'Adopted law', 'See https://example.org/law for details', 3, 2, 42, 3, '2024-01-01 00:00:00', null, null, '2024-06-01 00:00:00', 'adopted-law'),
			(13, 1, 'An article', 'News', 4, 1, 0, 1, '2025-01-01 00:00:00', null, null, null, 'an-article'),
			(14, 1, 'Deleted', 'x', 0, 4, 0, 1, '2025-01-01 00:00:00', null, null, null, 'deleted'),
			(15, 1, 'Proposal without voting', 'Body', 0, 1, 0, 2, '2025-01-01 00:00:00', null, null, null, 'no-voting');
		insert into voting values
			(100, 10, 0, 1, '2025-01-01 00:00:00', '2099-01-01 00:00:00', 0.02, 5, 0, 0, 0, 0, 0, 0, 0, null, null),
			(101, 11, 0, 2, '2025-01-01 00:00:00', '2025-02-01 00:00:00', 0.02, 5, 2, 2, 0, 0, 0, 0, 0, true, false),
			(102, 11, 1, 1, '2025-02-01 00:00:00', '2099-01-01 00:00:00', 0.02, 5, 0, 0, 0, 0, 0, 0, 0, null, null),
			(103, 12, 0, 2, '2024-01-01 00:00:00', '2024-02-01 00:00:00', 0.02, 5, 3, 3, 0, 0, 0, 0, 0, true, false),
			(104, 12, 1, 3, '2024-05-20 00:00:00', '2024-05-27 00:00:00', 0.02, 5, 3, 2, 1, 1, 0, 0, 0, true, false);
		insert into delegation values
			(1, 3, 2, null, null, 0, '2099-01-01 00:00:00'),
			(2, 4, 2, 2, null, 1, '2099-01-01 00:00:00'),
			(3, 4, 3, null, null, 0, '2020-01-01 00:00:00'),
			(4, 2, 5, null, null, 0, '2099-01-01 00:00:00'),
			(5, 2, 3, null, 15, 2, '2099-01-01 00:00:00');
		insert into comment values
			(1, null, 12, '<p>Hello <b>world</b> &amp; friends</p>', 0, 2, 3, '2024-05-21 00:00:00', '2024-05-21 00:00:00'),
			(2, 99, 12, 'Reply to a deleted comment', 0, 0, 2, '2024-05-22 00:00:00', '2024-05-22 00:00:00'),
			(3, null, 13, 'On an article', 0, 0, 2, '2024-05-22 00:00:00', '2024-05-22 00:00:00');
		insert into favourite values (1, 2, 1, null, 12), (2, 2, 0, 3, null);
		insert into user_category_subscription values (3, 1), (3, 99);
		insert into voter values (104, 2, 1, 2, null, null), (104, 3, 2, 1, 'a:1:{i:0;i:2;}', null), (104, 4, 1, 1, null, null);
	`);
	const vote = (votingId: number, userId: number, value: number) =>
		q(`insert into vote (voting_id, user_id, value, voted_at) values ($1, $2, $3, now())`, [
			votingId,
			userId,
			phpEncryptVote(value)
		]);
	await vote(100, 2, 1);
	await vote(100, 3, 1);
	await vote(102, 2, -1);
	await vote(104, 2, 1);
	await vote(104, 4, -1);

	await runMigrations();
	report = await importLegacy({ source, secret: SECRET, log: () => {}, now: new Date('2026-01-01T00:00:00Z') });
});

afterAll(() => legacy.close());

describe('legacy helpers', () => {
	it('decrypts PHP-encrypted fields and votes', () => {
		expect(decryptLegacyUserField(phpEncryptUser('a@b.c'), SECRET)).toBe('a@b.c');
		expect(decryptLegacyUserField('plain@example.org', SECRET)).toBe('plain@example.org');
		expect(decryptLegacyUserField(phpEncryptUser('a@b.c'), 'wrong')).toBeNull();
		expect(decryptLegacyVote(phpEncryptVote(-1), SECRET)).toBe(-1);
		expect(decryptLegacyVote('1', SECRET)).toBe(1);
	});

	it('parses PHP-serialised arrays and roles', () => {
		expect(phpArray('a:2:{i:0;i:5;i:1;i:7;}')).toEqual([5, 7]);
		expect(phpArray('[3,4]')).toEqual([3, 4]);
		expect(legacyRole('a:2:{i:0;s:9:"ROLE_USER";i:1;s:10:"ROLE_ADMIN";}')).toBe('admin');
		expect(legacyRole(null)).toBe('user');
	});

	it('converts legacy wall-clock times', () => {
		expect(zonedDate('2024-07-01 12:00:00', 'Europe/Berlin').toISOString()).toBe('2024-07-01T10:00:00.000Z');
		expect(zonedDate('2024-01-01 12:00:00', 'Europe/Berlin').toISOString()).toBe('2024-01-01T11:00:00.000Z');
	});
});

describe('importLegacy', () => {
	it('reports what was imported and skipped', () => {
		expect(report).toMatchObject({ users: 5, categories: 2, initiatives: 4, delegations: 3, comments: 2, follows: 1 });
		expect(report.skipped['initiatives (articles)']).toBe(1);
		expect(report.skipped['initiatives (deleted)']).toBe(1);
		expect(report.skipped['delegations (expired)']).toBe(1);
	});

	it('keeps ids, decrypts e-mails, maps roles and drops sensitive extras', async () => {
		const rows = await db.select().from(users).orderBy(users.id);
		expect(rows.map((u) => [u.id, u.username, u.role])).toEqual([
			[1, 'borchert', 'superadmin'],
			[2, 'alice', 'user'],
			[3, 'bob', 'moderator'],
			[4, 'carol', 'user'],
			[5, 'robot', 'user']
		]);
		expect(rows[1].email).toBe('Alice@Example.org');
		expect(rows[1].country).toBe('DE');
		expect(rows[3].emailVerifiedAt).toBeNull();
		expect(rows[4].isAi).toBe(true);
		expect(decrypt(rows[1].legalNameEnc!)).toBe('Real Name');
	});

	it('carries over verified mobile numbers', async () => {
		const rows = await db.select().from(users).orderBy(users.id);
		expect(decrypt(rows[0].phoneEnc!)).toBe('+491701234567');
		expect(decrypt(rows[1].phoneEnc!)).toBe('+4915123456789');
		expect(rows[1].phoneHash).toBe(phoneHash('+4915123456789'));
		expect(rows[1].phoneVerifiedAt).not.toBeNull();
		// Same number as user 1: still verified, but the number is not copied twice.
		expect(rows[2].phoneEnc).toBeNull();
		expect(rows[2].phoneVerifiedAt).not.toBeNull();
		expect(report.warnings.some((w) => w.includes('#3') && w.includes('mobile'))).toBe(true);
		// Never finished the old SMS check, and AI accounts have no phone.
		expect(rows[3].phoneEnc).toBeNull();
		expect(rows[3].phoneVerifiedAt).toBeNull();
		expect(rows[4].phoneVerifiedAt).toBeNull();
	});

	it('accepts legacy passwords and upgrades the hash on login', async () => {
		expect(await authenticate('alice', 'wrong')).toBeNull();
		expect((await authenticate('alice', 'test'))?.id).toBe(2);
		const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, 2));
		expect(row.hash.startsWith('scrypt$')).toBe(true);
		expect((await authenticate('alice@example.org', 'test'))?.id).toBe(2);
	});

	it('maps initiatives, stages and topics', async () => {
		const rows = await db.select().from(initiatives).orderBy(initiatives.id);
		expect(rows.map((i) => [i.id, i.stage, i.slug])).toEqual([
			[10, 'proposal', 'open-proposal'],
			[11, 'ballot', 'running-ballot'],
			[12, 'adopted', 'adopted-law'],
			[15, 'proposal', 'no-voting']
		]);
		expect(rows[0].body).toBe('Body ten');
		expect(rows[2].sourceUrl).toBe('https://example.org/law');
		const [germany] = await db.select().from(categories).where(eq(categories.id, 2));
		expect(germany).toMatchObject({ scope: 'national', countryCode: 'DE' });
	});

	it('turns votes in running votings into secret ballots', async () => {
		expect(await ownBallot(2, 100)).toBe(1);
		expect(await ownBallot(3, 100)).toBe(1);
		expect(await ownBallot(2, 102)).toBe(-1);
		expect(await ownBallot(4, 100)).toBeNull();
		const [{ n }] = rowsOf<{ n: number }>(
			await db.execute(sql`select count(*)::int as n from ballots where voting_id = 104`)
		);
		expect(n).toBe(0);
	});

	it('keeps closed results and publishes only votes carried for others', async () => {
		const [decision] = await db.select().from(votings).where(eq(votings.id, 104));
		expect(decision).toMatchObject({
			kind: 'decision',
			state: 'closed',
			outcome: 'accepted',
			yes: 2,
			no: 1,
			yesDelegated: 1
		});
		const pub = await db.select().from(publicVotes).where(eq(publicVotes.votingId, 104));
		expect(pub).toEqual([{ votingId: 104, userId: 2, choice: 1, weight: 2 }]);
		// Delegations are anonymous: who delegated to the delegate is not imported anywhere.
		const [{ traces }] = rowsOf<{ traces: string | null }>(
			await db.execute(sql`select to_regclass('delegated_votes')::text as traces`)
		);
		expect(traces).toBeNull();
	});

	it('gives legacy proposals without a voting a support phase', async () => {
		const rows = await db.select().from(votings).where(eq(votings.initiativeId, 15));
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ kind: 'support', state: 'open' });
		expect(rows[0].id).toBeGreaterThan(104);
	});

	it('imports active delegations, comments and follows', async () => {
		const ds = await db.select().from(delegations).orderBy(delegations.delegatorId, delegations.scope);
		expect(ds.map((d) => [d.delegatorId, d.delegateId, d.scope])).toEqual([
			[2, 3, 'initiative'],
			[3, 2, 'platform'],
			[4, 2, 'category']
		]);
		const cs = await db.select().from(comments).orderBy(comments.id);
		expect(cs.map((c) => [c.id, c.body, c.parentId, c.reports])).toEqual([
			[1, 'Hello world & friends', null, 2],
			[2, 'Reply to a deleted comment', null, 0]
		]);
		expect(await db.select({ u: follows.userId, i: follows.initiativeId }).from(follows)).toEqual([{ u: 2, i: 12 }]);
	});

	it('keeps topic subscriptions and gives everyone else the defaults', async () => {
		const rows = await db
			.select({ u: categorySubscriptions.userId, c: categorySubscriptions.categoryId })
			.from(categorySubscriptions)
			.orderBy(categorySubscriptions.userId, categorySubscriptions.categoryId);
		// Bob chose only "Human rights"; all others are German, so they get the global topic and Germany.
		expect(rows.filter((r) => r.u === 3)).toEqual([{ u: 3, c: 1 }]);
		expect(rows.filter((r) => r.u === 2)).toEqual([
			{ u: 2, c: 1 },
			{ u: 2, c: 2 }
		]);
		expect(report.subscriptions).toBe(9);
	});

	it('continues ids after the imported ones and refuses a second import', async () => {
		const [u] = await db
			.insert(users)
			.values({ username: 'newbie', displayName: 'Newbie', email: 'new@example.org', passwordHash: 'x' })
			.returning({ id: users.id });
		expect(u.id).toBe(6);
		await expect(importLegacy({ source, secret: SECRET, log: () => {} })).rejects.toThrow(/already contains users/);
	});
});

describe('importLegacy --fresh', () => {
	it('copies only users and topics', async () => {
		const target = createDatabase('memory://');
		useDatabase(target);
		try {
			await runMigrations();
			const fresh = await importLegacy({ source, secret: SECRET, fresh: true, log: () => {} });
			expect(fresh).toMatchObject({
				users: 5,
				categories: 2,
				initiatives: 0,
				votings: 0,
				openBallots: 0,
				publicVotes: 0,
				delegations: 0,
				comments: 0,
				follows: 0
			});
			const count = async (table: string) =>
				Number(rowsOf<{ n: number }>(await db.execute(sql.raw(`select count(*)::int as n from ${table}`)))[0].n);
			for (const table of ['initiatives', 'votings', 'ballots', 'delegations', 'comments', 'follows']) {
				expect(await count(table)).toBe(0);
			}
			expect((await authenticate('alice', 'test'))?.id).toBe(2);
		} finally {
			await target.close();
		}
	});
});
