import { error, fail } from '@sveltejs/kit';
import { setFlash } from '#lib/server/flash.js';
import { requireUser, str } from '#lib/server/forms.js';
import { listInitiatives, type Stage } from '#lib/server/initiatives.js';
import { setSubscribed, subscribedCategoryIds } from '#lib/server/subscriptions.js';
import { getCategory, topDelegates } from '#lib/server/users.js';
import { delegationsOf, removeDelegation, setDelegation, VotingError } from '#lib/server/voting/service.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const category = await getCategory(params.slug);
	if (!category) error(404, 'error.notFound');
	const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
	const show = url.searchParams.get('show') === 'decided' ? 'decided' : 'open';
	const stage: Stage[] = show === 'open' ? ['ballot', 'proposal'] : ['adopted', 'rejected'];
	const [list, mine, suggestions, subscribed] = await Promise.all([
		listInitiatives({
			categoryId: category.id,
			stage,
			sort: show === 'open' ? 'closing' : 'decided',
			page,
			pageSize: 12
		}),
		locals.user ? delegationsOf(locals.user.id) : Promise.resolve([]),
		locals.user ? topDelegates(8) : Promise.resolve([]),
		locals.user ? subscribedCategoryIds(locals.user.id) : Promise.resolve(new Set<number>())
	]);
	const topicDelegation = mine.find((d) => d.scope === 'category' && d.categoryId === category.id);
	const platformDelegation = mine.find((d) => d.scope === 'platform');
	return {
		category: {
			id: category.id,
			slug: category.slug,
			name: category.name,
			description: category.description,
			scope: category.scope,
			countryCode: category.countryCode
		},
		list,
		show,
		subscribed: subscribed.has(category.id),
		topicDelegate: topicDelegation?.delegate ?? null,
		platformDelegate: platformDelegation?.delegate ?? null,
		suggestions: suggestions.filter((s) => s.username !== locals.user?.username)
	};
};

export const actions: Actions = {
	subscribe: async (event) => {
		const user = requireUser(event);
		const category = await getCategory(event.params.slug);
		if (!category) error(404, 'error.notFound');
		const on = (await event.request.formData()).get('on') === '1';
		await setSubscribed(user.id, category.id, on);
		setFlash(event.cookies, { type: on ? 'success' : 'info', key: on ? 'topics.subscribed' : 'topics.unsubscribed' });
		return { ok: true };
	},
	delegate: async (event) => {
		const user = requireUser(event);
		const category = await getCategory(event.params.slug);
		if (!category) error(404, 'error.notFound');
		const form = await event.request.formData();
		const delegate = str(form, 'delegate', 64).replace(/^@/, '');
		try {
			await setDelegation({
				delegatorId: user.id,
				delegateUsername: delegate,
				scope: 'category',
				categoryId: category.id
			});
		} catch (err) {
			if (err instanceof VotingError) return fail(400, { delegate, delegateError: `delegations.error.${err.code}` });
			throw err;
		}
		setFlash(event.cookies, { type: 'success', key: 'delegations.saved' });
		return { ok: true };
	},
	undelegate: async (event) => {
		const user = requireUser(event);
		const category = await getCategory(event.params.slug);
		if (!category) error(404, 'error.notFound');
		await removeDelegation(user.id, 'category', category.id, null);
		setFlash(event.cookies, { type: 'info', key: 'delegations.removed' });
		return { ok: true };
	}
};
