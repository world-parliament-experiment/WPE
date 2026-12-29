import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { isVerified } from '../src/lib/server/auth.js';
import { config } from '../src/lib/server/config.js';
import { decrypt } from '../src/lib/server/crypto.js';
import { closeDatabase, db, runMigrations } from '../src/lib/server/db/index.js';
import { categories, phoneVerifications, users } from '../src/lib/server/db/schema.js';
import { sendSms, SmsError } from '../src/lib/server/integrations/sms.js';
import {
	confirmPhoneVerification,
	maskPhone,
	normalizePhone,
	phoneStatus,
	startPhoneVerification
} from '../src/lib/server/phone.js';
import { searchDelegates } from '../src/lib/server/users.js';
import { setDelegation, VotingError } from '../src/lib/server/voting/service.js';

const ids: Record<string, number> = {};
let categoryId: number;
let ip = 0;

/** Starts a verification with the log transport and returns the code from the SMS text. */
async function requestCode(userId: number, e164: string) {
	const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
	try {
		const result = await startPhoneVerification({ userId, e164, locale: 'en', ip: `10.0.0.${++ip}` });
		const text = spy.mock.calls.map((c) => String(c[0])).join('\n');
		return { result, text, code: /#(\d{6})/.exec(text)?.[1] ?? null };
	} finally {
		spy.mockRestore();
	}
}

const user = async (name: string) => (await db.select().from(users).where(eq(users.id, ids[name])))[0];

beforeAll(async () => {
	await runMigrations();
	config.phone.required = true;
	[{ id: categoryId }] = await db.insert(categories).values({ name: 'Health', slug: 'health' }).returning();
	for (const name of ['ana', 'ben', 'cleo', 'dan', 'eve']) {
		const [u] = await db
			.insert(users)
			.values({
				username: name,
				displayName: name,
				email: `${name}@example.org`,
				passwordHash: 'x',
				emailVerifiedAt: new Date()
			})
			.returning();
		ids[name] = u.id;
	}
});

afterEach(() => vi.unstubAllGlobals());

afterAll(() => {
	config.phone.required = false;
	return closeDatabase();
});

describe('phone numbers', () => {
	it('normalises national and international input to E.164', () => {
		expect(normalizePhone('0151 23456789', 'DE')).toBe('+4915123456789');
		expect(normalizePhone('0049 151 23456789')).toBe('+4915123456789');
		expect(normalizePhone('+1 (202) 555-0143', 'FR')).toBe('+12025550143');
		expect(normalizePhone('0000', 'DE')).toBeNull();
		expect(normalizePhone('call me', 'DE')).toBeNull();
		expect(normalizePhone('0151 23456789')).toBeNull(); // national format needs a country
	});

	it('masks the middle digits', () => {
		expect(maskPhone('+4915123456789')).toBe('+49 15•• ••••789');
	});
});

describe('SMS verification', () => {
	it('makes a user an eligible voter only after the right code', async () => {
		expect(isVerified(await user('ana'))).toBe(false);
		const { result, code, text } = await requestCode(ids.ana, '+4915123456789');
		expect(result).toBeNull();
		expect(code).toMatch(/^\d{6}$/);
		expect(text).toContain(`${code} is your World Parliament verification code.`);

		const pending = await phoneStatus(ids.ana);
		expect(pending).toMatchObject({ verified: null, pending: '+49 15•• ••••789' });
		// The number is stored encrypted, never in clear text.
		const [row] = await db.select().from(phoneVerifications).where(eq(phoneVerifications.userId, ids.ana));
		expect(row.phoneEnc).not.toContain('15123456789');
		expect(row.codeHash).not.toContain(code!);

		const wrong = code === '000000' ? '111111' : '000000';
		expect(await confirmPhoneVerification(ids.ana, wrong)).toBe('code');
		expect(await confirmPhoneVerification(ids.ana, code!.replace(/(\d{3})/, '$1 '))).toBeNull();

		const ana = await user('ana');
		expect(isVerified(ana)).toBe(true);
		expect(decrypt(ana.phoneEnc!)).toBe('+4915123456789');
		expect((await phoneStatus(ids.ana)).verified).toBe('+49 15•• ••••789');
		expect(await db.select().from(phoneVerifications).where(eq(phoneVerifications.userId, ids.ana))).toHaveLength(0);
	});

	it('allows one account per number', async () => {
		expect((await requestCode(ids.ben, '+4915123456789')).result).toBe('taken');
		expect((await requestCode(ids.ana, '+4915123456789')).result).toBe('verified');
	});

	it('locks the code after five wrong attempts, even in parallel', async () => {
		const { code } = await requestCode(ids.ben, '+4917012345678');
		const wrong = code === '000000' ? '111111' : '000000';
		const results = await Promise.all(Array.from({ length: 8 }, () => confirmPhoneVerification(ids.ben, wrong)));
		expect(results.filter((r) => r === 'code')).toHaveLength(4);
		expect(await confirmPhoneVerification(ids.ben, code!)).toBe('attempts');
		expect((await user('ben')).phoneVerifiedAt).toBeNull();
	});

	it('rejects expired codes and rate-limits new ones', async () => {
		const { code } = await requestCode(ids.cleo, '+4917612345678');
		const later = new Date(Date.now() + 11 * 60_000);
		expect(await confirmPhoneVerification(ids.cleo, code!, later)).toBe('code');
		expect((await requestCode(ids.cleo, '+4917612345678')).result).toBe('wait');
	});

	it('gates delegation on verified phone numbers', async () => {
		// dan has no verified phone: he can neither delegate nor be found or chosen as a delegate.
		await expect(setDelegation({ delegatorId: ids.dan, delegateUsername: 'ana', scope: 'platform' })).rejects.toThrow(
			VotingError
		);
		await expect(setDelegation({ delegatorId: ids.ana, delegateUsername: 'dan', scope: 'platform' })).rejects.toThrow(
			VotingError
		);
		expect((await searchDelegates('dan', ids.ana)).map((u) => u.username)).not.toContain('dan');

		const { code } = await requestCode(ids.dan, '+4916012345678');
		expect(await confirmPhoneVerification(ids.dan, code!)).toBeNull();
		await setDelegation({ delegatorId: ids.dan, delegateUsername: 'ana', scope: 'category', categoryId });
		expect((await searchDelegates('ana', ids.dan)).map((u) => u.username)).toContain('ana');
	});
});

describe('Twilio transport', () => {
	it('posts the message with basic auth and maps errors', async () => {
		Object.assign(config.sms, {
			transport: 'twilio',
			twilioAccountSid: 'AC123',
			twilioAuthToken: 'secret',
			twilioFrom: '+15005550006'
		});
		try {
			const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));
			vi.stubGlobal('fetch', fetchMock);
			await sendSms('+4915123456789', 'Hello');
			const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
			expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
			expect((init.headers as Record<string, string>).Authorization).toBe(
				`Basic ${Buffer.from('AC123:secret').toString('base64')}`
			);
			expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
				To: '+4915123456789',
				Body: 'Hello',
				From: '+15005550006'
			});

			vi.stubGlobal(
				'fetch',
				vi.fn(async () => Response.json({ code: 21211, message: 'Invalid To' }, { status: 400 }))
			);
			const err = await sendSms('+4915123456789', 'Hello').catch((e) => e);
			expect(err).toBeInstanceOf(SmsError);
			expect(err.reason).toBe('invalid_number');

			// A failed delivery tells the user and frees the slot for a new attempt.
			vi.stubGlobal(
				'fetch',
				vi.fn(async () => new Response('{}', { status: 500 }))
			);
			expect(await startPhoneVerification({ userId: ids.eve, e164: '+4915212345678', locale: 'en', ip: 'x' })).toBe(
				'send'
			);
			expect(await db.select().from(phoneVerifications).where(eq(phoneVerifications.userId, ids.eve))).toHaveLength(0);
		} finally {
			config.sms.transport = 'log';
		}
	});
});
