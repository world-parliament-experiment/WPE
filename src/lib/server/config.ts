import { existsSync } from 'node:fs';

// Load .env for CLI scripts and tests. SvelteKit loads it for the app itself.
if (!process.env.WPE_ENV_LOADED && existsSync('.env')) {
	try {
		process.loadEnvFile('.env');
	} catch {
		// ignore malformed .env – explicit environment variables still apply
	}
	process.env.WPE_ENV_LOADED = '1';
}

const env = process.env;
const isProd = env.NODE_ENV === 'production';
/** A test copy (e.g. beta.digitalrepublic.world): marked as such, not indexed, never touches the live social accounts. */
const isStaging = env.STAGING === 'true';
/** Social media credentials; ignored on staging, where token rotation would lock out the live site. */
const live = (name: string) => (isStaging ? '' : env[name] || '');
// A real PostgreSQL server means real data, even when the CLI runs without NODE_ENV=production.
const requireSecrets = isProd || /^postgres(ql)?:/.test(env.DATABASE_URL ?? '');

function secret(name: string, devFallback: string): string {
	const value = env[name];
	if (value && value.length >= 32) return value;
	if (requireSecrets) {
		throw new Error(`${name} must be set to a random string of at least 32 characters in production`);
	}
	return devFallback;
}

function num(name: string, fallback: number): number {
	const raw = env[name];
	if (raw === undefined || raw === '') return fallback;
	const parsed = Number(raw);
	if (!Number.isFinite(parsed)) throw new Error(`${name} must be a number`);
	return parsed;
}

export const config = {
	isProd,
	staging: isStaging,
	/** Optional shared password (password page + cookie) for a test copy without a protecting web server, e.g. `npm run share`. */
	stagingPassword: env.STAGING_PASSWORD || '',
	/** Set by `npm run share`: visits that bypass the Cloudflare tunnel (e.g. localhost) are sent to the tunnel URL. */
	shareTunnel: env.SHARE_TUNNEL === 'true',
	/** `postgres://…` for PostgreSQL, `pglite://<dir>` or `memory://` for embedded PGlite. */
	databaseUrl: env.DATABASE_URL || 'pglite://./data/pglite',
	publicUrl: (env.PUBLIC_URL || env.ORIGIN || 'http://localhost:5173').replace(/\/$/, ''),

	// Secrets are read lazily so `vite build` can analyse server modules without them.
	/** HMAC key linking a voter to their secret ballot while a voting is open. */
	get ballotPepper(): string {
		return secret('BALLOT_PEPPER', 'dev-only-ballot-pepper-change-me-0000000000');
	},
	/** AES-256-GCM key for secret ballot choices and personal data at rest. */
	get encryptionKey(): string {
		return secret('ENCRYPTION_KEY', 'dev-only-encryption-key-change-me-00000000000');
	},

	voting: {
		quorum: num('VOTING_QUORUM', 0.02),
		supportDays: num('VOTING_SUPPORT_DAYS', 180),
		ballotDays: num('VOTING_BALLOT_DAYS', 7),
		/** How often interim support counts are refreshed. */
		recountMinutes: num('VOTING_RECOUNT_MINUTES', 10)
	},

	scheduler: {
		enabled: env.SCHEDULER_ENABLED !== 'false',
		intervalSeconds: num('SCHEDULER_INTERVAL_SECONDS', 60)
	},

	mail: {
		transport: env.MAIL_TRANSPORT || 'log',
		from: env.MAIL_FROM || 'World Parliament Experiment <noreply@world-parliament.org>'
	},

	phone: {
		/** `required`: only people with a verified mobile number are eligible voters. */
		required: env.PHONE_VERIFICATION !== 'off',
		/** Upper bound of verification SMS per day for the whole platform (cost protection). */
		dailyLimit: num('SMS_DAILY_LIMIT', 500)
	},

	sms: {
		/** `log` prints codes to the server log; `twilio` sends them via Twilio Programmable Messaging. */
		transport: env.SMS_TRANSPORT || 'log',
		twilioAccountSid: env.TWILIO_ACCOUNT_SID || '',
		twilioAuthToken: env.TWILIO_AUTH_TOKEN || '',
		/** Sender phone number (E.164), alphanumeric sender ID or Messaging Service SID (`MG…`). */
		twilioFrom: env.TWILIO_FROM || ''
	},

	ai: {
		provider: env.AI_PROVIDER || 'none',
		/** Same key as the legacy app (GEMINI_API_KEY); used by the proposal drafting assistant. */
		geminiApiKey: env.GEMINI_API_KEY || '',
		/** The legacy app used gemini-2.5-flash. */
		geminiModel: env.GEMINI_MODEL || 'gemini-2.5-flash'
	},

	social: {
		/** Announce new global proposals and ballots on LinkedIn and Facebook. */
		enabled: !isStaging && env.SOCIAL_POSTING_ENABLED === 'true',
		linkedin: {
			organization: live('LKIN_ORGANIZATION'),
			accessToken: live('LKIN_ACCESS_TOKEN'),
			refreshToken: live('LKIN_REFRESH_TOKEN'),
			clientId: live('LKIN_CLIENT_ID'),
			clientSecret: live('LKIN_CLIENT_SECRET'),
			/** Versions are supported for one year: https://learn.microsoft.com/linkedin/marketing/versioning */
			apiVersion: env.LKIN_API_VERSION || '202611',
			/** Scopes requested by "Reconnect LinkedIn" in the admin area. */
			scopes: env.LKIN_SCOPES || 'w_organization_social'
		},
		facebook: {
			pageId: live('FB_PAGE_ID'),
			pageToken: live('FB_PAGE_TOKEN'),
			appId: live('FB_APP'),
			appSecret: live('FB_SECRET'),
			/** Pinned: unversioned calls follow the Facebook app's default version, which Meta retires. */
			graphVersion: env.FB_GRAPH_VERSION || 'v25.0'
		}
	},

	pythonBin: env.PYTHON_BIN || 'python3',

	/** Sign in with Discord and the WPE Discord server (see deploy/DISCORD.md). Use a separate test server on staging. */
	discord: {
		/** OAuth2 app (Developer Portal › OAuth2); enables "Continue with Discord". */
		clientId: env.DISCORD_CLIENT_ID || '',
		clientSecret: env.DISCORD_CLIENT_SECRET || '',
		/**
		 * Bot of the same app. It keeps one forum channel per topic (creating missing ones), opens a post
		 * per proposal there and assigns the roles; see deploy/DISCORD.md for its permissions.
		 */
		botToken: env.DISCORD_BOT_TOKEN || '',
		guildId: env.DISCORD_GUILD_ID || '',
		/** Given to everyone who signs in with Discord, and once they may vote. */
		memberRoleId: env.DISCORD_MEMBER_ROLE_ID || '',
		verifiedRoleId: env.DISCORD_VERIFIED_ROLE_ID || '',
		/** Public invite link, for people who left the server or haven't signed in with Discord. */
		inviteUrl: env.DISCORD_INVITE_URL || ''
	}
};

/** Fail at server start, not on the first vote, if production secrets are missing. */
export function assertConfig() {
	void config.ballotPepper;
	void config.encryptionKey;
	const { sms } = config;
	if (sms.transport === 'twilio' && !(sms.twilioAccountSid && sms.twilioAuthToken && sms.twilioFrom)) {
		throw new Error('SMS_TRANSPORT=twilio needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM');
	}
	if (isStaging && Object.keys(env).some((k) => /^(LKIN|FB)_/.test(k) && env[k] && !/VERSION|SCOPES/.test(k))) {
		console.warn('[config] STAGING=true: LinkedIn/Facebook settings are ignored on a test site.');
	}
	if (isProd && config.phone.required && sms.transport === 'log') {
		console.warn('[config] PHONE_VERIFICATION is required but SMS_TRANSPORT=log: codes only appear in the server log.');
	}
}

export type Config = typeof config;
