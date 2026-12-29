<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { enhanced } from '#lib/forms.js';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const ORDER = ['global', 'supranational', 'national', 'regional', 'local'];
	const groups = $derived(
		ORDER.map((scope) => ({ scope, items: data.categories.filter((c) => c.scope === scope) })).filter(
			(g) => g.items.length
		)
	);
	const subscribedCount = $derived(data.categories.filter((c) => c.subscribed).length);
</script>

<svelte:head><title>{t('topics.title')} · {t('meta.title')}</title></svelte:head>

<div class="container">
	<header class="page-head">
		<h1>{t('topics.title')}</h1>
		<p class="lead">{t('topics.lead')}</p>
		{#if data.user}
			<p class="small muted row" style="gap:.4rem">
				<Icon name="bell" size={16} />
				{t('topics.subscriptions', { count: subscribedCount })}
			</p>
		{/if}
		{#if data.platformDelegate}
			<p class="small muted row" style="gap:.4rem">
				<Icon name="delegate" size={16} />
				{t('topics.platformDelegate', { name: data.platformDelegate })}
				<a href="/delegations">{t('nav.delegations')}</a>
			</p>
		{/if}
	</header>

	{#each groups as group (group.scope)}
		<section class="section tight">
			<h2 class="eyebrow">{t(`scope.${group.scope}` as MessageKey)}</h2>
			<ul class="topics grid grid-3">
				{#each group.items as c (c.id)}
					<li class={['card', 'topic', c.subscribed && 'on']}>
						<span class="icon" aria-hidden="true">
							{#if c.countryCode}{flag(c.countryCode)}{:else}<Icon name="globe" size={22} />{/if}
						</span>
						<span class="body">
							<a class="name" href="/topics/{c.slug}"><strong>{c.name}</strong></a>
							{#if c.description}<span class="small muted desc">{c.description}</span>{/if}
							<span class="xsmall meta">
								<span class={['count', c.open > 0 && 'live']}>{t('topics.open', { count: c.open })}</span>
								<span class="muted">· {t('topics.total', { count: c.total })}</span>
							</span>
							{#if c.delegate}
								<span class="xsmall delegate"><Icon name="delegate" size={13} /> {c.delegate}</span>
							{/if}
						</span>
						{#if data.user}
							<form class="sub" method="POST" action="?/subscribe" {@attach enhanced()}>
								<input type="hidden" name="topic" value={c.slug} />
								<input type="hidden" name="on" value={c.subscribed ? '0' : '1'} />
								<button
									class={['btn', 'sm', c.subscribed && 'primary']}
									title={c.subscribed ? t('topics.unsubscribe') : undefined}
								>
									<Icon name={c.subscribed ? 'check' : 'plus'} size={14} />
									{c.subscribed ? t('topics.subscribedLabel') : t('topics.subscribe')}
									<span class="sr-only">{c.name}</span>
								</button>
							</form>
						{:else}
							<Icon name="chevronRight" size={18} />
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>

<style>
	.topics {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.topic {
		position: relative;
		display: flex;
		align-items: flex-start;
		gap: 0.9rem;
		height: 100%;
		color: var(--ink);
		transition:
			box-shadow 0.2s,
			transform 0.2s;
	}
	.topic:hover {
		box-shadow: var(--shadow);
		transform: translateY(-2px);
	}
	.topic.on {
		border-color: var(--primary);
	}
	/* The whole card links to the topic; the subscribe button sits above the link. */
	.name {
		color: var(--ink);
		text-decoration: none;
	}
	.name::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
	}
	.sub {
		position: relative;
		flex: none;
	}
	.topic > :global(svg:last-child) {
		color: var(--ink-3);
		margin-top: 0.2rem;
		flex: none;
	}
	.icon {
		display: grid;
		place-items: center;
		width: 2.6rem;
		height: 2.6rem;
		border-radius: 0.8rem;
		background: var(--surface-2);
		color: var(--primary);
		font-size: 1.4rem;
		flex: none;
	}
	.body {
		display: grid;
		gap: 0.25rem;
		flex: 1;
		min-width: 0;
	}
	.desc {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.count.live {
		color: var(--primary);
		font-weight: 650;
	}
	.delegate {
		color: var(--primary);
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
	}
</style>
