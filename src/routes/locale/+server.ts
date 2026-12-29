import { redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { isLocale } from '#lib/i18n/index.js';
import { db } from '#lib/server/db/index.js';
import { users } from '#lib/server/db/schema.js';
import { safeNext } from '#lib/server/forms.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, cookies, locals }) => {
	const form = await request.formData();
	const locale = form.get('locale');
	if (isLocale(locale)) {
		cookies.set('wpe_locale', locale, { path: '/', httpOnly: false, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 });
		if (locals.user) await db.update(users).set({ locale }).where(eq(users.id, locals.user.id));
	}
	redirect(303, safeNext(form.get('next') as string | null, '/'));
};
