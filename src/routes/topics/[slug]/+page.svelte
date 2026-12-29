<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import DelegateForm from '#lib/components/DelegateForm.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import InitiativeCard from '#lib/components/InitiativeCard.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { enhanced } from '#lib/forms.js';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	const c = $derived(data.category);
	const delegate = $derived(data.topicDelegate);
</script>

<svelte:head><title>{c.name} · {t('meta.title')}</title></svelte:head>

<div class="container">
	<header class="page-head">
		<p class="eyebrow"><a href="/topics">{t('topics.title')}</a> · {t(`scope.${c.scope}` as MessageKey)}</p>
		<h1>
			{#if c.countryCode}<span aria-hidden="true">{flag(c.countryCode)}</span>{/if}
			{c.name}
		</h1>
		{#if c.description}<p class="lead">{c.description}</p>{/if}
		{#if data.user}
			<form method="POST" action="?/subscribe" {@attach enhanced()}>
				<input type="hidden" name="on" value={data.subscribed ? '0' : '1'} />
				<button
					class={['btn', 'sm', data.subscribed && 'primary']}
					title={data.subscribed ? t('topics.unsubscribe') : undefined}
				>
					<Icon name={data.subscribed ? 'check' : 'bell'} size={16} />
					{data.subscribed ? t('topics.subscribedLabel') : t('topics.subscribe')}
				</button>
			</form>
		{/if}
	</header>

	<div class="layout-aside">
		<div>
			<div class="row between bar">
				<nav class="chips" aria-label={c.name}>
					<a class="chip" href="?" aria-current={data.show === 'open' ? 'page' : undefined}>{t('topics.showOpen')}</a>
					<a class="chip" href="?show=decided" aria-current={data.show === 'decided' ? 'page' : undefined}>
						{t('topics.showDecided')}
					</a>
				</nav>
				<a class="btn sm" href="/initiatives/new?topic={c.slug}">
					<Icon name="plus" size={16} />
					{t('topics.propose')}
				</a>
			</div>
			{#if data.list.items.length}
				<div class="grid grid-2">
					{#each data.list.items as item (item.id)}<InitiativeCard {item} />{/each}
				</div>
				<Pagination page={data.list.page} pages={data.list.pages} />
			{:else}
				<div class="empty">
					<Icon name="layers" size={32} />
					<p>{t(data.show === 'open' ? 'topics.emptyOpen' : 'topics.emptyDecided')}</p>
				</div>
			{/if}
		</div>

		<aside class="sticky">
			<section class="card">
				<h2 class="h4 row" style="gap:.5rem"><Icon name="delegate" size={20} /> {t('topics.delegate')}</h2>
				{#if !data.user}
					<p class="small muted">{t('topics.delegateLead')}</p>
					<a class="btn primary block" href="/login?next=/topics/{c.slug}">{t('topics.loginToDelegate')}</a>
				{:else}
					{#if delegate}
						<div class="current row">
							<Avatar name={delegate.displayName} seed={delegate.username} size={36} />
							<span class="small">
								{t('topics.yourDelegate')}:
								<a href="/u/{delegate.username}"><strong>{delegate.displayName}</strong></a>
							</span>
						</div>
						<form method="POST" action="?/undelegate" {@attach enhanced()}>
							<button class="link-btn small">{t('delegations.remove')}</button>
						</form>
					{:else}
						<p class="small muted">{t('topics.delegateLead')}</p>
						{#if data.platformDelegate}
							<p class="small">
								<Icon name="info" size={14} />
								{t('topics.inherited', { name: data.platformDelegate.displayName })}
							</p>
						{/if}
					{/if}
					<details open={!delegate || !!form?.delegateError}>
						<summary class="small">{delegate ? t('delegations.add') : t('topics.delegate')}</summary>
						<DelegateForm
							action="?/delegate"
							id="topic-delegate"
							value={form?.delegate ?? ''}
							error={form?.delegateError}
							suggestions={data.suggestions}
						/>
					</details>
				{/if}
			</section>
		</aside>
	</div>
</div>

<style>
	.bar {
		margin-bottom: 1rem;
	}
	.current {
		gap: 0.6rem;
		margin-bottom: 0.4rem;
	}
	details summary {
		cursor: pointer;
		color: var(--primary);
		font-weight: 600;
		margin: 0.6rem 0;
	}
</style>
