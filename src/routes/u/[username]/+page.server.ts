import { error, fail } from '@sveltejs/kit';
import { setFlash } from '#lib/server/flash.js';
import { requireUser } from '#lib/server/forms.js';
import { listInitiatives } from '#lib/server/initiatives.js';
import { getUserByUsername, profileStats } from '#lib/server/users.js';
import { delegationsOf, setDelegation, VotingError } from '#lib/server/voting/service.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const profile = await getUserByUsername(params.username);
	if (!profile || profile.disabled) error(404, 'error.notFound');
	const [stats, proposals, mine] = await Promise.all([
		profileStats(profile.id),
		listInitiatives({ authorId: profile.id, sort: 'new', pageSize: 6 }),
		locals.user ? delegationsOf(locals.user.id) : Promise.resolve([])
	]);
	const toThem = mine.filter((d) => d.delegate.id === profile.id);
	return {
		profile: {
			username: profile.username,
			displayName: profile.displayName,
			bio: profile.bio,
			country: profile.country,
			city: profile.city,
			role: profile.role,
			isAi: profile.isAi,
			createdAt: profile.createdAt
		},
		isMe: locals.user?.id === profile.id,
		stats,
		proposals: proposals.items,
		proposalsTotal: proposals.total,
		myDelegations: toThem.map((d) => ({
			scope: d.scope,
			target: d.scope === 'category' ? d.categoryName : d.scope === 'initiative' ? d.initiativeTitle : null
		})),
		myPlatformDelegate: mine.find((d) => d.scope === 'platform')?.delegate.displayName ?? null
	};
};

export const actions: Actions = {
	delegate: async (event) => {
		const user = requireUser(event);
		try {
			await setDelegation({ delegatorId: user.id, delegateUsername: event.params.username, scope: 'platform' });
		} catch (err) {
			if (err instanceof VotingError) return fail(400, { error: `delegations.error.${err.code}` });
			throw err;
		}
		setFlash(event.cookies, { type: 'success', key: 'delegations.saved' });
		return { ok: true };
	}
};
