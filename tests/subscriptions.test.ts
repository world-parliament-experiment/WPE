import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCategory } from '../src/lib/server/admin.js';
import { closeDatabase, db, runMigrations } from '../src/lib/server/db/index.js';
import { categories, categorySubscriptions } from '../src/lib/server/db/schema.js';
import { createInitiative, listInitiatives } from '../src/lib/server/initiatives.js';
import { setSubscribed, subscribedCategoryIds } from '../src/lib/server/subscriptions.js';
import { registerUser, updateProfile } from '../src/lib/server/users.js';

const topic: Record<string, number> = {};
let alice: number;
let bob: number;

async function register(username: string, country: string | null) {
	const { user } = await registerUser({
		username,
		displayName: username,
		email: `${username}@example.org`,
		password: 'long-enough-password',
		country
	});
	return user!.id;
}

const ids = async (userId: number) => [...(await subscribedCategoryIds(userId))].sort((a, b) => a - b);

beforeAll(async () => {
	await runMigrations();
	const rows = await db
		.insert(categories)
		.values([
			{ name: 'Health', slug: 'health', scope: 'global' },
			{ name: 'Climate', slug: 'climate', scope: 'global' },
			{ name: 'European Union', slug: 'eu', scope: 'supranational' },
			{ name: 'Germany', slug: 'germany', scope: 'national', countryCode: 'DE' },
			{ name: 'France', slug: 'france', scope: 'national', countryCode: 'FR' }
		])
		.returning();
	for (const c of rows) topic[c.slug] = c.id;
	alice = await register('alice', 'DE');
	bob = await register('bob', null);
});

afterAll(() => closeDatabase());

describe('topic subscriptions', () => {
	it('subscribes new members to all global topics and their own country', async () => {
		expect(await ids(alice)).toEqual([topic.health, topic.climate, topic.germany]);
		expect(await ids(bob)).toEqual([topic.health, topic.climate]);
	});

	it('lists only initiatives from subscribed topics', async () => {
		const make = (categoryId: number, title: string) =>
			createInitiative({ authorId: null, categoryId, title, summary: '', body: 'Body', skipModeration: true });
		await make(topic.health, 'Global health');
		await make(topic.germany, 'German law');
		await make(topic.france, 'French law');
		const titles = async (subscriberId?: number) =>
			(await listInitiatives({ subscriberId })).items.map((i) => i.title).sort();

		expect(await titles()).toEqual(['French law', 'German law', 'Global health']);
		expect(await titles(alice)).toEqual(['German law', 'Global health']);
		expect(await titles(bob)).toEqual(['Global health']);
		expect((await listInitiatives({ subscriberId: bob })).total).toBe(1);

		await setSubscribed(bob, topic.france, true);
		await setSubscribed(bob, topic.health, false);
		expect(await titles(bob)).toEqual(['French law']);
	});

	it('adds the national topic when a member sets their country', async () => {
		await updateProfile(bob, { displayName: 'bob', bio: '', country: 'DE', city: null, locale: 'en' });
		expect(await ids(bob)).toContain(topic.germany);
	});

	it('subscribes the right members to newly created topics', async () => {
		const carol = await register('carol', 'FR');
		const global = await createCategory({ name: 'Water', description: '', scope: 'global', countryCode: null });
		const french = await createCategory({ name: 'Paris', description: '', scope: 'national', countryCode: 'FR' });
		const eu = await createCategory({ name: 'Schengen', description: '', scope: 'supranational', countryCode: null });
		const subscribers = async (categoryId: number) =>
			(
				await db
					.select({ userId: categorySubscriptions.userId })
					.from(categorySubscriptions)
					.where(eq(categorySubscriptions.categoryId, categoryId))
			)
				.map((r) => r.userId)
				.sort((a, b) => a - b);

		expect(await subscribers(global)).toEqual([alice, bob, carol]);
		expect(await subscribers(french)).toEqual([carol]);
		expect(await subscribers(eu)).toEqual([]);
	});
});
