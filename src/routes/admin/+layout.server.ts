import { hasRole } from '#lib/server/auth.js';
import { requireRole } from '#lib/server/forms.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	const user = requireRole(event, 'moderator');
	return { isAdmin: hasRole(user, 'admin'), isSuperadmin: hasRole(user, 'superadmin') };
};
