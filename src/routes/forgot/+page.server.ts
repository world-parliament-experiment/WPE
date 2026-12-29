import { fail } from '@sveltejs/kit';
import { sendResetMail } from '#lib/server/account.js';
import { findUserByLogin } from '#lib/server/auth.js';
import { str } from '#lib/server/forms.js';
import { mailLogsOnly } from '#lib/server/integrations/mailer.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ devMail: mailLogsOnly() });

export const actions: Actions = {
	default: async ({ request, getClientAddress }) => {
		const email = str(await request.formData(), 'email', 254);
		if (!rateLimit(`forgot:${getClientAddress()}`, 5, 30 * 60_000))
			return fail(429, { rateLimited: true, sent: false });
		const user = email ? await findUserByLogin(email) : undefined;
		// Same response whether or not the account exists, to avoid account enumeration.
		if (user && !user.disabled && !user.isAi && user.email.toLowerCase() === email.toLowerCase()) {
			await sendResetMail(user);
		}
		return { sent: true, rateLimited: false };
	}
};
