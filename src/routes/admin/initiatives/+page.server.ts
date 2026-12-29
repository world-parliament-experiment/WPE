import { fail } from '@sveltejs/kit';
import { audit, setInitiativeHidden } from '#lib/server/admin.js';
import { setFlash } from '#lib/server/flash.js';
import { int, requireRole } from '#lib/server/forms.js';
import { listInitiatives } from '#lib/server/initiatives.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const onlyHidden = url.searchParams.get('hidden') === '1';
	const q = (url.searchParams.get('q') ?? '').slice(0, 100);
	const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
	const result = await listInitiatives({ includeHidden: true, onlyHidden, q, page, pageSize: 30, sort: 'new' });
	return { ...result, onlyHidden, q };
};

export const actions: Actions = {
	hide: async (event) => {
		const user = requireRole(event, 'moderator');
		const form = await event.request.formData();
		const id = int(form, 'id');
		if (!id) return fail(400, { error: 'error.required' });
		const hidden = form.get('hidden') === '1';
		await setInitiativeHidden(id, hidden);
		await audit(user.id, hidden ? 'initiative.hidden' : 'initiative.unhidden', 'initiative', id);
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	}
};
