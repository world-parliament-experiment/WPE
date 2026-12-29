import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { SESSION_COOKIE, cookieOptions, validateSession } from '#lib/server/auth.js';
import { dev } from '$app/env';
import { assertConfig, config } from '#lib/server/config.js';
import { closeDatabase, runMigrations } from '#lib/server/db/index.js';
import { startScheduler, stopScheduler } from '#lib/server/scheduler.js';
import { stagingGate } from '#lib/server/staging.js';
import { isLocale, negotiateLocale, textDirection } from '#lib/i18n/index.js';

export const init: ServerInit = async () => {
	assertConfig();
	await runMigrations();
	startScheduler();
};

export const handle: Handle = async ({ event, resolve }) => {
	// Forms only work on the tunnel URL (ORIGIN), and the visitor address comes from cloudflared.
	if (config.shareTunnel && !event.request.headers.has('cf-connecting-ip')) {
		return new Response(null, {
			status: 302,
			headers: { Location: config.publicUrl + event.url.pathname + event.url.search }
		});
	}
	const gate = await stagingGate(event, config.stagingPassword);
	if (gate) return gate;
	event.locals.user = null;
	const token = event.cookies.get(SESSION_COOKIE);
	if (token) {
		const session = await validateSession(token);
		if (session) {
			event.locals.user = session.user;
			event.cookies.set(SESSION_COOKIE, token, cookieOptions(session.expiresAt));
		} else {
			event.cookies.delete(SESSION_COOKIE, { path: '/' });
		}
	}

	const cookieLocale = event.cookies.get('wpe_locale');
	event.locals.locale = isLocale(cookieLocale)
		? cookieLocale
		: isLocale(event.locals.user?.locale)
			? event.locals.user.locale
			: negotiateLocale(event.request.headers.get('accept-language'));

	const response = await resolve(event, {
		transformPageChunk: ({ html }) =>
			html.replace('%wpe.lang%', event.locals.locale).replace('%wpe.dir%', textDirection(event.locals.locale))
	});
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
	if (event.locals.user) response.headers.set('Cache-Control', 'private, no-store');
	if (config.staging) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
	return response;
};

export const handleError: HandleServerError = ({ error, kind }) => {
	if (kind === 'unknown') console.error(error);
};

// Stop the scheduler and close the database cleanly (an interrupted PGlite write corrupts its data dir).
const shutdown = async () => {
	await stopScheduler();
	await closeDatabase();
};
const registry = globalThis as { __wpeShutdownHooked?: boolean };
if (!registry.__wpeShutdownHooked) {
	registry.__wpeShutdownHooked = true;
	if (dev) {
		for (const signal of ['SIGINT', 'SIGTERM'] as const) {
			process.once(signal, () => void shutdown().finally(() => process.exit(0)));
		}
	} else {
		// adapter-node emits this after in-flight requests have finished.
		process.on('sveltekit:shutdown', () => void shutdown());
	}
}
