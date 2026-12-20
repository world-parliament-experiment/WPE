import { listCategories } from '#lib/server/users.js';
import { delegationsOf } from '#lib/server/voting/service.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const [categories, mine] = await Promise.all([
		listCategories(),
		locals.user ? delegationsOf(locals.user.id) : Promise.resolve([])
	]);
	const delegateOf = new Map(
		mine.filter((d) => d.scope === 'category').map((d) => [d.categoryId, d.delegate.displayName] as const)
	);
	return {
		categories: categories.map((c) => ({ ...c, delegate: delegateOf.get(c.id) ?? null })),
		platformDelegate: mine.find((d) => d.scope === 'platform')?.delegate.displayName ?? null
	};
};
