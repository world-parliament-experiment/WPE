import { fail } from '@sveltejs/kit';
import { setFlash } from '#lib/server/flash.js';
import { int, requireUser, str } from '#lib/server/forms.js';
import { listInitiatives } from '#lib/server/initiatives.js';
import { listCategories, topDelegates } from '#lib/server/users.js';
import {
	delegationsOf,
	incomingDelegations,
	removeDelegation,
	setDelegation,
	VotingError
} from '#lib/server/voting/service.js';
import type { Actions, PageServerLoad } from './$types';

type Scope = 'platform' | 'category' | 'initiative';
const scopeOf = (value: string): Scope => (value === 'category' || value === 'initiative' ? value : 'platform');

export const load: PageServerLoad = async ({ locals, url }) => {
	const suggestionsPromise = topDelegates(6);
	if (!locals.user) return { mine: null, suggestions: await suggestionsPromise };
	const [mine, incoming, categories, open, suggestions] = await Promise.all([
		delegationsOf(locals.user.id),
		incomingDelegations(locals.user.id),
		listCategories(),
		listInitiatives({ stage: ['ballot', 'proposal'], sort: 'closing', pageSize: 60 }),
		suggestionsPromise
	]);
	return {
		mine,
		incoming,
		categories: categories.map((c) => ({ id: c.id, name: c.name, scope: c.scope, countryCode: c.countryCode })),
		initiatives: open.items.map((i) => ({ id: i.id, title: i.title })),
		suggestions: suggestions.filter((s) => s.username !== locals.user!.username),
		prefill: {
			delegate: url.searchParams.get('to') ?? '',
			scope: scopeOf(url.searchParams.get('scope') ?? '')
		}
	};
};

export const actions: Actions = {
	save: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		const scope = scopeOf(str(form, 'scope', 20));
		const values = {
			scope,
			delegate: str(form, 'delegate', 64).replace(/^@/, ''),
			categoryId: int(form, 'categoryId'),
			initiativeId: int(form, 'initiativeId')
		};
		try {
			await setDelegation({ delegatorId: user.id, delegateUsername: values.delegate, ...values });
		} catch (err) {
			if (err instanceof VotingError) return fail(400, { values, error: `delegations.error.${err.code}` });
			throw err;
		}
		setFlash(event.cookies, { type: 'success', key: 'delegations.saved' });
		return { ok: true };
	},
	revoke: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		await removeDelegation(
			user.id,
			scopeOf(str(form, 'scope', 20)),
			int(form, 'categoryId'),
			int(form, 'initiativeId')
		);
		setFlash(event.cookies, { type: 'info', key: 'delegations.removed' });
		return { ok: true };
	}
};
