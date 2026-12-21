import { listInitiatives, platformStats } from '#lib/server/initiatives.js';
import { topDelegates } from '#lib/server/users.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const [stats, ballots, proposals, decided, delegates] = await Promise.all([
		platformStats(),
		listInitiatives({ stage: 'ballot', sort: 'closing', pageSize: 3 }),
		listInitiatives({ stage: 'proposal', sort: 'popular', pageSize: 6 }),
		listInitiatives({ stage: ['adopted', 'rejected'], sort: 'decided', pageSize: 3 }),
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
