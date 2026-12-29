import { fail, redirect } from '@sveltejs/kit';
import { COUNTRY_CODES } from '#lib/countries.js';
import { sendVerificationMail } from '#lib/server/account.js';
import { cookieOptions, createSession, SESSION_COOKIE } from '#lib/server/auth.js';
import {
	afterDiscordSignIn,
	clearPendingSignup,
	linkDiscord,
	pendingSignup,
	suggestUsername,
	userByDiscordId
} from '#lib/server/discordauth.js';
import { setFlash } from '#lib/server/flash.js';
import { str } from '#lib/server/forms.js';
import { discordLoginEnabled } from '#lib/server/integrations/discord.js';
import { mailLogsOnly } from '#lib/server/integrations/mailer.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import { registerUser } from '#lib/server/users.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, cookies }) => {
	if (locals.user) redirect(303, '/dashboard');
	// Second step of "Continue with Discord": the same form, prefilled and without a password.
	const pending = pendingSignup(cookies);
	return {
		devMail: mailLogsOnly(),
		discordLogin: discordLoginEnabled(),
		discord: pending && {
			name: pending.globalName || pending.username,
			username: await suggestUsername(pending.username),
			email: pending.email ?? ''
		}
	};
};

export const actions: Actions = {
	default: async ({ request, cookies, locals, getClientAddress }) => {
		const form = await request.formData();
		const discord = form.get('discord') === '1' ? pendingSignup(cookies) : null;
		if (form.get('discord') === '1' && !discord) {
			setFlash(cookies, { type: 'error', key: 'auth.discord.failed' });
			redirect(303, '/register');
		}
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
		if (discord && (await userByDiscordId(discord.id))) {
			// Created in another tab meanwhile: just sign in.
			clearPendingSignup(cookies);
			redirect(303, '/auth/discord');
		}

		// Discord vouches for the e-mail only if it is the address Discord verified. Voting additionally
		// requires the phone check, exactly as for every other account.
		const emailVerified = !!discord?.emailVerified && discord.email?.toLowerCase() === values.email.toLowerCase();
		const result = await registerUser(
			{
				...values,
				password: discord ? null : ((form.get('password') as string | null) ?? ''),
				country: values.country || null,
				locale: locals.locale
			},
			{ validateOnly: Object.keys(errors).length > 0, emailVerified }
		);
		if ('errors' in result && result.errors) Object.assign(errors, result.errors);
		if (Object.keys(errors).length || !result.user) return fail(400, { values, errors, rateLimited: false });

		if (discord) {
			await linkDiscord(result.user.id, discord);
			await afterDiscordSignIn(result.user.id, discord);
			clearPendingSignup(cookies);
		}
		if (!emailVerified) await sendVerificationMail(result.user);
		const session = await createSession(result.user.id);
		cookies.set(SESSION_COOKIE, session.token, cookieOptions(session.expiresAt));
		setFlash(cookies, { type: 'success', key: emailVerified ? 'auth.discord.done' : 'auth.register.done' });
		redirect(303, '/dashboard');
	}
};
