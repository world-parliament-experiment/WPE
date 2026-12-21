import { redirect } from '@sveltejs/kit';
import { markVerified } from '#lib/server/account.js';
import { consumeToken } from '#lib/server/auth.js';
import { config } from '#lib/server/config.js';
import { setFlash } from '#lib/server/flash.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, cookies, locals }) => {
	const userId = await consumeToken(params.token, 'verify_email');
	if (!userId) {
		setFlash(cookies, { type: 'error', key: 'auth.verify.invalid' });
	} else {
		await markVerified(userId);
		setFlash(cookies, { type: 'success', key: 'auth.verify.ok' });
		// Continue straight with the second step of becoming an eligible voter.
		if (locals.user?.id === userId && config.phone.required && !locals.user.phoneVerifiedAt) {
			redirect(303, '/verify/phone');
		}
	}
	redirect(303, locals.user ? '/dashboard' : '/login');
};
