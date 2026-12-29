import { listInitiatives, STAGES, type SortKey, type Stage } from '#lib/server/initiatives.js';
import { listCategories } from '#lib/server/users.js';
import type { PageServerLoad } from './$types';

const SORTS: SortKey[] = ['new', 'popular', 'closing', 'discussed', 'decided'];

export const load: PageServerLoad = async ({ url, locals }) => {
	const p = url.searchParams;
	const stageParam = p.get('stage') ?? '';
	const stage: Stage | Stage[] | undefined =
		stageParam === 'open'
			? ['proposal', 'ballot']
			: (STAGES as readonly string[]).includes(stageParam)
				? (stageParam as Stage)
				: undefined;
	const sortParam = p.get('sort') as SortKey | null;
	const sort: SortKey =
		sortParam && SORTS.includes(sortParam)
			? sortParam
			: stageParam === 'ballot' || stageParam === 'open'
				? 'closing'
				: stageParam === 'adopted' || stageParam === 'rejected'
					? 'decided'
					: 'new';
	const topic = p.get('topic') ?? '';
	const q = (p.get('q') ?? '').slice(0, 100);
	const page = Math.max(1, Number(p.get('page')) || 1);

	const categories = await listCategories();
	const category = categories.find((c) => c.slug === topic);
	// Signed-in members see their subscribed topics, unless they pick a topic explicitly.
	const subscriberId = category ? undefined : locals.user?.id;
	const result = await listInitiatives({ stage, sort, q, page, categoryId: category?.id, subscriberId, pageSize: 12 });

	return {
		...result,
		filters: { stage: stage ? stageParam : '', sort, topic: category?.slug ?? '', q },
		subscribedOnly: !!subscriberId,
		categories: categories.map((c) => ({ slug: c.slug, name: c.name, scope: c.scope, countryCode: c.countryCode })),
		focusSearch: p.get('focus') === 'search'
	};
};
