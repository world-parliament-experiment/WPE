import { error, redirect } from '@sveltejs/kit';
import { beginDiscordAuth } from '#lib/server/discordauth.js';
import { requireUser, safeNext } from '#lib/server/forms.js';
import { discordLoginEnabled } from '#lib/server/integrations/discord.js';
import type { RequestHandler } from './$types';

/** Start "Continue with Discord" (login/sign-up) or, with `?link=1`, connecting Discord in the settings. */
export const GET: RequestHandler = (event) => {
	if (!discordLoginEnabled()) error(404, 'error.notFound');
	const link = event.url.searchParams.get('link') === '1';
	if (link) requireUser(event);
	const next = link ? '/settings' : safeNext(event.url.searchParams.get('next'));
	redirect(302, beginDiscordAuth(event.cookies, { link, next }), { external: ['https://discord.com'] });
};
