import { fail, redirect } from '@sveltejs/kit';
import { setFlash } from '#lib/server/flash.js';
import { requireUser, safeNext, str } from '#lib/server/forms.js';
import {
	callingCodes,
	cancelPhoneVerification,
	confirmPhoneVerification,
	normalizePhone,
	pendingNumber,
	phoneStatus,
	startPhoneVerification
} from '#lib/server/phone.js';
import { getSettings } from '#lib/server/users.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const [status, settings] = await Promise.all([phoneStatus(user.id), getSettings(user.id)]);
	return {
		status,
		countries: callingCodes(),
		defaultCountry: settings?.country ?? null,
		next: safeNext(event.url.searchParams.get('next'))
	};
};

export const actions: Actions = {
	send: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		const country = str(form, 'country', 2).toUpperCase();
		const number = str(form, 'number', 40);
		const e164 = normalizePhone(number, country);
		if (!e164) return fail(400, { send: { country, number, error: 'phone.error.invalid' as const } });
		const problem = await startPhoneVerification({
			userId: user.id,
			e164,
			locale: event.locals.locale,
			ip: event.getClientAddress()
		});
		if (problem) return fail(400, { send: { country, number, error: `phone.error.${problem}` as const } });
		return { sent: true };
	},

	verify: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		const problem = await confirmPhoneVerification(user.id, str(form, 'code', 20));
		if (problem) return fail(400, { verify: { error: `phone.error.${problem}` as const } });
		setFlash(event.cookies, { type: 'success', key: 'phone.ok' });
		redirect(303, safeNext(str(form, 'next', 500)));
	},

	resend: async (event) => {
		const user = requireUser(event);
		const e164 = await pendingNumber(user.id);
		if (!e164) return fail(400, { verify: { error: 'phone.error.code' as const } });
		const problem = await startPhoneVerification({
			userId: user.id,
			e164,
			locale: event.locals.locale,
			ip: event.getClientAddress()
		});
		if (problem) return fail(400, { verify: { error: `phone.error.${problem}` as const } });
		return { sent: true };
	},

	cancel: async (event) => {
		const user = requireUser(event);
		await cancelPhoneVerification(user.id);
		return { cancelled: true };
	}
};
