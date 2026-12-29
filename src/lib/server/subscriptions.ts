import { and, eq, or, sql, type SQL } from 'drizzle-orm';
import { db, type Database } from './db/index.js';
import { categories, categorySubscriptions } from './db/schema.js';

type Executor = Database | Parameters<Parameters<Database['transaction']>[0]>[0];

async function subscribeWhere(userId: number, where: SQL, ex: Executor) {
	const rows = await ex.select({ id: categories.id }).from(categories).where(where);
	if (!rows.length) return;
	await ex
		.insert(categorySubscriptions)
		.values(rows.map((c) => ({ userId, categoryId: c.id })))
		.onConflictDoNothing();
}

const nationalTopic = (country: string) => and(eq(categories.scope, 'national'), eq(categories.countryCode, country))!;

/** Default topics of a new member: every global topic plus the national topic of their country. */
export async function subscribeDefaults(userId: number, country: string | null, ex: Executor = db) {
	const global = eq(categories.scope, 'global');
	await subscribeWhere(userId, country ? or(global, nationalTopic(country))! : global, ex);
}

/** Adds the national topic of a member's (new) country, if there is one. Other subscriptions stay as they are. */
export async function subscribeCountry(userId: number, country: string | null) {
	if (country) await subscribeWhere(userId, nationalTopic(country), db);
}

/** A new topic reaches everyone who would have it by default: all members if global, its citizens if national. */
export async function subscribeToNewCategory(categoryId: number) {
	await db.execute(sql`
		insert into ${categorySubscriptions} (user_id, category_id)
		select u.id, c.id from users u join categories c on c.id = ${categoryId}
		where c.scope = 'global' or (c.scope = 'national' and c.country_code = u.country)
		on conflict do nothing`);
}

export async function subscribedCategoryIds(userId: number) {
	const rows = await db
		.select({ id: categorySubscriptions.categoryId })
		.from(categorySubscriptions)
		.where(eq(categorySubscriptions.userId, userId));
	return new Set(rows.map((r) => r.id));
}

export async function setSubscribed(userId: number, categoryId: number, on: boolean) {
	if (on) await db.insert(categorySubscriptions).values({ userId, categoryId }).onConflictDoNothing();
	else
		await db
			.delete(categorySubscriptions)
			.where(and(eq(categorySubscriptions.userId, userId), eq(categorySubscriptions.categoryId, categoryId)));
}

/** Subquery of the topic ids a member subscribed to. */
export const subscribedTopics = (userId: number) =>
	db
		.select({ id: categorySubscriptions.categoryId })
		.from(categorySubscriptions)
		.where(eq(categorySubscriptions.userId, userId));
