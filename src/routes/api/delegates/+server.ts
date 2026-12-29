import { error } from '@sveltejs/kit';
import { rateLimit } from '#lib/server/ratelimit.js';
import { searchDelegates } from '#lib/server/users.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) error(401, 'error.forbidden');
	if (!rateLimit(`delegates:${locals.user.id}`, 120, 60_000)) error(429, 'auth.rateLimited');
	const q = (url.searchParams.get('q') ?? '').slice(0, 64);
	const rows = await searchDelegates(q, locals.user.id, 8);
	return Response.json(rows.map((r) => ({ username: r.username, displayName: r.displayName })));
};
