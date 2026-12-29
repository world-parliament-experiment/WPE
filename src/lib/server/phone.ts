import { randomInt, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, lt, ne, sql } from 'drizzle-orm';
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { createI18n, isLocale } from '../i18n/core.js';
import { config } from './config.js';
import { blindIndex, decrypt, encrypt } from './crypto.js';
import { db } from './db/index.js';
import { phoneVerifications, users } from './db/schema.js';
import { sendSms, SmsError } from './integrations/sms.js';
import { rateLimit } from './ratelimit.js';

export const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type PhoneError = 'invalid' | 'taken' | 'wait' | 'send' | 'code' | 'attempts' | 'verified';

const COUNTRIES = new Set<string>(getCountries());

/** Countries with their calling code, for the number form. */
export const callingCodes = () => getCountries().map((country) => ({ country, code: getCountryCallingCode(country) }));

/** Parse user input like "0151 2345678" (with the chosen country) or "+49 151 2345678" into E.164. */
export function normalizePhone(input: string, country?: string | null): string | null {
	const cc = country && COUNTRIES.has(country.toUpperCase()) ? (country.toUpperCase() as CountryCode) : undefined;
	const cleaned = input.trim().replace(/^00/, '+');
	if (!/^\+?[\d\s()./-]{4,25}$/.test(cleaned)) return null;
	const parsed = parsePhoneNumberFromString(cleaned, cc);
	return parsed?.isValid() ? parsed.number : null;
}

export const phoneHash = (e164: string) => blindIndex('phone', e164);

/** "+49 1512 •••• 789" – enough for the owner to recognise their number. */
export function maskPhone(e164: string): string {
	const intl = parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
	const digits = intl.replace(/\D/g, '').length;
	let seen = 0;
	return intl.replace(/\d/g, (d) => {
		seen++;
		return seen > 4 && seen <= digits - 3 ? '•' : d;
	});
}

const codeHash = (userId: number, code: string) => blindIndex('sms-code', `${userId}:${code}`);

async function numberTaken(userId: number, hash: string) {
	const [row] = await db
		.select({ id: users.id })
		.from(users)
		.where(and(eq(users.phoneHash, hash), ne(users.id, userId)));
	return !!row;
}

/** The number a user currently verifies (pending) or has verified, masked for display. */
export async function phoneStatus(userId: number) {
	const [user] = await db
		.select({ phoneEnc: users.phoneEnc, verifiedAt: users.phoneVerifiedAt })
		.from(users)
		.where(eq(users.id, userId));
	const [pending] = await db.select().from(phoneVerifications).where(eq(phoneVerifications.userId, userId));
	const live = pending && pending.expiresAt > new Date();
	return {
		verified: user?.phoneEnc ? maskPhone(decrypt(user.phoneEnc)) : null,
		verifiedAt: user?.verifiedAt ?? null,
		pending: live ? maskPhone(decrypt(pending.phoneEnc)) : null
	};
}

/** Send a fresh 6-digit code to `e164`. Returns an error code or `null` on success. */
export async function startPhoneVerification(input: {
	userId: number;
	e164: string;
	locale: string;
	ip: string;
	now?: Date;
}): Promise<PhoneError | null> {
	const now = input.now ?? new Date();
	const hash = phoneHash(input.e164);
	const [current] = await db.select({ hash: users.phoneHash }).from(users).where(eq(users.id, input.userId));
	if (current?.hash === hash) return 'verified';
	// Bounded, because "taken" reveals that a number is registered.
	if (!rateLimit(`sms:probe:${input.userId}`, 10, DAY)) return 'wait';
	if (await numberTaken(input.userId, hash)) return 'taken';

	if (
		!rateLimit(`sms:user-minute:${input.userId}`, 1, 60_000) ||
		!rateLimit(`sms:user:${input.userId}`, 5, DAY) ||
		!rateLimit(`sms:number:${hash}`, 3, HOUR) ||
		!rateLimit(`sms:ip:${input.ip}`, 10, DAY)
	) {
		return 'wait';
	}
	if (!rateLimit('sms:platform', config.phone.dailyLimit, DAY)) {
		console.error('[sms] SMS_DAILY_LIMIT reached – verification codes are paused until tomorrow.');
		return 'send';
	}

	const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
	const row = {
		phoneEnc: encrypt(input.e164),
		phoneHash: hash,
		codeHash: codeHash(input.userId, code),
		attempts: 0,
		expiresAt: new Date(now.getTime() + CODE_TTL_MINUTES * 60_000),
		createdAt: now
	};
	await db
		.insert(phoneVerifications)
		.values({ userId: input.userId, ...row })
		.onConflictDoUpdate({ target: phoneVerifications.userId, set: row });

	const { t } = createI18n(isLocale(input.locale) ? input.locale : 'en');
	// The last line lets browsers and phones offer the code for autofill (WebOTP / one-time-code).
	const body = `${t('sms.code', { code })}\n\n@${new URL(config.publicUrl).host} #${code}`;
	try {
		await sendSms(input.e164, body);
		return null;
	} catch (err) {
		console.error('[sms] delivery failed:', err instanceof Error ? err.message : err);
		await db.delete(phoneVerifications).where(eq(phoneVerifications.userId, input.userId));
		return err instanceof SmsError && err.reason === 'invalid_number' ? 'invalid' : 'send';
	}
}

/** Check a code. On success the number becomes the user's verified phone number. */
export async function confirmPhoneVerification(
	userId: number,
	code: string,
	now = new Date()
): Promise<PhoneError | null> {
	// Count the attempt atomically before comparing, so parallel guesses cannot exceed MAX_ATTEMPTS.
	const [pending] = await db
		.update(phoneVerifications)
		.set({ attempts: sql`${phoneVerifications.attempts} + 1` })
		.where(
			and(
				eq(phoneVerifications.userId, userId),
				gt(phoneVerifications.expiresAt, now),
				lt(phoneVerifications.attempts, MAX_ATTEMPTS)
			)
		)
		.returning();
	if (!pending) {
		const [row] = await db.select().from(phoneVerifications).where(eq(phoneVerifications.userId, userId));
		return row && row.expiresAt > now ? 'attempts' : 'code';
	}

	const expected = Buffer.from(pending.codeHash);
	const actual = Buffer.from(codeHash(userId, code.replace(/\D/g, '')));
	if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
		return pending.attempts >= MAX_ATTEMPTS ? 'attempts' : 'code';
	}

	if (await numberTaken(userId, pending.phoneHash)) return 'taken';
	try {
		await db.transaction(async (tx) => {
			await tx
				.update(users)
				.set({ phoneEnc: pending.phoneEnc, phoneHash: pending.phoneHash, phoneVerifiedAt: now })
				.where(eq(users.id, userId));
			await tx.delete(phoneVerifications).where(eq(phoneVerifications.userId, userId));
		});
	} catch {
		return 'taken'; // lost a race against another account for the same number
	}
	return null;
}

export async function cancelPhoneVerification(userId: number) {
	await db.delete(phoneVerifications).where(eq(phoneVerifications.userId, userId));
}

/** The full number of a pending verification, for "send a new code" (expired codes included). */
export async function pendingNumber(userId: number): Promise<string | null> {
	const [row] = await db
		.select({ phoneEnc: phoneVerifications.phoneEnc })
		.from(phoneVerifications)
		.where(eq(phoneVerifications.userId, userId));
	return row ? decrypt(row.phoneEnc) : null;
}
