import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { authenticate } from '../src/lib/server/auth.js';
import { encrypt } from '../src/lib/server/crypto.js';
import { closeDatabase, db, runMigrations } from '../src/lib/server/db/index.js';
import {
	auditLog,
	categories,
	categorySubscriptions,
	comments,
	delegations,
	discordAccounts,
	follows,
	initiatives,
	sessions,
	users
} from '../src/lib/server/db/schema.js';
import { deleteOwnComment } from '../src/lib/server/comments.js';
import { createInitiative } from '../src/lib/server/initiatives.js';
import { deleteAccount, exportUserData, isDeletedAccount, registerUser } from '../src/lib/server/users.js';

let topicId: number;
let initiativeId: number;

async function member(username: string, { password = 'a-long-password' as string | null } = {}) {
	const { user } = await registerUser(
		{ username, displayName: `${username} Name`, email: `${username}@example.org`, password, country: 'DE' },
		{ emailVerified: true }
	);
	await db
		.update(users)
		.set({
			phoneEnc: encrypt('+491701234567'),
			phoneHash: `hash-${username}`,
			phoneVerifiedAt: new Date(),
			lastLoginAt: new Date(),
			bio: 'Hi'
		})
		.where(eq(users.id, user!.id));
	return user!;
}

async function comment(authorId: number, body: string) {
	const [row] = await db.insert(comments).values({ initiativeId, authorId, body }).returning();
	return row;
}

const userRow = async (id: number) => (await db.select().from(users).where(eq(users.id, id)))[0];

/** Mails go to the log transport; capture them to read the links. */
function captureMail() {
	const mails: string[] = [];
	vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => void mails.push(args.join(' ')));
	return mails;
}

beforeAll(async () => {
	await runMigrations();
	[{ id: topicId }] = await db.insert(categories).values({ name: 'Peace', slug: 'peace' }).returning();
	const author = await member('author');
	({ id: initiativeId } = await createInitiative({
		authorId: author.id,
		categoryId: topicId,
		title: 'A world parliament',
		summary: 'Summary',
		body: 'Body',
		skipModeration: true
	}));
});

afterEach(() => vi.restoreAllMocks());
afterAll(() => closeDatabase());

describe('deleteAccount', () => {
	it('erases personal data and personal links but keeps contributions as "Deleted user"', async () => {
		const ada = await member('ada');
		const bob = await member('bob');
		await db.insert(delegations).values([
			{ delegatorId: ada.id, delegateId: bob.id, scope: 'platform' },
			{ delegatorId: bob.id, delegateId: ada.id, scope: 'category', categoryId: topicId }
		]);
		await db.insert(follows).values({ userId: ada.id, initiativeId });
		await db.insert(discordAccounts).values({ userId: ada.id, discordId: 'd-ada', discordUsername: 'ada' });
		await db.insert(sessions).values({ id: 'session-ada', userId: ada.id, expiresAt: new Date(Date.now() + 60_000) });
		const kept = await comment(ada.id, 'I support this.');

		const contact = await deleteAccount(ada.id);
		expect(contact).toEqual({ email: 'ada@example.org', displayName: 'ada Name', locale: 'en' });

		const row = await userRow(ada.id);
		expect(row).toMatchObject({
			username: `deleted-${ada.id}`,
			displayName: 'Deleted user',
			email: `deleted-${ada.id}@invalid`,
			emailVerifiedAt: null,
			bio: '',
			country: null,
			city: null,
			legalNameEnc: null,
			phoneEnc: null,
			phoneHash: null,
			phoneVerifiedAt: null,
			lastLoginAt: null,
			disabled: true,
			role: 'user'
		});
		expect(isDeletedAccount(row)).toBe(true);
		expect(await authenticate('ada@example.org', 'a-long-password')).toBeNull();

		for (const [table, column] of [
			[follows, follows.userId],
			[categorySubscriptions, categorySubscriptions.userId],
			[discordAccounts, discordAccounts.userId],
			[sessions, sessions.userId]
		] as const) {
			expect(await db.select().from(table).where(eq(column, ada.id))).toHaveLength(0);
		}
		expect(await db.select().from(delegations)).toHaveLength(0); // both directions

		const [stays] = await db.select().from(comments).where(eq(comments.id, kept.id));
		expect(stays).toMatchObject({ body: 'I support this.', state: 'visible', authorId: ada.id });

		const [entry] = await db.select().from(auditLog).where(eq(auditLog.entityId, ada.id));
		expect(entry).toMatchObject({ action: 'user.deleted', actorId: null, details: { removeComments: false } });
		expect(await deleteAccount(ada.id)).toBeNull(); // nothing left to delete
	});

	it('erases the text of all comments on request', async () => {
		const cyd = await member('cyd');
		const a = await comment(cyd.id, 'First thought');
		const b = await comment(cyd.id, 'Second thought');
		await deleteAccount(cyd.id, { removeComments: true });
		const rows = await db.select().from(comments).where(eq(comments.authorId, cyd.id));
		expect(rows.map((c) => [c.id, c.body, c.state])).toEqual([
			[a.id, '', 'deleted'],
			[b.id, '', 'deleted']
		]);
	});

	it('keeps proposals, now by "Deleted user"', async () => {
		const [row] = await db.select().from(initiatives).where(eq(initiatives.id, initiativeId));
		await deleteAccount(row.authorId!);
		const [after] = await db.select().from(initiatives).where(eq(initiatives.id, initiativeId));
		expect(after.authorId).toBe(row.authorId);
		expect((await userRow(row.authorId!)).displayName).toBe('Deleted user');
	});
});

describe('deleting a single comment', () => {
	it('erases its text, not only hides it', async () => {
		const dee = await member('dee');
		const c = await comment(dee.id, 'Oops, my phone number is …');
		await deleteOwnComment(c.id, dee.id);
		const [row] = await db.select().from(comments).where(eq(comments.id, c.id));
		expect(row).toMatchObject({ body: '', state: 'deleted' });
	});
});

describe('exportUserData', () => {
	it('contains everything about the person, but not who delegated to them', async () => {
		const eve = await member('eve');
		const fay = await member('fay');
		await db.insert(delegations).values([
			{ delegatorId: eve.id, delegateId: fay.id, scope: 'category', categoryId: topicId },
			{ delegatorId: fay.id, delegateId: eve.id, scope: 'platform' }
		]);
		await comment(eve.id, 'My comment');
		const data = await exportUserData(eve.id);
		expect(data!.account).toMatchObject({
			username: 'eve',
			email: 'eve@example.org',
			mobileNumber: '+491701234567',
			bio: 'Hi',
			country: 'DE'
		});
		expect(data!.delegationsGiven).toEqual([expect.objectContaining({ to: 'fay', scope: 'category', topic: 'peace' })]);
		expect(data!.delegationsReceived).toBe(1);
		expect(JSON.stringify(data)).not.toContain('fay@example.org');
		expect(data!.comments).toEqual([expect.objectContaining({ initiative: expect.any(String), body: 'My comment' })]);
		expect(data!.subscribedTopics.length).toBeGreaterThan(0);
	});
});

describe('route handlers', () => {
	function jar() {
		const values = new Map<string, string>();
		return {
			values,
			get: (name: string) => values.get(name),
			set: (name: string, value: string) => void values.set(name, value),
			delete: (name: string) => void values.delete(name),
			getAll: () => [...values].map(([name, value]) => ({ name, value })),
			serialize: () => ''
		};
	}
	const event = (
		user: { id: number; username: string; email?: string; displayName?: string; locale?: string; role?: string } | null,
		form: Record<string, string> = {},
		extra: Record<string, unknown> = {}
	) => {
		const body = new FormData();
		for (const [k, v] of Object.entries(form)) body.set(k, v);
		return {
			url: new URL('http://localhost/settings'),
			cookies: jar(),
			locals: { user: user && { role: 'user', locale: 'en', ...user }, locale: 'en' },
			request: new Request('http://localhost/settings', { method: 'POST', body }),
			getClientAddress: () => '127.0.0.1',
			params: {},
			...extra
		} as never;
	};
	async function outcome(run: () => unknown) {
		try {
			return { result: await run() };
		} catch (err) {
			if (err && typeof err === 'object' && 'location' in err) return { redirect: String(err.location) };
			throw err;
		}
	}

	it('Settings: deletes only with the right password and mails a confirmation', async () => {
		const settings = await import('../src/routes/settings/+page.server.js');
		const gus = await member('gus');
		const wrong = await outcome(() => settings.actions.delete(event(gus, { password: 'not-it' })));
		expect(wrong.result).toMatchObject({ status: 400, data: { delete: { error: 'error.wrong_password' } } });
		expect(isDeletedAccount(await userRow(gus.id))).toBe(false);

		const mails = captureMail();
		const ok = await outcome(() =>
			settings.actions.delete(event(gus, { password: 'a-long-password', removeComments: 'on' }))
		);
		expect(ok.redirect).toBe('/');
		expect(isDeletedAccount(await userRow(gus.id))).toBe(true);
		expect(mails.join('\n')).toMatch(/to=gus@example\.org subject="Your account has been deleted/);
	});

	it('Settings: accounts without password confirm through a single-use e-mail link', async () => {
		const settings = await import('../src/routes/settings/+page.server.js');
		const page = await import('../src/routes/delete-account/[token]/+page.server.js');
		const hal = await member('hal', { password: null });
		const noPassword = await outcome(() => settings.actions.delete(event(hal, { password: '' })));
		expect(noPassword.result).toMatchObject({ status: 400 });

		const mails = captureMail();
		const halRow = await userRow(hal.id);
		const sent = await outcome(() => settings.actions.deleteRequest(event(halRow)));
		expect(sent.result).toEqual({ delete: { mailSent: true } });
		const token = mails.join('\n').match(/\/delete-account\/([\w-]+)/)![1];
		expect(isDeletedAccount(await userRow(hal.id))).toBe(false); // nothing happens before the link is used

		expect(await page.load({ params: { token } } as never)).toEqual({ valid: true });
		const done = await outcome(() => page.actions.default(event(null, {}, { params: { token } })));
		expect(done.redirect).toBe('/');
		expect(isDeletedAccount(await userRow(hal.id))).toBe(true);

		expect(await page.load({ params: { token } } as never)).toEqual({ valid: false });
		const again = await outcome(() => page.actions.default(event(null, {}, { params: { token } })));
		expect(again.result).toMatchObject({ status: 400 });
	});

	it('Admin: anonymises on request, only below the own rank and only when confirmed', async () => {
		const admin = await import('../src/routes/admin/users/+page.server.js');
		const ivy = await member('ivy');
		await comment(ivy.id, 'Delete me too');
		const bossUser = await member('boss');
		const [boss] = await db.update(users).set({ role: 'admin' }).where(eq(users.id, bossUser.id)).returning();
		const actor = { id: boss.id, username: boss.username, role: 'admin' };

		const unconfirmed = await outcome(() => admin.actions.anonymize(event(actor, { userId: String(ivy.id) })));
		expect(unconfirmed.result).toMatchObject({ status: 403 });

		const peer = await member('peer');
		await db.update(users).set({ role: 'admin' }).where(eq(users.id, peer.id));
		const notBelow = await outcome(() =>
			admin.actions.anonymize(event(actor, { userId: String(peer.id), confirm: 'on' }))
		);
		expect(notBelow.result).toMatchObject({ status: 403 });

		captureMail();
		const ok = await outcome(() =>
			admin.actions.anonymize(event(actor, { userId: String(ivy.id), confirm: 'on', removeComments: 'on' }))
		);
		expect(ok.result).toEqual({ ok: true });
		expect(isDeletedAccount(await userRow(ivy.id))).toBe(true);
		expect((await db.select().from(comments).where(eq(comments.authorId, ivy.id)))[0].body).toBe('');
		const [entry] = await db.select().from(auditLog).where(eq(auditLog.entityId, ivy.id));
		expect(entry).toMatchObject({ action: 'user.deleted', actorId: boss.id, details: { removeComments: true } });
	});

	it('Download my data: a private JSON attachment', async () => {
		const exporter = await import('../src/routes/settings/export/+server.js');
		const joe = await member('joe');
		const res = (await exporter.GET(event(joe))) as Response;
		expect(res.headers.get('content-disposition')).toMatch(/attachment; filename="wpe-joe-\d{4}-\d{2}-\d{2}\.json"/);
		expect(res.headers.get('cache-control')).toBe('private, no-store');
		expect((await res.json()).account.email).toBe('joe@example.org');
	});
});
