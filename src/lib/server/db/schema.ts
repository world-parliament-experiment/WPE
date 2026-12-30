import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	real,
	smallint,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const roleEnum = pgEnum('role', ['user', 'moderator', 'admin', 'superadmin']);
export const categoryScopeEnum = pgEnum('category_scope', ['global', 'supranational', 'national', 'regional', 'local']);
export const initiativeStageEnum = pgEnum('initiative_stage', ['proposal', 'ballot', 'adopted', 'rejected']);
export const votingKindEnum = pgEnum('voting_kind', ['support', 'decision']);
export const votingStateEnum = pgEnum('voting_state', ['scheduled', 'open', 'closed']);
export const votingOutcomeEnum = pgEnum('voting_outcome', ['pending', 'accepted', 'rejected', 'no_quorum']);
export const delegationScopeEnum = pgEnum('delegation_scope', ['platform', 'category', 'initiative']);
export const commentStateEnum = pgEnum('comment_state', ['visible', 'hidden', 'deleted']);
export const tokenPurposeEnum = pgEnum('token_purpose', ['verify_email', 'reset_password', 'delete_account']);

export const users = pgTable(
	'users',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		username: text('username').notNull(),
		displayName: text('display_name').notNull(),
		email: text('email').notNull(),
		emailVerifiedAt: ts('email_verified_at'),
		passwordHash: text('password_hash').notNull(),
		role: roleEnum('role').notNull().default('user'),
		bio: text('bio').notNull().default(''),
		country: text('country'),
		city: text('city'),
		/** Encrypted (AES-256-GCM) real name – never shown publicly. */
		legalNameEnc: text('legal_name_enc'),
		isAi: boolean('is_ai').notNull().default(false),
		aiPersona: text('ai_persona'),
		disabled: boolean('disabled').notNull().default(false),
		locale: text('locale').notNull().default('en'),
		/** Verified mobile number (E.164), encrypted; never shown publicly. */
		phoneEnc: text('phone_enc'),
		/** Keyed hash of the E.164 number: one account per phone number. */
		phoneHash: text('phone_hash'),
		phoneVerifiedAt: ts('phone_verified_at'),
		createdAt: ts('created_at').notNull().defaultNow(),
		lastLoginAt: ts('last_login_at')
	},
	(t) => [
		uniqueIndex('users_username_uq').on(sql`lower(${t.username})`),
		uniqueIndex('users_email_uq').on(sql`lower(${t.email})`),
		uniqueIndex('users_phone_uq').on(t.phoneHash)
	]
);

/** A pending SMS code. The number only moves to `users` once the code is confirmed. */
export const phoneVerifications = pgTable('phone_verifications', {
	userId: integer('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	phoneEnc: text('phone_enc').notNull(),
	phoneHash: text('phone_hash').notNull(),
	codeHash: text('code_hash').notNull(),
	attempts: integer('attempts').notNull().default(0),
	expiresAt: ts('expires_at').notNull(),
	createdAt: ts('created_at').notNull().defaultNow()
});

export const sessions = pgTable(
	'sessions',
	{
		/** SHA-256 of the session token; the raw token only lives in the cookie. */
		id: text('id').primaryKey(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		expiresAt: ts('expires_at').notNull(),
		createdAt: ts('created_at').notNull().defaultNow()
	},
	(t) => [index('sessions_user_idx').on(t.userId)]
);

export const tokens = pgTable('tokens', {
	id: text('id').primaryKey(),
	userId: integer('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	purpose: tokenPurposeEnum('purpose').notNull(),
	expiresAt: ts('expires_at').notNull()
});

export const categories = pgTable('categories', {
	id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
	slug: text('slug').notNull().unique(),
	name: text('name').notNull().unique(),
	description: text('description').notNull().default(''),
	scope: categoryScopeEnum('scope').notNull().default('global'),
	countryCode: text('country_code'),
	createdAt: ts('created_at').notNull().defaultNow()
});

export const initiatives = pgTable(
	'initiatives',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		slug: text('slug').notNull().unique(),
		categoryId: integer('category_id')
			.notNull()
			.references(() => categories.id, { onDelete: 'restrict' }),
		authorId: integer('author_id').references(() => users.id, { onDelete: 'set null' }),
		title: text('title').notNull(),
		summary: text('summary').notNull().default(''),
		body: text('body').notNull().default(''),
		sourceUrl: text('source_url'),
		stage: initiativeStageEnum('stage').notNull().default('proposal'),
		hidden: boolean('hidden').notNull().default(false),
		views: integer('views').notNull().default(0),
		createdAt: ts('created_at').notNull().defaultNow(),
		updatedAt: ts('updated_at').notNull().defaultNow(),
		decidedAt: ts('decided_at')
	},
	(t) => [index('initiatives_category_idx').on(t.categoryId), index('initiatives_stage_idx').on(t.stage, t.hidden)]
);

export const votings = pgTable(
	'votings',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		initiativeId: integer('initiative_id')
			.notNull()
			.references(() => initiatives.id, { onDelete: 'cascade' }),
		kind: votingKindEnum('kind').notNull(),
		state: votingStateEnum('state').notNull().default('scheduled'),
		opensAt: ts('opens_at').notNull(),
		closesAt: ts('closes_at').notNull(),
		quorum: real('quorum').notNull(),
		eligible: integer('eligible').notNull().default(0),
		yes: integer('yes').notNull().default(0),
		no: integer('no').notNull().default(0),
		abstain: integer('abstain').notNull().default(0),
		yesDelegated: integer('yes_delegated').notNull().default(0),
		noDelegated: integer('no_delegated').notNull().default(0),
		abstainDelegated: integer('abstain_delegated').notNull().default(0),
		outcome: votingOutcomeEnum('outcome').notNull().default('pending'),
		/** Last interim count (support phase only – decision ballots stay sealed until closing). */
		countedAt: ts('counted_at'),
		talliedAt: ts('tallied_at')
	},
	(t) => [
		uniqueIndex('votings_initiative_kind_uq').on(t.initiativeId, t.kind),
		index('votings_state_idx').on(t.state, t.closesAt)
	]
);

/**
 * Secret ballots. Deliberately no user reference and no timestamps:
 * `ballotKey` = HMAC(BALLOT_PEPPER, userId:votingId) lets a voter change or retract
 * their own ballot while the voting is open and is wiped when the voting is tallied.
 */
export const ballots = pgTable(
	'ballots',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		votingId: integer('voting_id')
			.notNull()
			.references(() => votings.id, { onDelete: 'cascade' }),
		ballotKey: text('ballot_key'),
		choiceEnc: text('choice_enc').notNull()
	},
	(t) => [uniqueIndex('ballots_voting_key_uq').on(t.votingId, t.ballotKey)]
);

/** Ballots that carried delegated votes – published with name, choice and weight. */
export const publicVotes = pgTable(
	'public_votes',
	{
		votingId: integer('voting_id')
			.notNull()
			.references(() => votings.id, { onDelete: 'cascade' }),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		choice: smallint('choice').notNull(),
		weight: integer('weight').notNull()
	},
	(t) => [primaryKey({ columns: [t.votingId, t.userId] })]
);

export const delegations = pgTable(
	'delegations',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		delegatorId: integer('delegator_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		delegateId: integer('delegate_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		scope: delegationScopeEnum('scope').notNull(),
		categoryId: integer('category_id').references(() => categories.id, { onDelete: 'cascade' }),
		initiativeId: integer('initiative_id').references(() => initiatives.id, {
			onDelete: 'cascade'
		}),
		createdAt: ts('created_at').notNull().defaultNow()
	},
	(t) => [
		check('delegations_not_self', sql`${t.delegatorId} <> ${t.delegateId}`),
		check(
			'delegations_scope_target',
			sql`(${t.scope} = 'platform' AND ${t.categoryId} IS NULL AND ${t.initiativeId} IS NULL)
			 OR (${t.scope} = 'category' AND ${t.categoryId} IS NOT NULL AND ${t.initiativeId} IS NULL)
			 OR (${t.scope} = 'initiative' AND ${t.initiativeId} IS NOT NULL AND ${t.categoryId} IS NULL)`
		),
		uniqueIndex('delegations_platform_uq')
			.on(t.delegatorId)
			.where(sql`${t.scope} = 'platform'`),
		uniqueIndex('delegations_category_uq')
			.on(t.delegatorId, t.categoryId)
			.where(sql`${t.scope} = 'category'`),
		uniqueIndex('delegations_initiative_uq')
			.on(t.delegatorId, t.initiativeId)
			.where(sql`${t.scope} = 'initiative'`),
		index('delegations_delegate_idx').on(t.delegateId)
	]
);

export const comments = pgTable(
	'comments',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		initiativeId: integer('initiative_id')
			.notNull()
			.references(() => initiatives.id, { onDelete: 'cascade' }),
		authorId: integer('author_id').references(() => users.id, { onDelete: 'set null' }),
		parentId: integer('parent_id'),
		body: text('body').notNull(),
		state: commentStateEnum('state').notNull().default('visible'),
		reports: integer('reports').notNull().default(0),
		createdAt: ts('created_at').notNull().defaultNow(),
		updatedAt: ts('updated_at').notNull().defaultNow()
	},
	(t) => [index('comments_initiative_idx').on(t.initiativeId, t.createdAt)]
);

export const follows = pgTable(
	'follows',
	{
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		initiativeId: integer('initiative_id')
			.notNull()
			.references(() => initiatives.id, { onDelete: 'cascade' }),
		createdAt: ts('created_at').notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.userId, t.initiativeId] })]
);

/** Topics a member is subscribed to; logged-in lists only show initiatives from these topics. */
export const categorySubscriptions = pgTable(
	'category_subscriptions',
	{
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		categoryId: integer('category_id')
			.notNull()
			.references(() => categories.id, { onDelete: 'cascade' }),
		createdAt: ts('created_at').notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.categoryId] }),
		index('category_subscriptions_category_idx').on(t.categoryId)
	]
);

export const auditLog = pgTable(
	'audit_log',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
		action: text('action').notNull(),
		entity: text('entity').notNull(),
		entityId: integer('entity_id'),
		details: jsonb('details').$type<Record<string, unknown>>(),
		createdAt: ts('created_at').notNull().defaultNow()
	},
	(t) => [index('audit_log_created_idx').on(t.createdAt)]
);

/**
 * Outbox for announcements on the platform's social media pages. Rows are written in the same
 * transaction as the event and sent later by the scheduler, with retries.
 */
export const socialPosts = pgTable(
	'social_posts',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		initiativeId: integer('initiative_id').references(() => initiatives.id, { onDelete: 'set null' }),
		/** Event, topic and title: the same proposal is never announced twice, even if a scraper re-imports it. */
		dedupeKey: text('dedupe_key').notNull(),
		title: text('title').notNull(),
		event: text('event', { enum: ['proposal', 'ballot'] }).notNull(),
		network: text('network', { enum: ['linkedin', 'facebook'] }).notNull(),
		status: text('status', { enum: ['pending', 'sent', 'failed', 'skipped'] })
			.notNull()
			.default('pending'),
		attempts: integer('attempts').notNull().default(0),
		nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
		externalId: text('external_id'),
		error: text('error'),
		createdAt: ts('created_at').notNull().defaultNow(),
		sentAt: ts('sent_at')
	},
	(t) => [
		uniqueIndex('social_posts_uq').on(t.dedupeKey, t.network),
		index('social_posts_due_idx').on(t.status, t.nextAttemptAt)
	]
);

/** OAuth tokens of integrations (LinkedIn), encrypted; rotated automatically. */
export const integrationTokens = pgTable('integration_tokens', {
	provider: text('provider').primaryKey(),
	accessTokenEnc: text('access_token_enc'),
	refreshTokenEnc: text('refresh_token_enc'),
	accessExpiresAt: ts('access_expires_at'),
	refreshExpiresAt: ts('refresh_expires_at'),
	/** Hash of the token values last read from the environment, to notice when an operator replaces them. */
	envHash: text('env_hash'),
	lastRefreshAt: ts('last_refresh_at'),
	lastError: text('last_error'),
	updatedAt: ts('updated_at').notNull().defaultNow()
});

/**
 * A WPE account's linked Discord account (one each way). `syncedRoles` is what the scheduler last applied
 * on the WPE server ("member", "member,verified" or "" when disabled); it re-syncs whenever that differs.
 */
export const discordAccounts = pgTable('discord_accounts', {
	userId: integer('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	discordId: text('discord_id').notNull().unique(),
	discordUsername: text('discord_username').notNull(),
	linkedAt: ts('linked_at').notNull().defaultNow(),
	syncedRoles: text('synced_roles'),
	syncedAt: ts('synced_at'),
	syncAttempts: integer('sync_attempts').notNull().default(0),
	nextSyncAt: ts('next_sync_at'),
	syncError: text('sync_error')
});

/**
 * The Discord forum channel of a topic: one per topic, created by the bot unless a forum channel named like
 * the topic's slug already exists. `synced` is the slug, scope and description last applied to it.
 */
export const discordChannels = pgTable('discord_channels', {
	categoryId: integer('category_id')
		.primaryKey()
		.references(() => categories.id, { onDelete: 'cascade' }),
	channelId: text('channel_id'),
	synced: text('synced'),
	attempts: integer('attempts').notNull().default(0),
	nextAttemptAt: ts('next_attempt_at'),
	error: text('error'),
	updatedAt: ts('updated_at').notNull().defaultNow()
});

/**
 * The Discord forum post of an initiative. `announced` is the stage last posted there, or `locked` while the
 * initiative is hidden; the scheduler posts or locks whenever it differs from the initiative.
 */
export const discordThreads = pgTable('discord_threads', {
	initiativeId: integer('initiative_id')
		.primaryKey()
		.references(() => initiatives.id, { onDelete: 'cascade' }),
	threadId: text('thread_id'),
	announced: text('announced'),
	attempts: integer('attempts').notNull().default(0),
	nextAttemptAt: ts('next_attempt_at'),
	error: text('error'),
	createdAt: ts('created_at').notNull().defaultNow(),
	updatedAt: ts('updated_at').notNull().defaultNow()
});

export type User = typeof users.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Initiative = typeof initiatives.$inferSelect;
export type Voting = typeof votings.$inferSelect;
export type Delegation = typeof delegations.$inferSelect;
export type Comment = typeof comments.$inferSelect;
