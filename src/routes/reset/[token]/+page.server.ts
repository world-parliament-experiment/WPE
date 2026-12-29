import { fail, redirect } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { consumeToken, invalidateUserSessions } from '#lib/server/auth.js';
import { hashPassword } from '#lib/server/crypto.js';
import { db } from '#lib/server/db/index.js';
import { users } from '#lib/server/db/schema.js';
import { setFlash } from '#lib/server/flash.js';
import { MIN_PASSWORD } from '#lib/server/users.js';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request, params, cookies }) => {
		const password = ((await request.formData()).get('password') as string | null) ?? '';
		if (password.length < MIN_PASSWORD) return fail(400, { error: 'error.password_too_short' as const });
		const userId = await consumeToken(params.token, 'reset_password');
		if (!userId) return fail(400, { error: 'auth.verify.invalid' as const });
		await db
			.update(users)
			.set({
				passwordHash: await hashPassword(password),
				emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`
			})
			.where(eq(users.id, userId));
		await invalidateUserSessions(userId);
		setFlash(cookies, { type: 'success', key: 'auth.reset.ok' });
		redirect(303, '/login');
	}
};
