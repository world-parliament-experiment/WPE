import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { sql } from 'drizzle-orm';
import { purgeExpired } from '../src/lib/server/auth.js';
import { config } from '../src/lib/server/config.js';
import { hashPassword } from '../src/lib/server/crypto.js';
import { closeDatabase, db, runMigrations } from '../src/lib/server/db/index.js';
import { categories, users } from '../src/lib/server/db/schema.js';
import { checkFacebookToken } from '../src/lib/server/integrations/facebook.js';
import { linkedInTokens, refreshLinkedIn } from '../src/lib/server/integrations/linkedin.js';
import { scrape } from '../src/lib/server/integrations/scraper.js';
import { sendSms } from '../src/lib/server/integrations/sms.js';
import { processSocialQueue, retryFailedPosts, socialStatus } from '../src/lib/server/integrations/social.js';
import { importLegacy } from '../src/lib/server/legacy/import.js';
import { normalizePhone } from '../src/lib/server/phone.js';
import { seed } from '../src/lib/server/seed.js';
import { subscribeDefaults, subscribeToNewCategory } from '../src/lib/server/subscriptions.js';
import { runLifecycle, tallyVoting } from '../src/lib/server/voting/service.js';
import { slugify } from '../src/lib/text.js';

const HELP = `World Parliament Experiment – maintenance CLI

Usage: npm run wpe -- <command> [options]

  migrate                                   Apply database migrations
  seed [--force]                            Load demo data into an empty database
  lifecycle                                 Open/count/close due votings (also runs in-app every minute)
  tally <votingId>                          Count a single voting now
  scrape <CC> <user> <category> [--delete] [--update]
                                            Import proposals via python/scrape_<CC>.py
  create-user <username> <email> <password> [--role=user|moderator|admin|superadmin] [--name=...]
  create-category <name> [--scope=global|supranational|national|regional|local] [--country=XX]
  purge                                     Remove expired sessions and tokens
  test-sms <+number>                        Send a test SMS through the configured SMS_TRANSPORT
  social status|refresh|send|retry|tokens   LinkedIn/Facebook posting: show tokens and queue, rotate the
                                            LinkedIn token now (replaces wpe:tokenrefresh --linkedin),
                                            send due posts, re-queue failed posts, or print the current
                                            LinkedIn tokens (to hand them to another app). Rotation and
                                            sending also run in-app while SOCIAL_POSTING_ENABLED=true.
  import-legacy <postgres-url> [--secret=…] [--tz=Europe/Berlin] [--fresh]
                                            Copy users, topics, initiatives, votings, delegations and
                                            comments from the old Symfony database into this (empty) one.
                                            --fresh copies only users and topics (start from scratch).
                                            --secret defaults to the LEGACY_USER_ENCRYPT_SECRET env variable.
`;

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		delete: { type: 'boolean' },
		update: { type: 'boolean' },
		force: { type: 'boolean' },
		role: { type: 'string' },
		name: { type: 'string' },
		scope: { type: 'string' },
		country: { type: 'string' },
		secret: { type: 'string' },
		tz: { type: 'string' },
		fresh: { type: 'boolean' },
		help: { type: 'boolean', short: 'h' }
	}
});

const [command, ...args] = positionals;

async function main() {
	switch (command) {
		case 'migrate':
			await runMigrations();
			console.info('Migrations applied.');
			break;
		case 'seed':
			if (config.isProd && !values.force)
				throw new Error('Refusing to seed demo accounts in production (use --force).');
			await runMigrations();
			await seed();
			break;
		case 'lifecycle':
			console.info(await runLifecycle());
			break;
		case 'tally':
			console.info(await tallyVoting(Number(args[0])));
			break;
		case 'scrape': {
			const [country, username, category] = args;
			if (!country || !username || !category) throw new Error('Usage: scrape <CC> <user> <category>');
			console.info(await scrape({ country, username, category, delete: values.delete, update: values.update }));
			break;
		}
		case 'create-user': {
			const [username, email, password] = args;
			if (!username || !email || !password) throw new Error('Usage: create-user <username> <email> <password>');
			const role = (values.role ?? 'user') as (typeof users.role.enumValues)[number];
			if (!users.role.enumValues.includes(role)) throw new Error(`Invalid role: ${role}`);
			const [user] = await db
				.insert(users)
				.values({
					username,
					email,
					displayName: values.name ?? username,
					passwordHash: await hashPassword(password),
					role,
					emailVerifiedAt: new Date(),
					phoneVerifiedAt: new Date()
				})
				.returning({ id: users.id });
			await subscribeDefaults(user.id, null);
			console.info(`Created user #${user.id} (${role}).`);
			break;
		}
		case 'create-category': {
			const [name] = args;
			if (!name) throw new Error('Usage: create-category <name>');
			const scope = (values.scope ?? 'global') as (typeof categories.scope.enumValues)[number];
			if (!categories.scope.enumValues.includes(scope)) throw new Error(`Invalid scope: ${scope}`);
			const [existing] = await db
				.select()
				.from(categories)
				.where(sql`lower(${categories.name}) = lower(${name})`);
			if (existing) throw new Error('Category exists.');
			const [created] = await db
				.insert(categories)
				.values({ name, slug: slugify(name), scope, countryCode: values.country ?? null })
				.returning({ id: categories.id });
			await subscribeToNewCategory(created.id);
			console.info(`Created category "${name}".`);
			break;
		}
		case 'import-legacy': {
			const [url] = args;
			const secret = values.secret ?? process.env.LEGACY_USER_ENCRYPT_SECRET;
			if (!url || !secret) throw new Error('Usage: import-legacy <postgres-url> --secret=<legacy USER_ENCRYPT_SECRET>');
			const legacy = postgres(url, {
				max: 1,
				// Keep legacy `timestamp without time zone` values as text; the importer applies --tz.
				types: { legacyTimestamp: { to: 1114, from: [1114], serialize: (x: string) => x, parse: (x: string) => x } }
			});
			try {
				await runMigrations();
				const report = await importLegacy({
					source: (query) => legacy.unsafe(query) as unknown as Promise<Record<string, unknown>[]>,
					secret,
					timeZone: values.tz ?? 'UTC',
					fresh: values.fresh
				});
				for (const warning of report.warnings) console.warn(`⚠ ${warning}`);
				const { warnings, ...summary } = report;
				console.info(summary, `\n${warnings.length} warning(s).`);
			} finally {
				await legacy.end();
			}
			break;
		}
		case 'test-sms': {
			const e164 = normalizePhone(args[0] ?? '');
			if (!e164) throw new Error('Usage: test-sms <+number in international format>');
			await sendSms(e164, 'World Parliament Experiment: SMS delivery works.');
			console.info(`Sent via "${config.sms.transport}" to ${e164}.`);
			break;
		}
		case 'social': {
			const sub = args[0] ?? 'status';
			if (sub === 'refresh') {
				const result = await refreshLinkedIn({ force: true });
				console.info('LinkedIn:', result);
				if (result.status !== 'refreshed') process.exitCode = 1;
			} else if (sub === 'tokens') {
				const tokens = await linkedInTokens();
				if (!tokens) throw new Error('No LinkedIn tokens stored.');
				console.info(`LKIN_ACCESS_TOKEN=${tokens.accessToken ?? ''}`);
				console.info(`LKIN_REFRESH_TOKEN=${tokens.refreshToken ?? ''}`);
				console.info(`# access token valid until ${tokens.accessExpiresAt?.toISOString() ?? 'unknown'}`);
				console.info(`# refresh token valid until ${tokens.refreshExpiresAt?.toISOString() ?? 'unknown'}`);
			} else if (sub === 'send') {
				console.info(await processSocialQueue());
			} else if (sub === 'retry') {
				console.info(`${await retryFailedPosts()} failed post(s) queued again.`);
			} else if (sub === 'status') {
				const status = await socialStatus();
				const fb = status.facebook.configured ? await checkFacebookToken() : 'not configured';
				console.info('Posting enabled:', status.enabled);
				console.info('LinkedIn:', status.linkedin);
				console.info('Facebook:', status.facebook, fb);
				console.info('Queue:', status.counts);
				for (const p of status.recent.slice(0, 10)) {
					console.info(
						`  #${p.id} ${p.network} ${p.event} ${p.status} (${p.attempts}) ${p.title}${p.error ? ` – ${p.error}` : ''}`
					);
				}
			} else {
				throw new Error('Usage: social status|refresh|send|retry|tokens');
			}
			break;
		}
		case 'purge':
			await purgeExpired();
			console.info('Expired sessions and tokens removed.');
			break;
		default:
			console.info(HELP);
			if (command && !values.help) process.exitCode = 1;
	}
}

main()
	.catch((err) => {
		console.error(err instanceof Error ? err.message : err);
		process.exitCode = 1;
	})
	.finally(() => closeDatabase());
