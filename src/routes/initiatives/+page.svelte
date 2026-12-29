<script lang="ts">
	import { goto } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import InitiativeCard from '#lib/components/InitiativeCard.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const tabs = $derived([
		{ value: '', label: t('stage.all') },
		{ value: 'open', label: t('stage.open') },
		{ value: 'ballot', label: t('stage.ballot') },
		{ value: 'proposal', label: t('stage.proposal') },
		{ value: 'adopted', label: t('stage.adopted') },
		{ value: 'rejected', label: t('stage.rejected') }
	]);

	const tabHref = (stage: string) => {
		const params = new URLSearchParams();
		if (stage) params.set('stage', stage);
		if (data.filters.topic) params.set('topic', data.filters.topic);
		if (data.filters.q) params.set('q', data.filters.q);
		const qs = params.toString();
		return qs ? `?${qs}` : '/initiatives';
	};

	const grouped = $derived(
		Object.entries(Object.groupBy(data.categories, (c) => c.scope) as Record<string, typeof data.categories>)
	);

	let formEl: HTMLFormElement | undefined = $state();
	const autoSubmit = () => formEl?.requestSubmit();

	function submit(event: SubmitEvent) {
		event.preventDefault();
		const params = new URLSearchParams();
		for (const [k, v] of new FormData(formEl)) if (typeof v === 'string' && v) params.set(k, v);
		const qs = params.toString();
		goto(qs ? `?${qs}` : '/initiatives', { reset: false });
	}
	const filtered = $derived(!!(data.filters.q || data.filters.topic || data.filters.stage));
</script>

<svelte:head><title>{t('explore.title')} · {t('meta.title')}</title></svelte:head>

<div class="container">
	<header class="page-head">
		<h1>{t('explore.title')}</h1>
		<p class="lead">{t('explore.lead')}</p>
	</header>

	<nav class="chips scroll tabs" aria-label={t('stage.all')}>
		{#each tabs as tab (tab.value)}
			<a class="chip" href={tabHref(tab.value)} aria-current={data.filters.stage === tab.value ? 'page' : undefined}>
				{tab.label}
			</a>
		{/each}
	</nav>

	<form class="filters card flat" bind:this={formEl} onsubmit={submit} role="search">
		{#if data.filters.stage}<input type="hidden" name="stage" value={data.filters.stage} />{/if}
		<div class="search">
			<Icon name="search" size={18} />
			<label class="sr-only" for="q">{t('explore.search')}</label>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				id="q"
				name="q"
				type="search"
				placeholder={t('explore.searchPlaceholder')}
				value={data.filters.q}
				autofocus={data.focusSearch}
			/>
		</div>
		<div class="field-inline">
			<label for="topic">{t('explore.category')}</label>
			<select id="topic" name="topic" onchange={autoSubmit}>
				<option value="">{t('explore.allCategories')}</option>
				{#each grouped as [scope, cats] (scope)}
					<optgroup label={t(`scope.${scope}` as MessageKey)}>
						{#each cats as c (c.slug)}
							<option value={c.slug} selected={c.slug === data.filters.topic}>
								{c.countryCode ? `${flag(c.countryCode)} ` : ''}{c.name}
							</option>
						{/each}
					</optgroup>
				{/each}
			</select>
		</div>
		<div class="field-inline">
			<label for="sort">{t('explore.sort')}</label>
			<select id="sort" name="sort" onchange={autoSubmit}>
				{#each ['new', 'popular', 'closing', 'discussed', 'decided'] as s (s)}
					<option value={s} selected={s === data.filters.sort}>{t(`explore.sort.${s}` as MessageKey)}</option>
				{/each}
			</select>
		</div>
		<button class="btn primary">{t('explore.apply')}</button>
	</form>

	<div class="row between result-line small muted">
		<span aria-live="polite">{t('explore.results', { count: i18n().number(data.total) })}</span>
		{#if filtered}<a href="/initiatives">{t('explore.reset')}</a>{/if}
	</div>
	{#if data.subscribedOnly}
		<p class="xsmall muted row" style="gap:.3rem">
			<Icon name="bell" size={13} />
			{t('feed.subscribedOnly')}
			<a href="/topics">{t('feed.manage')}</a>
		</p>
	{/if}

	{#if data.items.length}
		<div class="grid grid-3">
			{#each data.items as item (item.id)}<InitiativeCard {item} />{/each}
		</div>
		<Pagination page={data.page} pages={data.pages} />
	{:else}
		<div class="empty">
			<Icon name="search" size={32} />
			<p>{t('explore.empty')}</p>
			<a class="btn sm" href="/initiatives">{t('explore.reset')}</a>
		</div>
	{/if}
</div>

<style>
	.tabs {
		margin-bottom: 1rem;
	}
	.filters {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1.2fr) minmax(0, 1fr) auto;
		gap: 0.75rem;
		align-items: end;
		padding: 0.9rem;
	}
	.search {
		position: relative;
		color: var(--ink-3);
	}
	.search :global(svg) {
		position: absolute;
		inset-inline-start: 0.8rem;
		top: 50%;
		transform: translateY(-50%);
		pointer-events: none;
	}
	.search input {
		padding-inline-start: 2.5rem;
	}
	.field-inline {
		display: grid;
		gap: 0.2rem;
	}
	.field-inline label {
		font-size: 0.75rem;
		font-weight: 650;
		color: var(--ink-3);
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.result-line {
		margin: 1.25rem 0 1rem;
	}
	@media (max-width: 860px) {
		.filters {
			grid-template-columns: 1fr 1fr;
		}
		.search {
			grid-column: 1 / -1;
		}
		.filters .btn {
			grid-column: 1 / -1;
		}
	}
</style>
