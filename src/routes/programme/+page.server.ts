import { listInitiatives } from '#lib/server/initiatives.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
	return listInitiatives({ stage: 'adopted', sort: 'decided', page, pageSize: 20 });
};
