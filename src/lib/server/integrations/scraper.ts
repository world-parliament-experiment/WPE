import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { excerpt, htmlToText } from '../../text.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { ballots, categories, initiatives, users, votings } from '../db/schema.js';
import { createInitiative } from '../initiatives.js';

const run = promisify(execFile);

/** Parse scraper output: a JSON object `{title: description}` or the legacy Python list repr. */
export function parseScraperOutput(output: string): [string, string][] {
	const trimmed = output.trim();
	try {
		const json = JSON.parse(trimmed);
		if (json && typeof json === 'object' && !Array.isArray(json)) {
			return Object.entries(json).map(([t, d]) => [String(t), String(d ?? '')]);
		}
		if (Array.isArray(json)) return pairs(json.map(String));
	} catch {
		// fall through to the legacy format
	}
	const inner = trimmed.replace(/^\[\s*'?/, '').replace(/'?\s*\]$/, '');
	return pairs(inner.split(/',\s*'/));
}

function pairs(list: string[]): [string, string][] {
	const out: [string, string][] = [];
	for (let i = 0; i + 1 < list.length; i += 2) out.push([list[i], list[i + 1]]);
	return out;
}

export interface ScrapeOptions {
	country: string;
	username: string;
	category: string;
	delete?: boolean;
	update?: boolean;
	log?: (msg: string) => void;
}

/** Port of the legacy `wpe:scrape <country_code> <user> <category> [--delete] [--update]` command. */
export async function scrape(opts: ScrapeOptions) {
	const log = opts.log ?? console.info;
	if (!/^[A-Za-z_]+$/.test(opts.country)) throw new Error('Invalid country code');

	const [user] = await db
		.select()
		.from(users)
		.where(sql`lower(${users.username}) = lower(${opts.username})`);
	if (!user) throw new Error(`User not found: ${opts.username}`);
	const [category] = await db.select().from(categories).where(eq(categories.name, opts.category));
	if (!category) throw new Error(`Category not found: ${opts.category}`);

	let deleted = 0;
	let created = 0;

	if (opts.delete) {
		// Only remove proposals nobody has supported yet.
		const candidates = await db
			.select({ id: initiatives.id })
			.from(initiatives)
			.where(
				and(
					eq(initiatives.authorId, user.id),
					eq(initiatives.categoryId, category.id),
					eq(initiatives.stage, 'proposal'),
					sql`not exists (select 1 from ${votings} v join ${ballots} b on b.voting_id = v.id where v.initiative_id = ${initiatives.id})`
				)
			);
		if (candidates.length) {
			await db.delete(initiatives).where(
				inArray(
					initiatives.id,
					candidates.map((c) => c.id)
				)
			);
		}
		deleted = candidates.length;
		log(`Deleted ${deleted} unsupported proposals.`);
	}

	if (opts.update) {
		const script = resolve('python', `scrape_${opts.country}.py`);
		if (!existsSync(script)) throw new Error(`No scraper found: ${script}`);
		const { stdout } = await run(config.pythonBin, [script], { timeout: 600_000, maxBuffer: 32 * 1024 * 1024 });
		for (const [rawTitle, rawDesc] of parseScraperOutput(stdout)) {
			const title = htmlToText(rawTitle).replace(/\s+/g, ' ').trim().slice(0, 255);
			if (!title) continue;
			const [dupe] = await db.select({ id: initiatives.id }).from(initiatives).where(eq(initiatives.title, title));
			if (dupe) continue;
			const body = htmlToText(rawDesc.replace(/\\n/g, '\n'));
			const url = body.match(/https?:\/\/\S+/)?.[0] ?? null;
			await createInitiative({
				authorId: user.id,
				categoryId: category.id,
				title,
				summary: excerpt(body, 240),
				body,
				sourceUrl: url,
				skipModeration: true
			});
			created++;
		}
		log(`Imported ${created} new proposals into "${category.name}".`);
	}
	return { deleted, created };
}
