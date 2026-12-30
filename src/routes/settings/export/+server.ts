import { error } from '@sveltejs/kit';
import { requireUser } from '#lib/server/forms.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import { exportUserData } from '#lib/server/users.js';
import type { RequestHandler } from './$types';

/** "Download my data": everything stored about the signed-in person, as JSON (GDPR Art. 15 and 20). */
export const GET: RequestHandler = async (event) => {
	const user = requireUser(event);
	if (!rateLimit(`export:${user.id}`, 10, 60 * 60_000)) error(429, 'auth.rateLimited');
	const data = await exportUserData(user.id);
	if (!data) error(404, 'error.notFound');
	return new Response(JSON.stringify(data, null, 2), {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'content-disposition': `attachment; filename="wpe-${user.username}-${new Date().toISOString().slice(0, 10)}.json"`,
			'cache-control': 'private, no-store'
		}
	});
};
