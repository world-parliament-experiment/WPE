import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { categories, initiatives } from '#lib/server/db/schema.js';
import type { RequestHandler } from './$types';

// Public pages that don't come from the database. Profiles (/u/…) are noindex and left out.
const STATIC_PATHS = ['/', '/initiatives', '/topics', '/delegations', '/programme', '/about', '/legal', '/disclaimer'];

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function entry(loc: string, lastmod?: Date) {
	// Never announce a future date (scheduled stage changes can move updatedAt ahead).
	const date = lastmod
		? `<lastmod>${new Date(Math.min(+lastmod, Date.now())).toISOString().slice(0, 10)}</lastmod>`
		: '';
	return `<url><loc>${escape(loc)}</loc>${date}</url>`;
}

// Uses the requested origin, so each domain the app is served under lists its own URLs.
export const GET: RequestHandler = async ({ url }) => {
	const [topics, items] = await Promise.all([
		db.select({ slug: categories.slug }).from(categories).orderBy(asc(categories.slug)),
		db
			.select({ slug: initiatives.slug, updatedAt: initiatives.updatedAt })
			.from(initiatives)
			.where(eq(initiatives.hidden, false))
			.orderBy(asc(initiatives.id))
	]);

	const urls = [
		...STATIC_PATHS.map((p) => entry(url.origin + p)),
		...topics.map((t) => entry(`${url.origin}/topics/${encodeURIComponent(t.slug)}`)),
		...items.map((i) => entry(`${url.origin}/initiatives/${encodeURIComponent(i.slug)}`, i.updatedAt))
	];

	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`,
		{ headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } }
	);
};
