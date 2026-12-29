import { fail, redirect } from '@sveltejs/kit';
import { authenticate, cookieOptions, createSession, SESSION_COOKIE } from '#lib/server/auth.js';
import { safeNext, str } from '#lib/server/forms.js';
import { discordLoginEnabled } from '#lib/server/integrations/discord.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user) redirect(303, safeNext(url.searchParams.get('next')));
	return { next: url.searchParams.get('next') ?? '', discordLogin: discordLoginEnabled() };
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		const form = await request.formData();
		const login = str(form, 'login', 200);
		const password = str(form, 'password', 500);
		const next = safeNext(str(form, 'next'));

		if (
			!rateLimit(`login:${getClientAddress()}`, 10, 10 * 60_000) ||
			!rateLimit(`login:${login.toLowerCase()}`, 8, 10 * 60_000)
		) {
			return fail(429, { login, error: 'auth.rateLimited' as const });
		}
		const user = await authenticate(login, password);
		if (!user) return fail(400, { login, error: 'auth.login.invalid' as const });

		const session = await createSession(user.id);
		cookies.set(SESSION_COOKIE, session.token, cookieOptions(session.expiresAt));
		redirect(303, next);
	}
};
