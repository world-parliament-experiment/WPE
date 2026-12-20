import { fail } from '@sveltejs/kit';
import { sendVerificationMail } from '#lib/server/account.js';
import { setFlash } from '#lib/server/flash.js';
import { requireUser } from '#lib/server/forms.js';
import { followedIds, listInitiatives } from '#lib/server/initiatives.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import { delegationChain, ownBallot } from '#lib/server/voting/service.js';
import { isOpenView } from '#lib/voting.js';
import type { Actions, PageServerLoad } from './$types';

type BallotStatus = { kind: 'voted' } | { kind: 'delegated'; name: string } | { kind: 'none' };

export const load: PageServerLoad = async (event) => {
	const user = requireUser(event);
	const [open, followed, mine] = await Promise.all([
		listInitiatives({ stage: ['ballot', 'proposal'], sort: 'closing', pageSize: 9 }),
		followedIds(user.id).then((ids) => listInitiatives({ ids, sort: 'new', pageSize: 12 })),
		listInitiatives({ authorId: user.id, sort: 'new', pageSize: 12, includeHidden: true })
	]);

	// Status is only ever shown to the voter themselves; nothing here is exposed to others.
	const ballots = await Promise.all(
		open.items.map(async (item): Promise<BallotStatus> => {
			const active = [item.decision, item.support].find((v) => isOpenView(v));
			if (!active) return { kind: 'none' };
			if ((await ownBallot(user.id, active.id)) !== null) return { kind: 'voted' };
			const chain = await delegationChain(user.id, item.id, item.category.id);
			return chain.links.length && !chain.cycle
				? { kind: 'delegated', name: chain.links[0].displayName }
				: { kind: 'none' };
		})
	);

	return {
		open: open.items.map((item, i) => ({ item, status: ballots[i] })),
		openTotal: open.total,
		followed: followed.items,
		mine: mine.items
	};
};

export const actions: Actions = {
	resend: async (event) => {
		const user = requireUser(event);
		if (user.emailVerifiedAt) return { ok: true };
		if (!rateLimit(`resend:${user.id}`, 3, 60 * 60_000)) return fail(429, { error: 'auth.rateLimited' });
		if (!(await sendVerificationMail(user))) return fail(503, { error: 'error.mail' });
		setFlash(event.cookies, { type: 'success', key: 'dashboard.resent' });
		return { ok: true };
	}
};
