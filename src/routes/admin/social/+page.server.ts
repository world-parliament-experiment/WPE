import { fail, redirect } from '@sveltejs/kit';
import { audit } from '#lib/server/admin.js';
import { config } from '#lib/server/config.js';
import { randomToken } from '#lib/server/crypto.js';
import { setFlash } from '#lib/server/flash.js';
import { requireRole } from '#lib/server/forms.js';
import { discordCallbackUrl, discordStatus } from '#lib/server/integrations/discord.js';
import { checkFacebookToken } from '#lib/server/integrations/facebook.js';
import {
	LINKEDIN_STATE_COOKIE,
	linkedInAuthorizeUrl,
	linkedInCallbackUrl,
	refreshLinkedIn
} from '#lib/server/integrations/linkedin.js';
import { processSocialQueue, retryFailedPosts, socialStatus } from '#lib/server/integrations/social.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireRole(event, 'superadmin');
	const [status, discord] = await Promise.all([socialStatus(), discordStatus()]);
	return { status, callbackUrl: linkedInCallbackUrl(), discord, discordCallbackUrl: discordCallbackUrl() };
};

export const actions: Actions = {
	refresh: async (event) => {
		const user = requireRole(event, 'superadmin');
		const result = await refreshLinkedIn({ force: true });
		if (result.status === 'failed' || result.status === 'unconfigured') {
			return fail(400, { error: result.message });
		}
		await audit(user.id, 'social.linkedin_refreshed', 'integration', null);
		setFlash(event.cookies, { type: 'success', key: 'admin.social.refreshed' });
		return { ok: true };
	},

	connect: async (event) => {
		requireRole(event, 'superadmin');
		const state = randomToken(24);
		event.cookies.set(LINKEDIN_STATE_COOKIE, state, {
			path: '/admin/social',
			httpOnly: true,
			sameSite: 'lax',
			secure: config.isProd,
			maxAge: 600
		});
		redirect(303, linkedInAuthorizeUrl(state, linkedInCallbackUrl()), { external: ['https://www.linkedin.com'] });
	},

	facebook: async (event) => {
		requireRole(event, 'superadmin');
		return { facebook: await checkFacebookToken() };
	},

	send: async (event) => {
		requireRole(event, 'superadmin');
		const report = await processSocialQueue();
		setFlash(event.cookies, { type: 'info', key: 'admin.social.processed', params: report });
		return { ok: true };
	},

	retry: async (event) => {
		const user = requireRole(event, 'superadmin');
		const count = await retryFailedPosts();
		await audit(user.id, 'social.retry', 'integration', null, { count });
		setFlash(event.cookies, { type: 'success', key: 'admin.social.retried', params: { count } });
		return { ok: true };
	}
};
