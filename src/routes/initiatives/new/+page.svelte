<script lang="ts">
	import { untrack } from 'svelte';
	import Callout from '#lib/components/Callout.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import type { SubmitFunction } from '$app/forms';
	import { enhanced } from '#lib/forms.js';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);
	let drafting = $state(false);

	let title = $state(untrack(() => form?.values?.title ?? ''));
	let summary = $state(untrack(() => form?.values?.summary ?? ''));
	let body = $state(untrack(() => form?.values?.body ?? ''));

	// A finished AI draft fills summary and text (the form is not reset after drafting).
	$effect(() => {
		if (form && 'drafted' in form && form.drafted) {
			untrack(() => {
				summary = form.values.summary;
				body = form.values.body;
			});
		}
	});

	const submit: SubmitFunction = ({ action }) => {
		busy = true;
		drafting = action.search.includes('draft');
		return async ({ result, update }) => {
			await update({ reset: result.type === 'success' && !drafting });
			busy = drafting = false;
		};
	};

	const err = (field: string) => {
		const key = (form?.errors as Record<string, string> | undefined)?.[field];
		return key ? t(key as MessageKey) : '';
	};
	const selected = $derived(
		form?.values?.categoryId ?? data.categories.find((c) => c.slug === data.preselect)?.id ?? ''
	);
	const grouped = $derived(
		Object.entries(Object.groupBy(data.categories, (c) => c.scope) as Record<string, typeof data.categories>)
	);
	const verified = $derived(!!data.user?.verified);
	let chosenId = $state(untrack(() => String(selected)));
	const chosen = $derived(data.categories.find((c) => String(c.id) === chosenId));
	const languageHint = $derived(
		!chosen
			? ''
			: chosen.scope === 'global'
				? t('propose.languageGlobal')
				: chosen.scope !== 'supranational'
					? t('propose.languageLocal', {
							place: chosen.countryCode ? i18n().country(chosen.countryCode) : chosen.name
						})
					: ''
	);
</script>

<svelte:head><title>{t('propose.title')} · {t('meta.title')}</title></svelte:head>

<div class="container">
	<header class="page-head">
		<p class="eyebrow"><a href="/initiatives">{t('nav.explore')}</a></p>
		<h1>{t('propose.title')}</h1>
		<p class="lead">{t('propose.lead')}</p>
	</header>

	<div class="layout-aside">
		<form method="POST" action="?/publish" class="card" novalidate {@attach enhanced(submit)}>
			{#if !verified}
				<div class="gap">
					<Callout type="warn">{t('propose.unverified')} <a href="/dashboard">{t('nav.dashboard')}</a></Callout>
				</div>
			{/if}
			{#if err('form')}
				<div class="gap"><Callout type="error">{err('form')}</Callout></div>
			{/if}

			<div class="field">
				<label for="title">{t('propose.titleLabel')}</label>
				<input
					id="title"
					name="title"
					required
					maxlength="140"
					bind:value={title}
					aria-invalid={!!err('title')}
					aria-describedby="title-hint"
				/>
				{#if err('title')}<span class="error-text">{err('title')}</span>{/if}
				<span class="hint row between" id="title-hint">
					<span>{t('propose.titleHint')}</span>
					<span class="tabular">{t('propose.counter', { count: 140 - title.length })}</span>
				</span>
			</div>

			<div class="field">
				<label for="categoryId">{t('propose.categoryLabel')}</label>
				<select
					id="categoryId"
					name="categoryId"
					required
					aria-invalid={!!err('categoryId')}
					aria-describedby="category-hint"
					onchange={(e) => (chosenId = e.currentTarget.value)}
				>
					<option value="" disabled selected={!selected}>{t('propose.choose')}</option>
					{#each grouped as [scope, cats] (scope)}
						<optgroup label={t(`scope.${scope}` as MessageKey)}>
							{#each cats as c (c.id)}
								<option value={c.id} selected={c.id === Number(selected)}>
									{c.countryCode ? `${flag(c.countryCode)} ` : ''}{c.name}
								</option>
							{/each}
						</optgroup>
					{/each}
				</select>
				{#if err('categoryId')}<span class="error-text">{err('categoryId')}</span>{/if}
				<span class="hint" id="category-hint" aria-live="polite">
					{#if languageHint}<Icon name="languages" size={14} /> {languageHint}{/if}
				</span>
			</div>

			{#if data.ai}
				<!-- AI drafting assistant (as in the legacy app): title = topic, text field = optional notes. -->
				<section class="ai-assistant field" aria-labelledby="ai-h">
					<h2 class="h5 row" id="ai-h"><Icon name="sparkles" size={18} /> {t('propose.ai.title')}</h2>
					<p class="small muted">{t('propose.ai.lead')}</p>
					<div class="ai-row">
						<label class="sr-only" for="persona">{t('propose.ai.persona')}</label>
						<select id="persona" name="persona">
							{#each data.ai.personas as p (p.key)}
								<option value={p.key} selected={p.key === (form?.persona ?? 'neutral')}>
									{p.name} – {p.description}
								</option>
							{/each}
						</select>
						<button class="btn" formaction="?/draft" formnovalidate disabled={busy || !verified}>
							<Icon name="sparkles" size={16} />
							{drafting ? t('propose.ai.working') : t('propose.ai.generate')}
						</button>
					</div>
					{#if form && 'drafted' in form && form.drafted}
						<div class="gap-top"><Callout type="success">{t('propose.ai.done')}</Callout></div>
					{/if}
					<p class="xsmall muted">{t('propose.ai.privacy')}</p>
				</section>
			{/if}

			<div class="field">
				<label for="summary">
					{t('propose.summaryLabel')} <span class="muted small">({t('common.optional')})</span>
				</label>
				<textarea
					id="summary"
					name="summary"
					rows="2"
					maxlength="280"
					bind:value={summary}
					aria-invalid={!!err('summary')}
					aria-describedby="summary-hint"></textarea>
				{#if err('summary')}<span class="error-text">{err('summary')}</span>{/if}
				<span class="hint row between" id="summary-hint">
					<span>{t('propose.summaryHint')}</span>
					<span class="tabular">{t('propose.counter', { count: 280 - summary.length })}</span>
				</span>
			</div>

			<div class="field">
				<label for="body">{t('propose.bodyLabel')}</label>
				<textarea
					id="body"
					name="body"
					rows="12"
					required
					bind:value={body}
					aria-invalid={!!err('body')}
					aria-describedby="body-hint"></textarea>
				{#if err('body')}<span class="error-text">{err('body')}</span>{/if}
				<span class="hint" id="body-hint">{t('propose.bodyHint')}</span>
			</div>

			<div class="field">
				<label for="sourceUrl">{t('propose.sourceLabel')}</label>
				<input
					id="sourceUrl"
					name="sourceUrl"
					type="url"
					inputmode="url"
					placeholder="https://"
					value={form?.values?.sourceUrl ?? ''}
					aria-invalid={!!err('sourceUrl')}
				/>
				{#if err('sourceUrl')}<span class="error-text">{err('sourceUrl')}</span>{/if}
			</div>

			<p class="small muted">{t('propose.rules')}</p>
			<button class="btn primary lg" disabled={busy || !verified}>
				<Icon name="megaphone" size={18} />
				{t('propose.submit')}
			</button>
		</form>

		<aside class="sticky">
			<div class="card">
				<h2 class="h4">{t('propose.next')}</h2>
				<ol class="steps">
					<li>{t('propose.next.1')}</li>
					<li>{t('propose.next.2')}</li>
					<li>{t('propose.next.3')}</li>
				</ol>
				<a class="small" href="/about#lifecycle">{t('nav.about')} →</a>
			</div>
		</aside>
	</div>
</div>

<style>
	.ai-assistant {
		padding: 1rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	.ai-assistant h2 {
		gap: 0.4rem;
		margin: 0 0 0.25rem;
	}
	.ai-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-block: 0.6rem;
	}
	.ai-row select {
		flex: 1 1 16rem;
		min-width: 0;
	}
	.gap-top {
		margin-top: 0.6rem;
	}
	.steps {
		padding-inline-start: 1.2rem;
		display: grid;
		gap: 0.6rem;
		color: var(--ink-2);
		font-size: 0.93rem;
	}
</style>
