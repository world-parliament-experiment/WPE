import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { and, count, desc, eq, lte, sql } from 'drizzle-orm';
import { excerpt } from '../../text.js';
import { config } from '../config.js';
import { sha256 } from '../crypto.js';
import { db, type Database } from '../db/index.js';
import { categories, initiatives, socialPosts } from '../db/schema.js';
import type { Tx } from '../voting/service.js';
import { postToFacebook } from './facebook.js';
import { linkedInTokens, linkedInVersionSunset, postToLinkedIn, refreshLinkedIn } from './linkedin.js';

/**
 * Announcements of new global proposals and ballots on LinkedIn and Facebook (legacy SocialmediaPoster).
 * Events are written to the `social_posts` outbox inside the voting transaction; the scheduler sends
 * them a moment later, retries failures and keeps the LinkedIn token fresh.
 */

export type SocialEvent = (typeof socialPosts.event.enumValues)[number];
export type Network = (typeof socialPosts.network.enumValues)[number];

// Same wording as the legacy app; global topics are discussed in English.
const MESSAGES: Record<SocialEvent, string> = {
	proposal:
		'A new proposal has been published at the World Parliament Experiment. Join the discussion to make your voice as a Global Citizen heard!',
	ballot:
		'Voting has started at the World Parliament Experiment. Make sure to exercise your voting right as a Global Citizen!'
};

const MAX_ATTEMPTS = 5;
const PER_NETWORK_PER_RUN = 2;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export function configuredNetworks(): Network[] {
	const { linkedin, facebook } = config.social;
	const networks: Network[] = [];
	if (linkedin.organization) networks.push('linkedin');
	if (facebook.pageId && facebook.pageToken) networks.push('facebook');
	return networks;
}

/** Queue announcements for a global initiative. Call inside the transaction that publishes it. */
export async function queueSocialPosts(conn: Database | Tx, initiativeId: number, event: SocialEvent) {
	if (!config.social.enabled) return;
	const networks = configuredNetworks();
	if (!networks.length) return;
	const [row] = await conn
		.select({
			title: initiatives.title,
			hidden: initiatives.hidden,
			categoryId: categories.id,
			scope: categories.scope
		})
		.from(initiatives)
		.innerJoin(categories, eq(categories.id, initiatives.categoryId))
		.where(eq(initiatives.id, initiativeId));
	if (!row || row.hidden || row.scope !== 'global') return;
	const dedupeKey = `${event}:${row.categoryId}:${sha256(row.title.trim().toLowerCase())}`;
	await conn
		.insert(socialPosts)
		.values(networks.map((network) => ({ initiativeId, dedupeKey, title: row.title, event, network })))
		.onConflictDoNothing();
}

function shareImage(): string | null {
	const candidates = ['static/images/og-image.jpg', 'build/client/images/og-image.jpg'].map((p) => resolve(p));
	return candidates.find((p) => existsSync(p)) ?? null;
}

async function send(post: typeof socialPosts.$inferSelect): Promise<{ skipped: string } | { externalId: string }> {
	if (!post.initiativeId) return { skipped: 'initiative deleted' };
	const [initiative] = await db
		.select({
			slug: initiatives.slug,
			title: initiatives.title,
			summary: initiatives.summary,
			hidden: initiatives.hidden
		})
		.from(initiatives)
		.where(eq(initiatives.id, post.initiativeId));
	if (!initiative || initiative.hidden) return { skipped: 'initiative hidden or deleted' };

	const url = `${config.publicUrl}/initiatives/${initiative.slug}`;
	const text = MESSAGES[post.event];
	if (post.network === 'linkedin') {
		const externalId = await postToLinkedIn({
			text,
			url,
			title: initiative.title,
			description: initiative.summary ? excerpt(initiative.summary, 250) : undefined,
			imagePath: shareImage()
		});
		return { externalId };
	}
	return { externalId: await postToFacebook({ message: `${text}\n${initiative.title}\n${url}`, link: url }) };
}

/** Send due posts. Safe to run concurrently: each row is claimed before it is sent. */
export async function processSocialQueue(now = new Date()) {
	const report = { sent: 0, failed: 0, skipped: 0 };
	if (!config.social.enabled) return report;
	const due = await db
		.select({ id: socialPosts.id, network: socialPosts.network })
		.from(socialPosts)
		.where(and(eq(socialPosts.status, 'pending'), lte(socialPosts.nextAttemptAt, now)))
		.orderBy(socialPosts.id)
		.limit(20);
	const perNetwork = new Map<Network, number>();
	for (const { id, network } of due) {
		// Spread a backlog (e.g. a scraper run) over several minutes instead of flooding the page.
		if ((perNetwork.get(network) ?? 0) >= PER_NETWORK_PER_RUN) continue;
		perNetwork.set(network, (perNetwork.get(network) ?? 0) + 1);

		// The claim also covers crashes: an unfinished attempt becomes due again after 15 minutes.
		const [post] = await db
			.update(socialPosts)
			.set({ attempts: sql`${socialPosts.attempts} + 1`, nextAttemptAt: new Date(now.getTime() + 15 * MINUTE) })
			.where(and(eq(socialPosts.id, id), eq(socialPosts.status, 'pending'), lte(socialPosts.nextAttemptAt, now)))
			.returning();
		if (!post) continue;
		try {
			const result = await send(post);
			if ('skipped' in result) {
				await db.update(socialPosts).set({ status: 'skipped', error: result.skipped }).where(eq(socialPosts.id, id));
				report.skipped++;
			} else {
				await db
					.update(socialPosts)
					.set({ status: 'sent', externalId: result.externalId || null, error: null, sentAt: new Date() })
					.where(eq(socialPosts.id, id));
				report.sent++;
			}
		} catch (err) {
			const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
			const final = post.attempts >= MAX_ATTEMPTS;
			console.error(`[social] ${post.network} post #${id} failed (attempt ${post.attempts}):`, message);
			await db
				.update(socialPosts)
				.set({
					status: final ? 'failed' : 'pending',
					error: message,
					// 5 min, 15 min, 45 min, 2¼ h
					nextAttemptAt: new Date(now.getTime() + 5 * MINUTE * 3 ** (post.attempts - 1))
				})
				.where(eq(socialPosts.id, id));
			report.failed++;
		}
	}
	return report;
}

let lastTokenCheck = 0;
let lastWarning = 0;

/**
 * Scheduler hook: send due posts and keep the LinkedIn token alive (checked hourly). Nothing happens
 * while posting is disabled, so a copy running next to another app with the same LinkedIn account
 * never rotates its token. `wpe social refresh` still rotates by hand.
 */
export async function maintainSocial(now = new Date()) {
	if (!config.social.enabled) return;
	const report = await processSocialQueue(now);
	if (report.sent || report.failed) console.info('[social]', report);

	const { linkedin } = config.social;
	if (now.getTime() - lastTokenCheck < 60 * MINUTE || !(linkedin.organization || linkedin.refreshToken)) return;
	lastTokenCheck = now.getTime();
	const result = await refreshLinkedIn({ now });
	if (result.status === 'refreshed') console.info('[social] LinkedIn token refreshed, valid until', result.expiresAt);
	if (result.status === 'failed') console.error('[social] LinkedIn token refresh failed:', result.message);

	if (now.getTime() - lastWarning < DAY) return;
	const tokens = await linkedInTokens();
	const soon = new Date(now.getTime() + 30 * DAY);
	const sunset = linkedInVersionSunset();
	const warnings = [
		tokens?.refreshExpiresAt && tokens.refreshExpiresAt < soon
			? `LinkedIn must be reconnected before ${tokens.refreshExpiresAt.toISOString().slice(0, 10)} (Admin › Social media).`
			: null,
		sunset && sunset < soon
			? `LKIN_API_VERSION=${linkedin.apiVersion} is switched off by LinkedIn on ${sunset.toISOString().slice(0, 10)}; set a newer version.`
			: null
	].filter(Boolean);
	if (warnings.length) {
		lastWarning = now.getTime();
		for (const w of warnings) console.warn(`[social] ${w}`);
	}
}

/** Everything the admin page and `wpe social status` show. */
export async function socialStatus() {
	const { linkedin, facebook } = config.social;
	const [tokens, counts, recent] = await Promise.all([
		linkedInTokens(),
		db.select({ status: socialPosts.status, n: count() }).from(socialPosts).groupBy(socialPosts.status),
		db
			.select({
				id: socialPosts.id,
				slug: initiatives.slug,
				title: socialPosts.title,
				event: socialPosts.event,
				network: socialPosts.network,
				status: socialPosts.status,
				attempts: socialPosts.attempts,
				error: socialPosts.error,
				externalId: socialPosts.externalId,
				createdAt: socialPosts.createdAt,
				sentAt: socialPosts.sentAt
			})
			.from(socialPosts)
			.leftJoin(initiatives, eq(initiatives.id, socialPosts.initiativeId))
			.orderBy(desc(socialPosts.id))
			.limit(30)
	]);
	return {
		enabled: config.social.enabled,
		linkedin: {
			configured: !!linkedin.organization,
			organization: linkedin.organization,
			connected: !!tokens?.accessToken,
			canRefresh: !!(tokens?.refreshToken && linkedin.clientId && linkedin.clientSecret),
			canReconnect: !!(linkedin.clientId && linkedin.clientSecret),
			accessExpiresAt: tokens?.accessExpiresAt ?? null,
			refreshExpiresAt: tokens?.refreshExpiresAt ?? null,
			lastRefreshAt: tokens?.lastRefreshAt ?? null,
			lastError: tokens?.lastError ?? null,
			apiVersion: linkedin.apiVersion,
			apiVersionSunset: linkedInVersionSunset()
		},
		facebook: {
			configured: !!(facebook.pageId && facebook.pageToken),
			pageId: facebook.pageId,
			graphVersion: facebook.graphVersion
		},
		counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Partial<Record<string, number>>,
		recent
	};
}

/** Put failed posts back into the queue (e.g. after reconnecting LinkedIn). */
export async function retryFailedPosts() {
	const rows = await db
		.update(socialPosts)
		.set({ status: 'pending', attempts: 0, nextAttemptAt: new Date(), error: null })
		.where(eq(socialPosts.status, 'failed'))
		.returning({ id: socialPosts.id });
	return rows.length;
}
