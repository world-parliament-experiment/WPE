import { auditEntries } from '#lib/server/admin.js';
import { requireRole } from '#lib/server/forms.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireRole(event, 'admin');
	return { entries: await auditEntries() };
};
