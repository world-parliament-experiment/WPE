import { fail, redirect } from '@sveltejs/kit';
import { isVerified } from '#lib/server/auth.js';
import { setFlash } from '#lib/server/flash.js';
import { int, requireUser, str } from '#lib/server/forms.js';
import { ContentRejected, createInitiative } from '#lib/server/initiatives.js';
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
		preselect: event.url.searchParams.get('topic') ?? ''
	};
};

export const actions: Actions = {
	default: async (event) => {
		const user = requireUser(event);
		const form = await event.request.formData();
		const values = {
			title: str(form, 'title', 200),
			summary: str(form, 'summary', 400),
			body: str(form, 'body', 20_000),
			categoryId: int(form, 'categoryId'),
			sourceUrl: str(form, 'sourceUrl', 500)
		};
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
	}
};
