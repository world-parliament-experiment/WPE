import { fail, redirect } from '@sveltejs/kit';
import { consumeToken, peekToken, SESSION_COOKIE } from '#lib/server/auth.js';
import { sendAccountDeletedMail } from '#lib/server/account.js';
import { setFlash } from '#lib/server/flash.js';
import { deleteAccount } from '#lib/server/users.js';
import type { Actions, PageServerLoad } from './$types';

/** Second step of deleting an account without password: the link from the confirmation e-mail. */
export const load: PageServerLoad = async ({ params }) => ({
	valid: !!(await peekToken(params.token, 'delete_account'))
});

export const actions: Actions = {
	default: async ({ request, params, cookies, locals }) => {
		const form = await request.formData();
		const userId = await consumeToken(params.token, 'delete_account');
		if (!userId) return fail(400, { error: 'auth.verify.invalid' as const });
		const contact = await deleteAccount(userId, { removeComments: form.get('removeComments') === 'on' });
		if (contact) await sendAccountDeletedMail(contact);
		if (locals.user?.id === userId) cookies.delete(SESSION_COOKIE, { path: '/' });
		setFlash(cookies, { type: 'info', key: 'settings.deleted' });
		redirect(303, '/');
	}
};
