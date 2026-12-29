import { listInitiatives, platformStats } from '#lib/server/initiatives.js';
import { topDelegates } from '#lib/server/users.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	// Signed-in members only see their subscribed topics.
	const subscriberId = locals.user?.id;
	const [stats, ballots, proposals, decided, delegates] = await Promise.all([
		platformStats(),
		listInitiatives({ stage: 'ballot', sort: 'closing', pageSize: 3, subscriberId }),
		listInitiatives({ stage: 'proposal', sort: 'popular', pageSize: 6, subscriberId }),
		listInitiatives({ stage: ['adopted', 'rejected'], sort: 'decided', pageSize: 3, subscriberId }),
		topDelegates(6)
	]);
	return {
		stats,
		ballots: ballots.items,
		proposals: proposals.items,
		decided: decided.items,
		delegates
	};
};
