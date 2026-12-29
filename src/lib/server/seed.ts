import { eq, sql } from 'drizzle-orm';
import { slugify } from '../text.js';
import { hashPassword } from './crypto.js';
import { db } from './db/index.js';
import { categories, initiatives, users, votings } from './db/schema.js';
import { createInitiative } from './initiatives.js';
import { addComment } from './comments.js';
import { subscribeDefaults } from './subscriptions.js';
import { castBallot, setDelegation, tallyVoting } from './voting/service.js';
import type { Choice } from './voting/engine.js';

type Scope = (typeof categories.scope.enumValues)[number];

const CATEGORIES: { name: string; scope: Scope; country?: string; description: string }[] = [
	{
		name: 'Global governance',
		scope: 'global',
		description: 'How humanity organises itself: institutions, representation and international law.'
	},
	{ name: 'Human rights', scope: 'global', description: 'Universal rights and freedoms of every person, everywhere.' },
	{
		name: 'Security and Conflict Resolution',
		scope: 'global',
		description: 'Peace-building, disarmament and the peaceful settlement of disputes.'
	},
	{
		name: 'Climate and environment',
		scope: 'global',
		description: 'Our shared planet: climate, oceans, biodiversity and resources.'
	},
	{ name: 'Economy and trade', scope: 'global', description: 'Fair global markets, taxation, labour and development.' },
	{ name: 'Health', scope: 'global', description: 'Public health, pandemics and access to care.' },
	{ name: 'Education and science', scope: 'global', description: 'Knowledge, research and learning for everyone.' },
	{
		name: 'Digital society',
		scope: 'global',
		description: 'The internet, privacy, AI and digital public infrastructure.'
	},
	{ name: 'European Union', scope: 'supranational', description: 'Proposals concerning the European Union.' },
	{ name: 'African Union', scope: 'supranational', description: 'Proposals concerning the African Union.' },
	...(
		[
			['Australia', 'AU'],
			['Brazil', 'BR'],
			['Canada', 'CA'],
			['France', 'FR'],
			['United Kingdom', 'GB'],
			['Indonesia', 'ID'],
			['Italy', 'IT'],
			['Netherlands', 'NL'],
			['Norway', 'NO'],
			['Poland', 'PL'],
			['Sweden', 'SE'],
			['Thailand', 'TH'],
			['United States', 'US'],
			['India', 'IN'],
			['Nigeria', 'NG']
		] as const
	).map(([name, country]) => ({
		name,
		scope: 'national' as Scope,
		country,
		description: `Legislation and public debate in ${name}.`
	}))
];

const PEOPLE = [
	{
		username: 'borchert',
		displayName: 'Andreas Borchert',
		country: 'DE',
		role: 'superadmin' as const,
		bio: 'Founder of the World Parliament Experiment.'
	},
	{
		username: 'mira',
		displayName: 'Mira Okafor',
		country: 'NG',
		role: 'moderator' as const,
		bio: 'Community moderator. Lagos ↔ Geneva.'
	},
	{
		username: 'lucia',
		displayName: 'Lucía Fernández',
		country: 'BR',
		bio: 'Constitutional lawyer. I publish my reasoning for every vote I cast on behalf of others.'
	},
	{
		username: 'priya',
		displayName: 'Priya Raman',
		country: 'IN',
		bio: 'Public-health researcher focused on pandemic preparedness.'
	},
	{
		username: 'kenji',
		displayName: 'Kenji Watanabe',
		country: 'JP',
		bio: 'Engineer. Interested in open-source public infrastructure.'
	},
	{ username: 'lars', displayName: 'Lars Eriksen', country: 'NO', bio: 'Ocean scientist.' },
	{ username: 'amina', displayName: 'Amina Haddad', country: 'MA', bio: 'Teacher and education advocate.' },
	{ username: 'sofia', displayName: 'Sofía Morales', country: 'MX', bio: '' },
	{ username: 'david', displayName: 'David Cohen', country: 'US', bio: 'Economist.' },
	{ username: 'aiyana', displayName: 'Aiyana Thunderbird', country: 'CA', bio: 'Indigenous rights advocate.' },
	{ username: 'tane', displayName: 'Tāne Parata', country: 'NZ', bio: '' },
	{ username: 'olga', displayName: 'Olga Nowak', country: 'PL', bio: 'Journalist.' },
	{ username: 'ahmed', displayName: 'Ahmed Mansour', country: 'EG', bio: '' },
	{ username: 'mei', displayName: 'Mei Lin', country: 'SG', bio: 'Data scientist.' },
	{ username: 'kwame', displayName: 'Kwame Mensah', country: 'GH', bio: '' },
	{ username: 'elena', displayName: 'Elena Rossi', country: 'IT', bio: '' }
];

const INITIATIVES: {
	title: string;
	category: string;
	author: string;
	summary: string;
	body: string;
	/** Target stage after seeding. */
	stage: 'proposal' | 'ballot' | 'adopted' | 'rejected';
	support?: string[];
	votes?: Record<string, Choice>;
}[] = [
	{
		title: 'Establish a United Nations Parliamentary Assembly',
		category: 'Global governance',
		author: 'borchert',
		stage: 'adopted',
		summary: 'Give the world’s citizens a direct voice at the United Nations through an elected parliamentary body.',
		body: 'The United Nations represents governments, not people. A UN Parliamentary Assembly (UNPA) would begin as a consultative body of national parliamentarians and evolve towards direct election by world citizens.\n\nIt would strengthen the democratic legitimacy, transparency and accountability of the UN system.\n\nMore background: https://www.unpacampaign.org',
		support: ['lucia', 'kenji', 'amina'],
		votes: { lucia: 1, priya: 1, kenji: 1, amina: 1, david: -1, olga: 1, mei: 0 }
	},
	{
		title: 'Universal access to safe drinking water by 2035',
		category: 'Human rights',
		author: 'aiyana',
		stage: 'ballot',
		summary:
			'Recognise safe water and sanitation as an enforceable right and fund a global programme to reach every household by 2035.',
		body: 'Around two billion people still lack safely managed drinking water. This initiative asks all states to treat water and sanitation as an enforceable human right and to contribute to a global fund that prioritises the communities furthest behind.',
		support: ['aiyana', 'priya', 'kwame']
	},
	{
		title: 'A binding treaty on lethal autonomous weapons',
		category: 'Security and Conflict Resolution',
		author: 'olga',
		stage: 'ballot',
		summary: 'Prohibit weapon systems that select and engage human targets without meaningful human control.',
		body: 'Machines should never make life-and-death decisions. A legally binding international treaty should prohibit autonomous weapons that cannot be used with meaningful human control and regulate all others.',
		support: ['olga', 'kenji']
	},
	{
		title: 'A global minimum tax on very large fortunes',
		category: 'Economy and trade',
		author: 'david',
		stage: 'rejected',
		summary: 'Introduce a coordinated 2% annual minimum tax on personal wealth above one billion US dollars.',
		body: 'Billionaires often pay a lower effective tax rate than teachers and nurses. A coordinated minimum tax would prevent a race to the bottom and could fund climate adaptation and global public health.',
		support: ['david', 'sofia'],
		votes: { david: 1, sofia: 1, lars: -1, kenji: -1, mei: -1, elena: 0 }
	},
	{
		title: 'Free secondary education for every child',
		category: 'Education and science',
		author: 'amina',
		stage: 'adopted',
		summary: 'Make at least twelve years of free, publicly funded, quality education a universal guarantee.',
		body: 'Education is the foundation of informed participation in democracy. Every child, regardless of where they are born, should be able to finish secondary school free of charge.',
		support: ['amina', 'priya'],
		votes: { amina: 1, priya: 1, lucia: 1, kwame: 1, sofia: 1, tane: -1 }
	},
	{
		title: 'Protect 30% of the high seas as marine reserves',
		category: 'Climate and environment',
		author: 'lars',
		stage: 'proposal',
		summary: 'Implement the High Seas Treaty swiftly and designate a network of fully protected marine areas.',
		body: 'The ocean beyond national jurisdiction covers nearly half the planet. Fully protected marine areas allow fish stocks and ecosystems to recover and help the ocean absorb carbon.'
	},
	{
		title: 'Open-source digital public infrastructure',
		category: 'Digital society',
		author: 'kenji',
		stage: 'proposal',
		summary:
			'Publicly funded software for identity, payments and data exchange should be open source and interoperable.',
		body: 'Digital public infrastructure is becoming as important as roads and power grids. When it is open source, countries can share, audit and improve it together instead of depending on a few vendors.'
	},
	{
		title: 'A global pandemic early-warning fund',
		category: 'Health',
		author: 'priya',
		stage: 'proposal',
		summary: 'Pool resources for genomic surveillance and rapid response in every region of the world.',
		body: 'Pathogens do not respect borders. A permanently funded network of laboratories and rapid-response teams would detect outbreaks early and share data openly.'
	},
	{
		title: 'Recognise people displaced by climate change',
		category: 'Human rights',
		author: 'tane',
		stage: 'proposal',
		summary: 'Create an international legal status and protection for people forced to move by climate impacts.',
		body: 'Rising seas and extreme weather already force millions from their homes. They currently fall outside refugee law. A new protection framework should guarantee their rights and dignity.'
	},
	{
		title: 'Lower the voting age to 16',
		category: 'Brazil',
		author: 'lucia',
		stage: 'proposal',
		summary: 'Make voting from age 16 a full and equal right in all Brazilian elections.',
		body: 'Young people will live longest with today’s decisions. Brazil already allows optional voting from 16; this initiative proposes full equality in all elections and civic education in schools.'
	}
];

const COMMENTS: [string, string, string][] = [
	[
		'Establish a United Nations Parliamentary Assembly',
		'kenji',
		'Starting with national parliamentarians is pragmatic – it lets the assembly grow into its role.'
	],
	[
		'Establish a United Nations Parliamentary Assembly',
		'david',
		'I worry about how seats would be apportioned. Population-based? Degressive?'
	],
	[
		'Universal access to safe drinking water by 2035',
		'priya',
		'Water and sanitation are the single most effective public-health intervention we know of.'
	],
	[
		'A binding treaty on lethal autonomous weapons',
		'mei',
		'How would "meaningful human control" be verified in practice?'
	]
];

export async function seed({ log = console.info } = {}) {
	const [existing] = await db.select({ id: users.id }).from(users).limit(1);
	if (existing) {
		log('Database already contains data – skipping seed.');
		return false;
	}

	log('Seeding categories…');
	const cats = await db
		.insert(categories)
		.values(
			CATEGORIES.map((c) => ({
				name: c.name,
				slug: slugify(c.name),
				description: c.description,
				scope: c.scope,
				countryCode: c.country ?? null
			}))
		)
		.returning();
	const catId = (name: string) => cats.find((c) => c.name === name)!.id;

	log('Seeding citizens… (password for every demo account: "test")');
	const passwordHash = await hashPassword('test');
	const now = new Date();
	const people = await db
		.insert(users)
		.values([
			...PEOPLE.map((p) => ({
				username: p.username,
				displayName: p.displayName,
				email: `${p.username}@example.org`,
				emailVerifiedAt: now,
				phoneVerifiedAt: now,
				passwordHash,
				role: (p.role ?? 'user') as 'user' | 'moderator' | 'admin' | 'superadmin',
				country: p.country,
				bio: p.bio
			})),
			{
				username: 'civic-ai',
				displayName: 'Civic AI',
				email: 'civic-ai@example.org',
				emailVerifiedAt: now,
				passwordHash,
				isAi: true,
				aiPersona: 'Neutral assistant that summarises debates. AI accounts never vote.',
				bio: 'I am an AI assistant. I summarise debates but never vote or hold delegations.'
			}
		])
		.returning();
	const uid = (username: string) => people.find((p) => p.username === username)!.id;
	for (const p of people) await subscribeDefaults(p.id, p.country);

	log('Seeding delegations…');
	for (const [from, to, scope, target] of [
		['sofia', 'lucia', 'platform'],
		['tane', 'lucia', 'platform'],
		['elena', 'sofia', 'platform'],
		['ahmed', 'priya', 'category', 'Health'],
		['ahmed', 'lucia', 'platform'],
		['kwame', 'priya', 'category', 'Human rights'],
		['mira', 'olga', 'category', 'Security and Conflict Resolution'],
		['lars', 'kenji', 'category', 'Digital society']
	] as const) {
		await setDelegation({
			delegatorId: uid(from),
			delegateUsername: to,
			scope,
			categoryId: target ? catId(target) : null
		});
	}

	log('Seeding initiatives and running their votings…');
	const createdIds = new Map<string, number>();
	for (const spec of INITIATIVES) {
		const initiative = await createInitiative({
			authorId: uid(spec.author),
			categoryId: catId(spec.category),
			title: spec.title,
			summary: spec.summary,
			body: spec.body,
			skipModeration: true
		});
		createdIds.set(spec.title, initiative.id);
		const [support] = await db.select().from(votings).where(eq(votings.initiativeId, initiative.id));
		for (const u of spec.support ?? []) await castBallot(uid(u), support.id, 1);
		if (spec.stage === 'proposal') {
			await tallyVoting(support.id);
			continue;
		}
		await tallyVoting(support.id);
		const [decision] = await db
			.select()
			.from(votings)
			.where(eq(votings.initiativeId, initiative.id))
			.then((vs) => vs.filter((v) => v.kind === 'decision'));
		for (const [u, choice] of Object.entries(spec.votes ?? {})) await castBallot(uid(u), decision.id, choice);
		if (spec.stage === 'adopted' || spec.stage === 'rejected') {
			await tallyVoting(decision.id, new Date(decision.closesAt.getTime() + 1000));
		}
	}

	for (const [title, author, body] of COMMENTS) {
		await addComment({ initiativeId: createdIds.get(title)!, authorId: uid(author), body });
	}

	log(`Seeded ${cats.length} categories, ${people.length} accounts and ${INITIATIVES.length} initiatives.`);
	return true;
}

/** Move a decided demo initiative into the past so its dates look natural. */
async function backdate(initiativeId: number, ms: number) {
	const shift = sql`(${Math.round(ms)} * interval '1 millisecond')`;
	await db
		.update(votings)
		.set({
			opensAt: sql`${votings.opensAt} - ${shift}`,
			closesAt: sql`${votings.closesAt} - ${shift}`,
			countedAt: sql`${votings.countedAt} - ${shift}`,
			talliedAt: sql`${votings.talliedAt} - ${shift}`
		})
		.where(eq(votings.initiativeId, initiativeId));
	await db
		.update(initiatives)
		.set({
			createdAt: sql`${initiatives.createdAt} - ${shift}`,
			updatedAt: sql`${initiatives.updatedAt} - ${shift}`,
			decidedAt: sql`${initiatives.decidedAt} - ${shift}`
		})
		.where(eq(initiatives.id, initiativeId));
}
