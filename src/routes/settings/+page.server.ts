import { fail, redirect } from '@sveltejs/kit';
import { COUNTRY_CODES } from '#lib/countries.js';
import { isLocale } from '#lib/i18n/index.js';
import { sendAccountDeletedMail, sendDeleteConfirmationMail } from '#lib/server/account.js';
import { cookieOptions, createSession, invalidateUserSessions, SESSION_COOKIE } from '#lib/server/auth.js';
import { setFlash } from '#lib/server/flash.js';
import { requireUser, str } from '#lib/server/forms.js';
import { config } from '#lib/server/config.js';
import { discordLinkOf, unlinkDiscord } from '#lib/server/discordauth.js';
import { discordLoginEnabled } from '#lib/server/integrations/discord.js';
import { phoneStatus } from '#lib/server/phone.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import {
	changePassword,
	checkPassword,
	deleteAccount,
	getSettings,
	updateProfile,
	userHasPassword
} from '#lib/server/users.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const [settings, phone, discord] = await Promise.all([
		getSettings(user.id),
		phoneStatus(user.id),
		discordLinkOf(user.id)
	]);
	return {
		settings,
		phone,
		hasPassword: await userHasPassword(user.id),
		discord: {
			enabled: discordLoginEnabled(),
			username: discord?.username ?? null,
			inviteUrl: config.discord.inviteUrl
		}
	};
};

export const actions: Actions = {
	profile: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		const country = str(form, 'country', 2).toUpperCase();
		const locale = str(form, 'locale', 5);
		const values = {
			displayName: str(form, 'displayName', 200),
			bio: str(form, 'bio', 2000),
			country: (COUNTRY_CODES as readonly string[]).includes(country) ? country : null,
			city: str(form, 'city', 80) || null,
			locale: isLocale(locale) ? locale : user.locale
		};
		if (values.displayName.length < 2 || values.displayName.length > 60) {
			return fail(400, { profile: { values, error: 'error.invalid_name' } });
		}
		if (values.bio.length > 1000) return fail(400, { profile: { values, error: 'error.too_long' } });
		await updateProfile(user.id, values);
		event.cookies.set('wpe_locale', values.locale, {
			path: '/',
			httpOnly: false,
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 365
		});
		setFlash(event.cookies, { type: 'success', key: 'settings.saved' });
		return { profile: { ok: true } };
	},
	password: async (event) => {
		const user = requireUser(event);
		if (!rateLimit(`password:${user.id}`, 5, 15 * 60_000))
			return fail(429, { password: { error: 'auth.rateLimited' } });
		const form = await event.request.formData();
		const problem = await changePassword(user.id, str(form, 'current', 200), str(form, 'next', 200));
		if (problem) return fail(400, { password: { error: `error.${problem}` } });
		await invalidateUserSessions(user.id);
		const session = await createSession(user.id);
		event.cookies.set(SESSION_COOKIE, session.token, cookieOptions(session.expiresAt));
		setFlash(event.cookies, { type: 'success', key: 'settings.passwordChanged' });
		return { password: { ok: true } };
	},
	discordUnlink: async (event) => {
		const user = requireUser(event);
		// Without a password, unlinking would leave no way to sign in.
		if (!(await userHasPassword(user.id))) return fail(400, { discord: { error: 'settings.discord.needPassword' } });
		await unlinkDiscord(user.id);
		setFlash(event.cookies, { type: 'success', key: 'settings.discord.unlinked' });
		return { discord: { ok: true } };
	},
	/** Accounts with a password confirm the deletion with it. */
	delete: async (event) => {
		const user = requireUser(event);
		if (!rateLimit(`delete:${user.id}`, 5, 15 * 60_000)) return fail(429, { delete: { error: 'auth.rateLimited' } });
		const form = await event.request.formData();
		if (!(await checkPassword(user.id, str(form, 'password', 500)))) {
			return fail(400, { delete: { error: 'error.wrong_password' } });
		}
		const contact = await deleteAccount(user.id, { removeComments: form.get('removeComments') === 'on' });
		if (contact) await sendAccountDeletedMail(contact);
		event.cookies.delete(SESSION_COOKIE, { path: '/' });
		setFlash(event.cookies, { type: 'info', key: 'settings.deleted' });
		redirect(303, '/');
	},
	/** Accounts without a password (created with Discord) confirm through a link sent by e-mail. */
	deleteRequest: async (event) => {
		const user = requireUser(event);
		if (!rateLimit(`delete-mail:${user.id}`, 3, 60 * 60_000))
			return fail(429, { delete: { error: 'auth.rateLimited' } });
		await sendDeleteConfirmationMail(user);
		return { delete: { mailSent: true } };
	}
};
