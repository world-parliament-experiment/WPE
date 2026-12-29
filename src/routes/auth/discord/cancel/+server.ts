import { redirect } from '@sveltejs/kit';
import { clearPendingSignup } from '#lib/server/discordauth.js';
import type { RequestHandler } from './$types';

/** "Sign up with e-mail and password instead": forget the Discord profile from the first step. */
export const GET: RequestHandler = ({ cookies }) => {
	clearPendingSignup(cookies);
	redirect(303, '/register');
};
