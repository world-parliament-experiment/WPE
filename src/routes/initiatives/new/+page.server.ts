import { fail, redirect } from '@sveltejs/kit';
import { isVerified } from '#lib/server/auth.js';
import { setFlash } from '#lib/server/flash.js';
import { int, requireUser, str } from '#lib/server/forms.js';
import { ContentRejected, createInitiative } from '#lib/server/initiatives.js';
import { aiDraftingEnabled, draftingPersonas, draftProposal } from '#lib/server/integrations/ai.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import { listCategories } from '#lib/server/users.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireUser(event);
	const categories = await listCategories();
	return {
		categories: categories.map((c) => ({
			id: c.id,
			slug: c.slug,
			name: c.name,
			scope: c.scope,
			countryCode: c.countryCode
		})),
		preselect: event.url.searchParams.get('topic') ?? '',
		ai: aiDraftingEnabled() ? { personas: draftingPersonas() } : null
	};
};

function readValues(form: FormData) {
	return {
		title: str(form, 'title', 200),
		summary: str(form, 'summary', 400),
		body: str(form, 'body', 20_000),
		categoryId: int(form, 'categoryId'),
		sourceUrl: str(form, 'sourceUrl', 500)
	};
}

export const actions: Actions = {
	publish: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		const values = readValues(form);
		const errors: Record<string, string> = {};
		if (!isVerified(user)) errors.form = 'propose.unverified';
		if (user.isAi) errors.form = 'vote.aiAccount';
		if (values.title.length < 10) errors.title = values.title ? 'error.too_short' : 'error.required';
		if (values.title.length > 140) errors.title = 'error.too_long';
		if (values.summary.length > 280) errors.summary = 'error.too_long';
		if (values.body.length < 50) errors.body = values.body ? 'error.too_short' : 'error.required';
		if (!values.categoryId) errors.categoryId = 'error.required';
		if (values.sourceUrl && !/^https?:\/\/[^\s]+$/i.test(values.sourceUrl)) errors.sourceUrl = 'error.invalid_url';
		if (!errors.form && !rateLimit(`propose:${user.id}`, 5, 24 * 60 * 60_000)) errors.form = 'auth.rateLimited';
		if (Object.keys(errors).length) return fail(400, { values, errors });

		let slug: string;
		try {
			const initiative = await createInitiative({
				authorId: user.id,
				categoryId: values.categoryId!,
				title: values.title,
				summary: values.summary,
				body: values.body,
				sourceUrl: values.sourceUrl || null
			});
			slug = initiative.slug;
		} catch (err) {
			if (err instanceof ContentRejected) return fail(400, { values, errors: { form: 'error.content' } });
			throw err;
		}
		setFlash(event.cookies, { type: 'success', key: 'propose.published' });
		redirect(303, `/initiatives/${slug}`);
	},

	/**
	 * AI drafting assistant (as in the legacy app): the title is the topic, anything already in the text field
	 * serves as notes. The draft only fills the form; nothing is published until the person submits it.
	 */
	draft: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		const values = readValues(form);
		const persona = str(form, 'persona', 40);
		if (!aiDraftingEnabled()) return fail(404, { values, persona, errors: { form: 'propose.ai.unavailable' } });
		if (!isVerified(user)) return fail(403, { values, persona, errors: { form: 'propose.unverified' } });
		if (user.isAi) return fail(403, { values, persona, errors: { form: 'vote.aiAccount' } });
		if (values.title.length < 5) {
			return fail(400, {
				values,
				persona,
				errors: { title: values.title ? 'error.too_short' : 'propose.ai.needTopic' }
			});
		}
		// Each draft costs an API call: a few per hour are plenty for writing one proposal.
		if (
			!rateLimit(`ai-draft:${user.id}`, 10, 60 * 60_000) ||
			!rateLimit(`ai-draft-day:${user.id}`, 30, 24 * 60 * 60_000)
		) {
			return fail(429, { values, persona, errors: { form: 'propose.ai.limit' } });
		}
		try {
			const area = values.categoryId
				? (await listCategories()).find((c) => c.id === values.categoryId)?.name
				: undefined;
			const draft = await draftProposal({ topic: values.title, notes: values.body, persona, area });
			return { values: { ...values, summary: draft.summary, body: draft.body }, persona: draft.persona, drafted: true };
		} catch (err) {
			console.error('[ai] drafting failed:', err instanceof Error ? err.message : err);
			return fail(502, { values, persona, errors: { form: 'propose.ai.failed' } });
		}
	}
};
