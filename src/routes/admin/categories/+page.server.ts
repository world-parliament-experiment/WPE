import { fail } from '@sveltejs/kit';
import { COUNTRY_CODES } from '#lib/countries.js';
import { audit, createCategory, deleteCategory, SCOPES, updateCategory } from '#lib/server/admin.js';
import { setFlash } from '#lib/server/flash.js';
import { int, requireRole, str } from '#lib/server/forms.js';
import { listCategories } from '#lib/server/users.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireRole(event, 'admin');
	return { categories: await listCategories(), scopes: SCOPES };
};

function parse(form: FormData) {
	const scope = str(form, 'scope', 20) as (typeof SCOPES)[number];
	const code = str(form, 'countryCode', 2).toUpperCase();
	return {
		name: str(form, 'name', 80),
		description: str(form, 'description', 500),
		scope: SCOPES.includes(scope) ? scope : 'global',
		countryCode: (COUNTRY_CODES as readonly string[]).includes(code) ? code : null
	};
}

/** Postgres unique violation (23505), possibly wrapped by Drizzle in `cause`. */
const isUniqueViolation = (err: unknown): boolean =>
	typeof err === 'object' &&
	err !== null &&
	(('code' in err && err.code === '23505') || ('cause' in err && isUniqueViolation(err.cause)));

export const actions: Actions = {
	create: async (event) => {
		const user = requireRole(event, 'admin');
		const values = parse(await event.request.formData());
		if (values.name.length < 2) return fail(400, { error: 'error.required' });
		try {
			const id = await createCategory(values);
			await audit(user.id, 'category.created', 'category', id, { name: values.name });
		} catch (err) {
			if (isUniqueViolation(err)) return fail(400, { error: 'admin.categoryExists' });
			throw err;
		}
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	},
	update: async (event) => {
		const user = requireRole(event, 'admin');
		const form = await event.request.formData();
		const id = int(form, 'id');
		const values = parse(form);
		if (!id || values.name.length < 2) return fail(400, { error: 'error.required' });
		try {
			await updateCategory(id, values);
		} catch (err) {
			if (isUniqueViolation(err)) return fail(400, { error: 'admin.categoryExists' });
			throw err;
		}
		await audit(user.id, 'category.updated', 'category', id, { name: values.name });
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	},
	delete: async (event) => {
		const user = requireRole(event, 'admin');
		const id = int(await event.request.formData(), 'id');
		if (!id) return fail(400, { error: 'error.required' });
		if (!(await deleteCategory(id))) return fail(400, { error: 'admin.categoryInUse' });
		await audit(user.id, 'category.deleted', 'category', id);
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	}
};
