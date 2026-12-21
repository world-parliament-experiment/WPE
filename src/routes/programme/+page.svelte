<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { flag, useI18n } from '#lib/i18n/index.js';
	import { share } from '#lib/voting.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const resultOf = (item: (typeof data.items)[number]) => {
		const r = item.decision?.results;
		if (!r) return null;
		const cast = r.yes + r.no + r.abstain;
		return { yes: share(r.yes, r.yes + r.no), cast };
	};
</script>

<svelte:head><title>{t('programme.title')} · {t('meta.title')}</title></svelte:head>

<section class="hero">
	<img src="/images/earthrise.webp" alt="" width="1600" height="900" />
	<div class="container">
		<p class="eyebrow">{t('programme.count', { count: i18n().number(data.total) })}</p>
		<h1>{t('programme.title')}</h1>
		<p class="lead">{t('programme.lead')}</p>
	</div>
</section>

<div class="container narrow section tight">
	{#if data.items.length}
		<ol class="resolutions" start={(data.page - 1) * data.pageSize + 1}>
			{#each data.items as item (item.id)}
				{const result = $derived(resultOf(item))}
				<li class="card">
					<div class="meta xsmall muted row">
						<a href="/topics/{item.category.slug}">
							{#if item.category.countryCode}{flag(item.category.countryCode)}{/if}
							{item.category.name}
						</a>
						{#if item.decidedAt}<span>· {t('programme.adopted', { when: i18n().date(item.decidedAt) })}</span>{/if}
					</div>
					<h2 class="h4"><a href="/initiatives/{item.slug}">{item.title}</a></h2>
					<p class="small muted">{item.summary}</p>
					{#if result}
						<div class="row result small">
							<span class="yes">
								<Icon name="checkCircle" size={16} />
								{t('programme.yes', { percent: i18n().percent(result.yes) })}
							</span>
							<span class="muted">{t('programme.voters', { count: i18n().number(result.cast) })}</span>
						</div>
					{/if}
				</li>
			{/each}
		</ol>
		<Pagination page={data.page} pages={data.pages} />
	{:else}
		<div class="empty">
			<Icon name="landmark" size={32} />
			<p>{t('programme.empty')}</p>
			<a class="btn primary" href="/initiatives?stage=ballot">{t('home.hero.cta')}</a>
		</div>
	{/if}
</div>

<style>
	.hero {
		position: relative;
		color: #fff;
		background: var(--night);
		padding: 5rem 0 3.5rem;
		overflow: hidden;
		isolation: isolate;
	}
	.hero img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: center 35%;
		z-index: -1;
		opacity: 0.55;
	}
	.hero::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(180deg, rgb(11 16 51 / 20%), rgb(11 16 51 / 85%));
		z-index: -1;
	}
	.hero .eyebrow {
		color: #bfe9ff;
	}
	.hero h1 {
		font-size: clamp(2rem, 5vw, 3.2rem);
		max-width: 20ch;
	}
	.hero .lead {
		color: rgb(255 255 255 / 85%);
		max-width: 60ch;
	}
	.resolutions {
		display: grid;
		gap: 1rem;
		padding-inline-start: 2.2rem;
		margin: 0 0 1.5rem;
	}
	.resolutions > li::marker {
		color: var(--primary);
		font-weight: 800;
	}
	.resolutions h2 a {
		color: var(--ink);
		text-decoration: none;
	}
	.resolutions h2 a:hover {
		color: var(--primary);
	}
	.meta {
		gap: 0.35rem;
		margin-bottom: 0.4rem;
	}
	.meta a {
		color: inherit;
	}
	.result {
		gap: 1rem;
	}
	.yes {
		color: var(--yes);
		font-weight: 650;
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
	}
</style>
