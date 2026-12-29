import { createDecipheriv, createHash } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { excerpt, htmlToText, slugify } from '../../text.js';
import { config } from '../config.js';
import { ballotKey, encrypt } from '../crypto.js';
import { db } from '../db/index.js';
import { rowsOf } from '../initiatives.js';
import { normalizePhone, phoneHash } from '../phone.js';
import { createProposalVoting } from '../voting/service.js';

/**
 * One-off migration from the legacy Symfony/Doctrine database into the new schema.
 *
 * - Ids and slugs are preserved, so old links keep working.
 * - Passwords stay valid: legacy bcrypt hashes are accepted and upgraded to scrypt on the next login.
 * - E-mail addresses are decrypted with the legacy USER_ENCRYPT_SECRET; real names are re-encrypted.
 * - Secret votes of *finished* votings are not copied – only their totals. Votes in *running*
 *   votings become anonymous secret ballots, so nobody has to vote again.
 * - Votes that delegates cast on behalf of others stay publicly traceable.
 * - Verified mobile numbers are re-encrypted, so members stay eligible voters without a new SMS code.
 * - Gender, birthday, OTPs, avatars and "friends" are dropped (data minimisation).
 * - Topic subscriptions are kept; members without any get the defaults (global topics + own country).
 * - With `fresh`, only users, topics and subscriptions are copied and the platform starts without any initiatives.
 */

export type LegacyRow = Record<string, unknown>;
/** Runs a read-only SQL query against the legacy database. */
export type LegacySource = (query: string) => Promise<LegacyRow[]>;

export interface LegacyImportOptions {
	source: LegacySource;
	/** Value of USER_ENCRYPT_SECRET in the legacy .env. */
	secret: string;
	/** IANA time zone of the legacy `timestamp without time zone` columns (PHP's default time zone). */
	timeZone?: string;
	/** Import only users and topics: no initiatives, votings, votes, delegations, comments or follows. */
	fresh?: boolean;
	log?: (message: string) => void;
	now?: Date;
}

export interface LegacyImportReport {
	users: number;
	categories: number;
	initiatives: number;
	votings: number;
	openBallots: number;
	publicVotes: number;
	delegations: number;
	comments: number;
	follows: number;
	subscriptions: number;
	skipped: Record<string, number>;
	warnings: string[];
}

// ---------------------------------------------------------------- legacy crypto (PHP openssl)

/** PHP: `hash('sha256', $secret)` yields 64 hex chars; openssl silently truncates the key to 32 bytes. */
const phpKey = (secret: string) => {
	const hex = createHash('sha256').update(secret).digest('hex');
	return { hex, key: Buffer.from(hex.slice(0, 32), 'latin1') };
};

/** Port of the legacy `UserEncryptionService::decrypt` (deterministic AES-256-CBC). `null` = wrong key. */
export function decryptLegacyUserField(value: string | null | undefined, secret: string): string | null {
	if (!value) return value ?? null;
	if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return value;
	const decoded = Buffer.from(value, 'base64').toString('latin1');
	if (!decoded.startsWith('enc::')) return value;
	const { hex, key } = phpKey(secret);
	const iv = Buffer.from(
		createHash('sha256').update(`${hex}deterministic_user_iv`).digest('hex').slice(0, 16),
		'latin1'
	);
	try {
		const decipher = createDecipheriv('aes-256-cbc', key, iv);
		return Buffer.concat([decipher.update(decoded.slice(5), 'base64'), decipher.final()]).toString('utf8');
	} catch {
		return null;
	}
}

/** Port of the legacy `VoteEncryptionService::decrypt` (random-IV AES-256-CBC). Returns 1, 0, -1 or null. */
export function decryptLegacyVote(value: unknown, secret: string): 1 | 0 | -1 | null {
	const raw = String(value ?? '').trim();
	let n: number;
	if (/^-?\d+$/.test(raw)) n = Number(raw);
	else {
		const decoded = Buffer.from(raw, 'base64');
		const sep = decoded.indexOf('::');
		if (sep < 0) return null;
		try {
			const decipher = createDecipheriv('aes-256-cbc', phpKey(secret).key, decoded.subarray(sep + 2));
			const b64 = decoded.subarray(0, sep).toString('latin1');
			n = Number(Buffer.concat([decipher.update(b64, 'base64'), decipher.final()]).toString('utf8'));
		} catch {
			return null;
		}
	}
	return n === 1 || n === 0 || n === -1 ? n : null;
}

// ---------------------------------------------------------------- value helpers

/** Doctrine `array` columns hold PHP `serialize()` output (or JSON). */
export function phpArray(value: unknown): (string | number)[] {
	const raw = String(value ?? '').trim();
	if (raw.startsWith('[')) {
		try {
			const parsed = JSON.parse(raw);
			return Array.isArray(parsed) ? parsed : [];
		} catch {
			return [];
		}
	}
	const out: (string | number)[] = [];
	for (const m of raw.matchAll(/i:\d+;(?:i:(-?\d+)|s:\d+:"([^"]*)");/g))
		out.push(m[1] !== undefined ? Number(m[1]) : m[2]);
	return out;
}

const ROLES = ['user', 'moderator', 'admin', 'superadmin'] as const;
export function legacyRole(roles: unknown): (typeof ROLES)[number] {
	let best = 0;
	for (const r of phpArray(roles)) {
		const name = String(r)
			.replace(/^ROLE_/, '')
			.replace('SUPER_ADMIN', 'SUPERADMIN')
			.toLowerCase();
		best = Math.max(best, ROLES.indexOf(name as (typeof ROLES)[number]));
	}
	return ROLES[best];
}

/** Wall-clock time in `timeZone` → absolute Date. */
export function zonedDate(local: string, timeZone: string): Date {
	const m = local.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
	if (!m) return new Date(local);
	const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
	const fmt = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit'
	});
	const offset = (at: number) => {
		const p = Object.fromEntries(fmt.formatToParts(at).map((x) => [x.type, x.value]));
		return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
	};
	return new Date(wall - offset(wall - offset(wall)));
}

const countryCode = (value: unknown) => {
	const s = String(value ?? '').trim();
	return /^[A-Za-z]{2}$/.test(s) ? s.toUpperCase() : null;
};
const str = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const int = (value: unknown) => (value === null || value === undefined || value === '' ? null : Number(value));
const bool = (value: unknown) => value === true || value === 't' || value === 1 || value === '1' || value === 'true';

// ---------------------------------------------------------------- bulk insert

type Column = [name: string, pgType: string];
type Executor = { execute: (query: SQL) => Promise<unknown> };

async function insertRows(tx: Executor, table: string, columns: Column[], rows: unknown[][], keepIds = false) {
	const cols = sql.raw(columns.map(([c]) => `"${c}"`).join(', '));
	const overriding = sql.raw(keepIds ? 'overriding system value' : '');
	for (let i = 0; i < rows.length; i += 500) {
		const values = rows.slice(i, i + 500).map(
			(row) =>
				sql`(${sql.join(
					row.map((v, j) => sql`${v}::${sql.raw(columns[j][1])}`),
					sql`, `
				)})`
		);
		await tx.execute(
			sql`insert into ${sql.raw(`"${table}"`)} (${cols}) ${overriding} values ${sql.join(values, sql`, `)}`
		);
	}
}

// ---------------------------------------------------------------- import

export async function importLegacy(opts: LegacyImportOptions): Promise<LegacyImportReport> {
	const log = opts.log ?? console.info;
	const now = opts.now ?? new Date();
	const tz = opts.timeZone ?? 'UTC';
	const date = (value: unknown): Date | null => {
		if (value === null || value === undefined || value === '') return null;
		if (value instanceof Date) return value;
		const s = String(value);
		return /(Z|[+-]\d{2}(:?\d{2})?)$/i.test(s) ? new Date(s) : zonedDate(s, tz);
	};
	const iso = (value: unknown) => date(value)?.toISOString() ?? null;

	const report: LegacyImportReport = {
		users: 0,
		categories: 0,
		initiatives: 0,
		votings: 0,
		openBallots: 0,
		publicVotes: 0,
		delegations: 0,
		comments: 0,
		follows: 0,
		subscriptions: 0,
		skipped: {},
		warnings: []
	};
	const skip = (what: string) => (report.skipped[what] = (report.skipped[what] ?? 0) + 1);

	const [existing] = rowsOf<{ n: number }>(await db.execute(sql`select count(*)::int as n from users`));
	if (Number(existing?.n) > 0) {
		throw new Error('The target database already contains users. Import into a freshly migrated, empty database.');
	}

	log('Reading the legacy database…');
	// A fresh start keeps only people and topics; everything else is left behind.
	const read = (table: string, always = false) =>
		opts.fresh && !always ? Promise.resolve([]) : opts.source(`select * from ${table} order by id`);
	const [lUsers, lCategories, lInitiatives, lVotings, lDelegations, lComments, lFavourites] = await Promise.all([
		read('fos_user', true),
		read('category', true),
		read('initiative'),
		read('voting'),
		read('delegation'),
		read('comment'),
		read('favourite')
	]);

	// ---------------- users
	const userRows: unknown[][] = [];
	const userIds = new Set<number>();
	const aiIds = new Set<number>();
	const emails = new Set<string>();
	const usernames = new Set<string>();
	const phones = new Set<string>();
	let encrypted = 0;
	let undecryptable = 0;
	for (const u of lUsers) {
		const id = Number(u.id);
		let username = str(u.username).trim() || `user${id}`;
		if (usernames.has(username.toLowerCase())) {
			report.warnings.push(`Username "${username}" is not unique – user #${id} renamed to "${username}-${id}".`);
			username = `${username}-${id}`;
		}
		usernames.add(username.toLowerCase());

		const rawEmail = str(u.email);
		const decrypted = decryptLegacyUserField(rawEmail, opts.secret);
		if (decrypted !== rawEmail) encrypted++;
		if (decrypted === null) undecryptable++;
		let email = (decrypted ?? '').trim();
		if (!/^[^@\s]+@[^@\s]+$/.test(email) || emails.has(email.toLowerCase())) {
			report.warnings.push(`User #${id} (${username}): e-mail missing, invalid or duplicate – an admin must fix it.`);
			email = `legacy-user-${id}@invalid.invalid`;
		}
		emails.add(email.toLowerCase());

		const isAi = bool(u.is_ai);
		if (isAi) aiIds.add(id);
		const legalName = `${str(u.firstname).trim()} ${str(u.lastname).trim()}`.trim();
		const country = countryCode(u.country);
		// Legacy accounts were only enabled after the SMS one-time password, so they keep their verified status.
		const verifiedHuman = bool(u.enabled) && !isAi;
		let phone: string | null = null;
		if (verifiedHuman && str(u.mobile_number)) {
			const mobile = decryptLegacyUserField(str(u.mobile_number), opts.secret);
			phone = mobile ? normalizePhone(mobile, country) : null;
			if (!phone) {
				report.warnings.push(`User #${id} (${username}): mobile number unreadable – kept as verified without number.`);
			} else if (phones.has(phone)) {
				report.warnings.push(`User #${id} (${username}): mobile number shared with another account – not copied.`);
				phone = null;
			} else {
				phones.add(phone);
			}
		}
		const verifiedAt = iso(u.verified_at) ?? iso(u.registered_at) ?? now.toISOString();
		userRows.push([
			id,
			username,
			username,
			email,
			bool(u.enabled) || isAi ? verifiedAt : null,
			phone ? encrypt(phone) : null,
			phone ? phoneHash(phone) : null,
			verifiedHuman ? verifiedAt : null,
			str(u.password) || '!',
			legacyRole(u.roles),
			htmlToText(str(u.description)),
			country,
			str(u.city).trim() || null,
			legalName ? encrypt(legalName) : null,
			isAi,
			str(u.ai_persona) || null,
			'en',
			iso(u.registered_at) ?? now.toISOString(),
			iso(u.last_login)
		]);
		userIds.add(id);
	}
	if (encrypted > 0 && undecryptable === encrypted) {
		throw new Error('Could not decrypt any e-mail address – is the legacy USER_ENCRYPT_SECRET correct?');
	}

	// ---------------- categories (type: 0 global … 4 local)
	const scopes = ['global', 'supranational', 'national', 'regional', 'local'];
	const categoryIds = new Set<number>();
	const categorySlugs = new Set<string>();
	const categoryNames = new Set<string>();
	const categoryRows: unknown[][] = [];
	for (const c of lCategories) {
		const id = Number(c.id);
		let name = str(c.name).trim() || `Topic ${id}`;
		if (categoryNames.has(name.toLowerCase())) name = `${name} (${id})`;
		categoryNames.add(name.toLowerCase());
		let slug = str(c.slug) || slugify(name);
		if (categorySlugs.has(slug)) slug = `${slug}-${id}`;
		categorySlugs.add(slug);
		categoryRows.push([
			id,
			slug,
			name,
			htmlToText(str(c.description)),
			scopes[Number(c.type)] ?? 'global',
			countryCode(c.country)
		]);
		categoryIds.add(id);
	}

	// ---------------- topic subscriptions (table added in 2026; older databases don't have it)
	let lSubscriptions: LegacyRow[] = [];
	try {
		lSubscriptions = await opts.source('select user_id, category_id from user_category_subscription');
	} catch {
		report.warnings.push('No user_category_subscription table – every member gets the default topics.');
	}
	const subscriptionRows = new Map<string, unknown[]>();
	for (const s of lSubscriptions) {
		const userId = Number(s.user_id);
		const categoryId = Number(s.category_id);
		if (userIds.has(userId) && categoryIds.has(categoryId)) {
			subscriptionRows.set(`${userId}:${categoryId}`, [userId, categoryId]);
		}
	}
	// As in the legacy app, members without subscriptions see their default topics: global + own country.
	const subscribed = new Set([...subscriptionRows.values()].map(([userId]) => userId as number));
	for (const u of userRows) {
		const [userId, country] = [u[0] as number, u[11] as string | null];
		if (subscribed.has(userId)) continue;
		for (const c of categoryRows) {
			const [categoryId, scope, countryCode] = [c[0] as number, c[4], c[5]];
			if (scope === 'global' || (scope === 'national' && country && countryCode === country)) {
				subscriptionRows.set(`${userId}:${categoryId}`, [userId, categoryId]);
			}
		}
	}

	// ---------------- initiatives (type: 0 future, 1 current, 2 past, 3 program, 4 article; state: 0 draft … 4 deleted)
	const stageByType: Record<number, string> = { 0: 'proposal', 1: 'ballot', 2: 'rejected', 3: 'adopted' };
	const initiativeIds = new Set<number>();
	const proposals: number[] = [];
	const initiativeRows: unknown[][] = [];
	const initiativeSlugs = new Set<string>();
	for (const i of lInitiatives) {
		const id = Number(i.id);
		const stage = stageByType[Number(i.type)];
		if (!stage) {
			skip('initiatives (articles)');
			continue;
		}
		if (Number(i.state) === 4) {
			skip('initiatives (deleted)');
			continue;
		}
		const categoryId = Number(i.category_id);
		if (!categoryIds.has(categoryId)) {
			skip('initiatives (unknown topic)');
			continue;
		}
		const title = htmlToText(str(i.title)).replace(/\s+/g, ' ').trim().slice(0, 255) || `Initiative ${id}`;
		const body = htmlToText(str(i.description));
		let slug = str(i.slug) || `${slugify(title)}-${id}`;
		if (initiativeSlugs.has(slug)) slug = `${slug}-${id}`;
		initiativeSlugs.add(slug);
		const authorId = int(i.created_by);
		const createdAt = iso(i.published_at) ?? iso(i.created_at) ?? now.toISOString();
		const decided = stage === 'adopted' || stage === 'rejected';
		initiativeRows.push([
			id,
			slug,
			categoryId,
			authorId !== null && userIds.has(authorId) ? authorId : null,
			title,
			excerpt(body, 240),
			body,
			body.match(/https?:\/\/[^\s)>\]]+/)?.[0] ?? null,
			stage,
			Number(i.state) === 0,
			Math.max(0, Number(i.views) || 0),
			createdAt,
			iso(i.updated_at) ?? createdAt,
			decided ? (iso(i.decided_at) ?? iso(i.updated_at) ?? createdAt) : null
		]);
		initiativeIds.add(id);
		if (stage === 'proposal') proposals.push(id);
	}

	// ---------------- votings (type: 0 future = support, 1 current = decision; state: 0 waiting, 1 open, 2 finished, 3 closed, 4 deleted)
	const latest = new Map<string, LegacyRow>();
	for (const v of lVotings) {
		const initiativeId = Number(v.initiative_id);
		if (!initiativeIds.has(initiativeId) || Number(v.state) === 4) {
			skip('votings (deleted or orphaned)');
			continue;
		}
		const key = `${initiativeId}:${Number(v.type) === 1 ? 'decision' : 'support'}`;
		if (latest.has(key)) skip('votings (superseded by a later one)');
		latest.set(key, v);
	}
	const votingRows: unknown[][] = [];
	const openVotingIds = new Set<number>();
	const closedVotingIds = new Set<number>();
	const hasSupport = new Set<number>();
	for (const [key, v] of latest) {
		const [initiativeId, kind] = key.split(':');
		const id = Number(v.id);
		const state = ({ 0: 'scheduled', 1: 'open' } as Record<number, string>)[Number(v.state)] ?? 'closed';
		const opensAt = date(v.startdate) ?? now;
		const days = kind === 'support' ? config.voting.supportDays : config.voting.ballotDays;
		const closesAt = date(v.enddate) ?? new Date(opensAt.getTime() + days * 86_400_000);
		const outcome =
			state !== 'closed' ? 'pending' : bool(v.accepted) ? 'accepted' : bool(v.rejected) ? 'rejected' : 'no_quorum';
		const n = (k: string) => Math.max(0, Number(v[k]) || 0);
		const closedAt = state === 'closed' ? closesAt.toISOString() : null;
		votingRows.push([
			id,
			Number(initiativeId),
			kind,
			state,
			opensAt.toISOString(),
			closesAt.toISOString(),
			Number(v.quorum) || config.voting.quorum,
			n('eligible_voters'),
			n('votes_acception'),
			n('votes_rejection'),
			n('votes_abstention'),
			n('votes_acception_delegated'),
			n('votes_rejection_delegated'),
			n('votes_abstention_delegated'),
			outcome,
			closedAt,
			closedAt
		]);
		(state === 'closed' ? closedVotingIds : openVotingIds).add(id);
		if (kind === 'support') hasSupport.add(Number(initiativeId));
	}

	// ---------------- votes: running votings → anonymous secret ballots; finished → only delegate records
	const ballotRows: unknown[][] = [];
	const publicRows: unknown[][] = [];
	const allVotings = [...openVotingIds, ...closedVotingIds];
	if (allVotings.length) {
		const choices = new Map<string, 1 | 0 | -1>();
		const votes = await opts.source(
			`select id, voting_id, user_id, value from vote where user_id is not null and voting_id in (${allVotings.join(',')}) order by id`
		);
		for (const v of votes) {
			const choice = decryptLegacyVote(v.value, opts.secret);
			if (choice === null) skip('votes (unreadable)');
			else choices.set(`${v.voting_id}:${v.user_id}`, choice);
		}
		for (const [key, choice] of choices) {
			const [votingId, userId] = key.split(':').map(Number);
			if (openVotingIds.has(votingId) && userIds.has(userId)) {
				ballotRows.push([votingId, ballotKey(userId, votingId), encrypt(String(choice))]);
			}
		}

		if (closedVotingIds.size) {
			// voter.type 1 = direct voter with weight. Only delegates who carried votes are kept, with their
			// choice and weight; who delegated to them is deliberately not imported (delegations are anonymous).
			// The live database has the column as VARCHAR since Doctrine migration Version20260309152805.
			const voters = await opts.source(
				`select * from voter where type::text = '1' and voting_id in (${[...closedVotingIds].join(',')})`
			);
			const seen = new Set<string>();
			for (const r of voters) {
				const votingId = Number(r.voting_id);
				const userId = Number(r.user_id);
				const key = `${votingId}:${userId}`;
				if (!userIds.has(userId) || seen.has(key)) continue;
				seen.add(key);
				const weight = Number(r.weight) || 1;
				const choice = choices.get(key);
				if (weight > 1 && choice !== undefined) publicRows.push([votingId, userId, choice, weight]);
			}
		}
	}

	// ---------------- delegations (scope: 0 platform, 1 category, 2 initiative; user delegates to truster)
	const delegationRows = new Map<string, unknown[]>();
	for (const d of lDelegations) {
		const delegatorId = Number(d.user_id);
		const delegateId = Number(d.truster_id);
		const validUntil = date(d.valid_until);
		if (validUntil && validUntil < now) {
			skip('delegations (expired)');
			continue;
		}
		const scope = (['platform', 'category', 'initiative'] as const)[Number(d.scope)];
		const categoryId = scope === 'category' ? int(d.category_id) : null;
		const initiativeId = scope === 'initiative' ? int(d.initiative_id) : null;
		const valid =
			scope &&
			delegatorId !== delegateId &&
			userIds.has(delegatorId) &&
			userIds.has(delegateId) &&
			!aiIds.has(delegateId) &&
			(scope !== 'category' || categoryIds.has(categoryId!)) &&
			(scope !== 'initiative' || initiativeIds.has(initiativeId!));
		if (!valid) {
			skip('delegations (invalid)');
			continue;
		}
		// Later rows win, mirroring how the legacy app resolved duplicates.
		delegationRows.set(`${delegatorId}:${scope}:${categoryId ?? initiativeId ?? ''}`, [
			delegatorId,
			delegateId,
			scope,
			categoryId,
			initiativeId
		]);
	}

	// ---------------- comments (state: 0 open, 1 closed, 2 deleted)
	const commentRows: unknown[][] = [];
	for (const c of lComments) {
		const initiativeId = Number(c.initiative_id);
		const body = htmlToText(str(c.message)).trim();
		if (!initiativeIds.has(initiativeId) || !body) {
			skip('comments (empty or orphaned)');
			continue;
		}
		const authorId = int(c.created_by);
		const createdAt = iso(c.created_at) ?? now.toISOString();
		commentRows.push([
			Number(c.id),
			initiativeId,
			authorId !== null && userIds.has(authorId) ? authorId : null,
			int(c.parent_id),
			body,
			(['visible', 'hidden', 'deleted'] as const)[Number(c.state)] ?? 'visible',
			Math.max(0, Number(c.reported) || 0),
			createdAt,
			iso(c.updated_at) ?? createdAt
		]);
	}

	// ---------------- favourites (type 1 = initiative) → follows; "friends" are dropped
	const commentIds = new Set(commentRows.map((r) => r[0] as number));
	for (const row of commentRows) if (row[3] !== null && !commentIds.has(row[3] as number)) row[3] = null;
	const followRows = new Map<string, unknown[]>();
	for (const f of lFavourites) {
		const userId = Number(f.user_id);
		const initiativeId = int(f.initiative_id);
		if (Number(f.type) !== 1 || initiativeId === null || !userIds.has(userId) || !initiativeIds.has(initiativeId)) {
			skip('favourites (people or orphaned)');
			continue;
		}
		followRows.set(`${userId}:${initiativeId}`, [userId, initiativeId]);
	}

	// ---------------- write everything in one transaction
	log('Writing the new database…');
	let extraVotings = 0;
	await db.transaction(async (tx) => {
		await insertRows(
			tx,
			'users',
			[
				['id', 'int'],
				['username', 'text'],
				['display_name', 'text'],
				['email', 'text'],
				['email_verified_at', 'timestamptz'],
				['phone_enc', 'text'],
				['phone_hash', 'text'],
				['phone_verified_at', 'timestamptz'],
				['password_hash', 'text'],
				['role', 'role'],
				['bio', 'text'],
				['country', 'text'],
				['city', 'text'],
				['legal_name_enc', 'text'],
				['is_ai', 'boolean'],
				['ai_persona', 'text'],
				['locale', 'text'],
				['created_at', 'timestamptz'],
				['last_login_at', 'timestamptz']
			],
			userRows,
			true
		);
		await insertRows(
			tx,
			'categories',
			[
				['id', 'int'],
				['slug', 'text'],
				['name', 'text'],
				['description', 'text'],
				['scope', 'category_scope'],
				['country_code', 'text']
			],
			categoryRows,
			true
		);
		await insertRows(
			tx,
			'initiatives',
			[
				['id', 'int'],
				['slug', 'text'],
				['category_id', 'int'],
				['author_id', 'int'],
				['title', 'text'],
				['summary', 'text'],
				['body', 'text'],
				['source_url', 'text'],
				['stage', 'initiative_stage'],
				['hidden', 'boolean'],
				['views', 'int'],
				['created_at', 'timestamptz'],
				['updated_at', 'timestamptz'],
				['decided_at', 'timestamptz']
			],
			initiativeRows,
			true
		);
		await insertRows(
			tx,
			'votings',
			[
				['id', 'int'],
				['initiative_id', 'int'],
				['kind', 'voting_kind'],
				['state', 'voting_state'],
				['opens_at', 'timestamptz'],
				['closes_at', 'timestamptz'],
				['quorum', 'real'],
				['eligible', 'int'],
				['yes', 'int'],
				['no', 'int'],
				['abstain', 'int'],
				['yes_delegated', 'int'],
				['no_delegated', 'int'],
				['abstain_delegated', 'int'],
				['outcome', 'voting_outcome'],
				['counted_at', 'timestamptz'],
				['tallied_at', 'timestamptz']
			],
			votingRows,
			true
		);
		await insertRows(
			tx,
			'ballots',
			[
				['voting_id', 'int'],
				['ballot_key', 'text'],
				['choice_enc', 'text']
			],
			ballotRows
		);
		await insertRows(
			tx,
			'public_votes',
			[
				['voting_id', 'int'],
				['user_id', 'int'],
				['choice', 'smallint'],
				['weight', 'int']
			],
			publicRows
		);
		await insertRows(
			tx,
			'delegations',
			[
				['delegator_id', 'int'],
				['delegate_id', 'int'],
				['scope', 'delegation_scope'],
				['category_id', 'int'],
				['initiative_id', 'int']
			],
			[...delegationRows.values()]
		);
		await insertRows(
			tx,
			'comments',
			[
				['id', 'int'],
				['initiative_id', 'int'],
				['author_id', 'int'],
				['parent_id', 'int'],
				['body', 'text'],
				['state', 'comment_state'],
				['reports', 'int'],
				['created_at', 'timestamptz'],
				['updated_at', 'timestamptz']
			],
			commentRows,
			true
		);
		await insertRows(
			tx,
			'follows',
			[
				['user_id', 'int'],
				['initiative_id', 'int']
			],
			[...followRows.values()]
		);
		await insertRows(
			tx,
			'category_subscriptions',
			[
				['user_id', 'int'],
				['category_id', 'int']
			],
			[...subscriptionRows.values()]
		);

		for (const table of ['users', 'categories', 'initiatives', 'votings', 'comments']) {
			await tx.execute(
				sql.raw(
					`select setval(pg_get_serial_sequence('${table}', 'id'), coalesce((select max(id) from "${table}"), 0) + 1, false)`
				)
			);
		}

		// Proposals without a support phase in the old system get a fresh one.
		for (const id of proposals) {
			if (hasSupport.has(id)) continue;
			await createProposalVoting(id, tx as unknown as typeof db, now);
			extraVotings++;
		}

		await tx.execute(
			sql`insert into audit_log (action, entity, details) values ('legacy.imported', 'system', ${JSON.stringify({
				users: userRows.length,
				initiatives: initiativeRows.length
			})}::jsonb)`
		);
	});

	Object.assign(report, {
		users: userRows.length,
		categories: categoryRows.length,
		initiatives: initiativeRows.length,
		votings: votingRows.length + extraVotings,
		openBallots: ballotRows.length,
		publicVotes: publicRows.length,
		delegations: delegationRows.size,
		comments: commentRows.length,
		follows: followRows.size,
		subscriptions: subscriptionRows.size
	});
	return report;
}
