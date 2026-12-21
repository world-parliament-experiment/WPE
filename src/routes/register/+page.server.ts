import { fail, redirect } from '@sveltejs/kit';
import { COUNTRY_CODES } from '#lib/countries.js';
import { sendVerificationMail } from '#lib/server/account.js';
import { cookieOptions, createSession, SESSION_COOKIE } from '#lib/server/auth.js';
import { setFlash } from '#lib/server/flash.js';
import { str } from '#lib/server/forms.js';
import { mailLogsOnly } from '#lib/server/integrations/mailer.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import { registerUser } from '#lib/server/users.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/dashboard');
	return { devMail: mailLogsOnly() };
};

export const actions: Actions = {
	default: async ({ request, cookies, locals, getClientAddress }) => {
		const form = await request.formData();
		const values = {
			username: str(form, 'username', 64),
			displayName: str(form, 'displayName', 120),
			email: str(form, 'email', 254),
			country: str(form, 'country', 2).toUpperCase()
		};
		const errors: Record<string, string> = {};
		if (form.get('oneHuman') !== 'on') errors.oneHuman = 'confirm';
		if (form.get('principles') !== 'on') errors.principles = 'confirm';
		if (form.get('terms') !== 'on') errors.terms = 'confirm';
		if (values.country && !(COUNTRY_CODES as readonly string[]).includes(values.country)) values.country = '';

		if (!rateLimit(`register:${getClientAddress()}`, 5, 60 * 60_000)) {
			return fail(429, { values, errors, rateLimited: true });
		}

		const result = await registerUser(
			{
				...values,
				password: (form.get('password') as string | null) ?? '',
				country: values.country || null,
				locale: locals.locale
			},
			{ validateOnly: Object.keys(errors).length > 0 }
		);
		if ('errors' in result && result.errors) Object.assign(errors, result.errors);
		if (Object.keys(errors).length || !result.user) return fail(400, { values, errors, rateLimited: false });

		await sendVerificationMail(result.user);
		const session = await createSession(result.user.id);
		cookies.set(SESSION_COOKIE, session.token, cookieOptions(session.expiresAt));
		setFlash(cookies, { type: 'success', key: 'auth.register.done' });
		redirect(303, '/dashboard');
	}
};
