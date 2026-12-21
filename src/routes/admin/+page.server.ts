import { audit, moderationCounts } from '#lib/server/admin.js';
import { setFlash } from '#lib/server/flash.js';
import { requireRole } from '#lib/server/forms.js';
import { platformStats } from '#lib/server/initiatives.js';
import { runLifecycle } from '#lib/server/voting/service.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const [stats, counts] = await Promise.all([platformStats(), moderationCounts()]);
	return { stats, counts };
};

export const actions: Actions = {
	lifecycle: async (event) => {
		const user = requireRole(event, 'admin');
		const report = await runLifecycle();
		await audit(user.id, 'lifecycle.run', 'voting', null, report);
		setFlash(event.cookies, { type: 'success', key: 'admin.lifecycleDone', params: report });
		return { ok: true };
	}
};
