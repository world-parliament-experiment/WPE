import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { hasRole, isVerified } from '#lib/server/auth.js';
import { addComment, deleteOwnComment, listComments, reportComment, setCommentState } from '#lib/server/comments.js';
import { config } from '#lib/server/config.js';
import { db } from '#lib/server/db/index.js';
import { auditLog, delegations, initiatives } from '#lib/server/db/schema.js';
import { setFlash } from '#lib/server/flash.js';
import { int, requireRole, requireUser, str } from '#lib/server/forms.js';
import { ContentRejected, countView, getInitiative, isFollowing, toggleFollow } from '#lib/server/initiatives.js';
import { discordThreadUrl } from '#lib/server/integrations/discord.js';
import { topDelegates } from '#lib/server/users.js';
import { isChoice } from '#lib/server/voting/engine.js';
import {
	castBallot,
	ownDelegate,
	isOpen,
	ownBallot,
	potentialWeight,
	publicRecord,
	removeDelegation,
	retractBallot,
	setDelegation,
	VotingError
} from '#lib/server/voting/service.js';
import type { Actions, PageServerLoad } from './$types';

async function load_(slug: string, includeHidden: boolean) {
	const data = await getInitiative(slug, { includeHidden });
	if (!data) error(404, 'error.notFound');
	return data;
}

export const load: PageServerLoad = async ({ params, locals, request }) => {
	const user = locals.user;
	const moderator = hasRole(user, 'moderator');
	const data = await load_(params.slug, moderator);
	const { initiative, category, author } = data;

	const active = data.raw.find((v) => isOpen(v)) ?? null;
	const closed = data.raw.filter((v) => v.state === 'closed');

	if (!/bot|crawl|spider/i.test(request.headers.get('user-agent') ?? '')) void countView(initiative.id);

	const [comments, records, me, discordUrl] = await Promise.all([
		listComments(initiative.id, { includeHidden: moderator }),
		Promise.all(closed.map(async (v) => [v.kind, await publicRecord(v.id)] as const)),
		user ? personal(user.id, initiative.id, initiative.categoryId, active?.id ?? null) : null,
		discordThreadUrl(initiative.id)
	]);

	return {
		initiative: {
			id: initiative.id,
			slug: initiative.slug,
			title: initiative.title,
			summary: initiative.summary,
			body: initiative.body,
			sourceUrl: initiative.sourceUrl,
			stage: initiative.stage,
			hidden: initiative.hidden,
			views: initiative.views,
			createdAt: initiative.createdAt,
			decidedAt: initiative.decidedAt
		},
		category: { id: category.id, slug: category.slug, name: category.name, countryCode: category.countryCode },
		author,
		support: data.support,
		decision: data.decision,
		activeVotingId: active?.id ?? null,
		records: Object.fromEntries(records) as Partial<
			Record<'support' | 'decision', Awaited<ReturnType<typeof publicRecord>>>
		>,
		comments,
		me,
		moderator,
		discord: discordUrl ? { url: discordUrl, inviteUrl: config.discord.inviteUrl } : null
	};
};

async function personal(userId: number, initiativeId: number, categoryId: number, votingId: number | null) {
	const [ballot, mine, weight, following, [own], suggestions] = await Promise.all([
		votingId ? ownBallot(userId, votingId) : null,
		ownDelegate(userId, initiativeId, categoryId),
		votingId ? potentialWeight(userId, initiativeId, categoryId) : 0,
		isFollowing(userId, initiativeId),
		db
			.select({ id: delegations.id })
			.from(delegations)
			.where(
				and(
					eq(delegations.delegatorId, userId),
					eq(delegations.scope, 'initiative'),
					eq(delegations.initiativeId, initiativeId)
				)
			),
		topDelegates(12)
	]);
	return {
		ballot,
		delegate: mine.delegate
			? { username: mine.delegate.username, displayName: mine.delegate.displayName, scope: mine.delegate.scope }
			: null,
		cycle: mine.cycle,
		weight,
		following,
		hasBallotDelegation: !!own,
		suggestions: suggestions.map((s) => ({ username: s.username, displayName: s.displayName }))
	};
}

async function context(event: Parameters<Actions[string]>[0]) {
	const user = requireUser(event);
	const data = await load_(event.params.slug!, hasRole(user, 'moderator'));
	return { user, data, form: await event.request.formData() };
}

const votingFail = (err: unknown) => {
	if (err instanceof VotingError) return fail(400, { error: `error.${err.code}` });
	throw err;
};

export const actions: Actions = {
	vote: async (event) => {
		const { user, data, form } = await context(event);
		const votingId = int(form, 'votingId');
		const choice = Number(form.get('choice'));
		if (!votingId || !data.raw.some((v) => v.id === votingId)) return fail(400, { error: 'error.not_open' });
		if (!isChoice(choice)) return fail(400, { error: 'error.invalid_choice' });
		try {
			await castBallot(user.id, votingId, choice);
		} catch (err) {
			return votingFail(err);
		}
		setFlash(event.cookies, { type: 'success', key: 'vote.cast.ok' });
		return { ok: true };
	},

	retract: async (event) => {
		const { user, data, form } = await context(event);
		const votingId = int(form, 'votingId');
		if (!votingId || !data.raw.some((v) => v.id === votingId)) return fail(400, { error: 'error.not_open' });
		try {
			await retractBallot(user.id, votingId);
		} catch (err) {
			return votingFail(err);
		}
		setFlash(event.cookies, { type: 'info', key: 'vote.retract.ok' });
		return { ok: true };
	},

	delegate: async (event) => {
		const { user, data, form } = await context(event);
		try {
			await setDelegation({
				delegatorId: user.id,
				delegateUsername: str(form, 'delegate', 64).replace(/^@/, ''),
				scope: 'initiative',
				initiativeId: data.initiative.id
			});
		} catch (err) {
			if (err instanceof VotingError) return fail(400, { delegateError: `delegations.error.${err.code}` });
			throw err;
		}
		setFlash(event.cookies, { type: 'success', key: 'delegations.saved' });
		return { ok: true };
	},

	undelegate: async (event) => {
		const { user, data } = await context(event);
		await removeDelegation(user.id, 'initiative', null, data.initiative.id);
		setFlash(event.cookies, { type: 'info', key: 'delegations.removed' });
		return { ok: true };
	},

	follow: async (event) => {
		const { user, data } = await context(event);
		await toggleFollow(user.id, data.initiative.id);
		return { ok: true };
	},

	comment: async (event) => {
		const { user, data, form } = await context(event);
		const body = str(form, 'body', 5000);
		if (!body) return fail(400, { commentError: 'error.required', body });
		if (user.isAi === false && !isVerified(user)) return fail(403, { commentError: 'vote.unverified', body });
		try {
			await addComment({ initiativeId: data.initiative.id, authorId: user.id, body, parentId: int(form, 'parentId') });
		} catch (err) {
			if (err instanceof ContentRejected) {
				return fail(400, { commentError: err.reason === 'length' ? 'error.too_long' : 'error.content', body });
			}
			throw err;
		}
		return { ok: true, commented: true };
	},

	report: async (event) => {
		const { form } = await context(event);
		const id = int(form, 'commentId');
		if (id) await reportComment(id);
		setFlash(event.cookies, { type: 'info', key: 'comments.reported' });
		return { ok: true };
	},

	deleteComment: async (event) => {
		const { user, form } = await context(event);
		const id = int(form, 'commentId');
		if (id) await deleteOwnComment(id, user.id);
		return { ok: true };
	},

	moderateComment: async (event) => {
		const user = requireRole(event, 'moderator');
		const form = await event.request.formData();
		const id = int(form, 'commentId');
		const state = form.get('state');
		if (id && (state === 'visible' || state === 'hidden' || state === 'deleted')) {
			await setCommentState(id, state);
			await db
				.insert(auditLog)
				.values({ actorId: user.id, action: `comment.${state}`, entity: 'comment', entityId: id });
		}
		return { ok: true };
	},

	toggleHidden: async (event) => {
		const user = requireRole(event, 'moderator');
		const data = await load_(event.params.slug!, true);
		const hidden = !data.initiative.hidden;
		await db.update(initiatives).set({ hidden }).where(eq(initiatives.id, data.initiative.id));
		await db.insert(auditLog).values({
			actorId: user.id,
			action: hidden ? 'initiative.hidden' : 'initiative.unhidden',
			entity: 'initiative',
			entityId: data.initiative.id
		});
		setFlash(event.cookies, { type: 'success', key: 'admin.updated' });
		if (hidden) return { ok: true };
		redirect(303, `/initiatives/${data.initiative.slug}`);
	}
};
