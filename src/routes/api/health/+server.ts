import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	try {
		await db.execute(sql`select 1`);
		return Response.json({ status: 'ok' }, { headers: { 'cache-control': 'no-store' } });
	} catch {
		return Response.json({ status: 'error' }, { status: 503, headers: { 'cache-control': 'no-store' } });
	}
};
