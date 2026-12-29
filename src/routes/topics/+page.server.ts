import { error } from '@sveltejs/kit';
import { requireUser, str } from '#lib/server/forms.js';
import { setSubscribed, subscribedCategoryIds } from '#lib/server/subscriptions.js';
import { getCategory, listCategories } from '#lib/server/users.js';
import { delegationsOf } from '#lib/server/voting/service.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const [categories, mine, subscribed] = await Promise.all([
		listCategories(),
		locals.user ? delegationsOf(locals.user.id) : Promise.resolve([]),
		locals.user ? subscribedCategoryIds(locals.user.id) : Promise.resolve(new Set<number>())
	]);
	const delegateOf = new Map(
		mine.filter((d) => d.scope === 'category').map((d) => [d.categoryId, d.delegate.displayName] as const)
	);
	return {
		categories: categories.map((c) => ({
			...c,
			delegate: delegateOf.get(c.id) ?? null,
			subscribed: subscribed.has(c.id)
		})),
		platformDelegate: mine.find((d) => d.scope === 'platform')?.delegate.displayName ?? null
	};
};

export const actions: Actions = {
	subscribe: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		const category = await getCategory(str(form, 'topic', 200));
		if (!category) error(404, 'error.notFound');
		await setSubscribed(user.id, category.id, form.get('on') === '1');
		return { ok: true };
	}
};
