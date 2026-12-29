import { redirect } from '@sveltejs/kit';
import { SESSION_COOKIE, invalidateSession } from '#lib/server/auth.js';
import { setFlash } from '#lib/server/flash.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
	const token = cookies.get(SESSION_COOKIE);
	if (token) await invalidateSession(token);
	cookies.delete(SESSION_COOKIE, { path: '/' });
	setFlash(cookies, { type: 'info', key: 'auth.loggedOut' });
	redirect(303, '/');
};
