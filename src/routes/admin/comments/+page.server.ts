import { fail } from '@sveltejs/kit';
import { approveComment, audit, moderationQueue } from '#lib/server/admin.js';
import { setCommentState } from '#lib/server/comments.js';
import { setFlash } from '#lib/server/flash.js';
import { int, requireRole } from '#lib/server/forms.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({ queue: await moderationQueue() });

export const actions: Actions = {
	moderate: async (event) => {
		const user = requireRole(event, 'moderator');
		const form = await event.request.formData();
		const id = int(form, 'id');
		const decision = form.get('decision');
		if (!id) return fail(400, { error: 'error.required' });
		if (decision === 'approve') await approveComment(id);
		else if (decision === 'hide' || decision === 'delete') {
			await setCommentState(id, decision === 'hide' ? 'hidden' : 'deleted');
		} else return fail(400, { error: 'error.required' });
		await audit(user.id, `comment.${decision}`, 'comment', id);
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		return { ok: true };
	}
};
