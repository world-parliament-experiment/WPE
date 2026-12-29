import {
	createCipheriv,
	createDecipheriv,
	createHash,
	createHmac,
	randomBytes,
	scrypt as scryptCb,
	timingSafeEqual,
	type ScryptOptions
} from 'node:crypto';
import { config } from './config.js';

const scrypt = (password: string, salt: Buffer, keylen: number, options: ScryptOptions) =>
	new Promise<Buffer>((resolve, reject) =>
		scryptCb(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key)))
	);

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

/** Unicode normalisation, so the same password typed on different keyboards gives the same hash. */
const nfkc = (text: string) => text.normalize('NFKC');

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const key = await scrypt(nfkc(password), salt, 32, SCRYPT);
	return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/** Stored for accounts created with "Continue with Discord": no password matches it until one is set. */
export const NO_PASSWORD = '!';
export const hasPassword = (stored: string) => stored !== NO_PASSWORD;

/** Hashes imported from the legacy Symfony app (bcrypt) are accepted and upgraded on the next login. */
export const isLegacyHash = (stored: string) => /^\$2[abxy]\$/.test(stored);

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	if (isLegacyHash(stored)) {
		const { default: bcrypt } = await import('bcryptjs');
		return bcrypt.compare(password, stored.replace(/^\$2y\$/, '$2b$'));
	}
	const [algo, n, r, p, saltB64, keyB64] = stored.split('$');
	if (algo !== 'scrypt' || !saltB64 || !keyB64) return false;
	const expected = Buffer.from(keyB64, 'base64url');
	const actual = await scrypt(nfkc(password), Buffer.from(saltB64, 'base64url'), expected.length, {
		N: Number(n),
		r: Number(r),
		p: Number(p),
		maxmem: SCRYPT.maxmem
	});
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const aesKey = () => createHash('sha256').update(`wpe-aes:${config.encryptionKey}`).digest();

/** AES-256-GCM, output: base64url(iv | tag | ciphertext). */
export function encrypt(plaintext: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', aesKey(), iv);
	const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}

export function decrypt(payload: string): string {
	const raw = Buffer.from(payload, 'base64url');
	const decipher = createDecipheriv('aes-256-gcm', aesKey(), raw.subarray(0, 12));
	decipher.setAuthTag(raw.subarray(12, 28));
	return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** Deterministic keyed hash for unique lookups on encrypted values (e.g. one account per phone number). */
export function blindIndex(purpose: string, value: string): string {
	const key = createHash('sha256').update(`wpe-index:${config.encryptionKey}`).digest();
	return createHmac('sha256', key).update(`${purpose}:${value}`).digest('base64url');
}

/** Opaque per-voter, per-voting key. Without BALLOT_PEPPER it cannot be linked to a user. */
export function ballotKey(userId: number, votingId: number): string {
	return createHmac('sha256', config.ballotPepper).update(`${userId}:${votingId}`).digest('base64url');
}
