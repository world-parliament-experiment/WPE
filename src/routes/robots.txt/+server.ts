import { config } from '#lib/server/config.js';
import type { RequestHandler } from './$types';

// Generated rather than static so the Sitemap line matches the domain being crawled
// and staging copies are kept out of search engines entirely.
export const GET: RequestHandler = ({ url }) => {
	const body = config.staging
		? 'User-agent: *\nDisallow: /\n'
		: [
				'User-agent: *',
				'Disallow: /admin',
				'Disallow: /settings',
				'Disallow: /dashboard',
				'Disallow: /api/',
				'Disallow: /locale',
				'Disallow: /auth/',
				'',
				`Sitemap: ${url.origin}/sitemap.xml`,
				''
			].join('\n');
	return new Response(body, {
		headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' }
	});
};
