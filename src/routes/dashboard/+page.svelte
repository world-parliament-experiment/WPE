<script lang="ts">
	import Callout from '#lib/components/Callout.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import InitiativeCard from '#lib/components/InitiativeCard.svelte';
	import { busySubmit, enhanced } from '#lib/forms.js';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);

	type Status = (typeof data.open)[number]['status'];
	const statusLabel = (s: Status): { label: string; tone: 'yes' | 'muted' | 'info' } =>
		s.kind === 'voted'
			? { label: t('dashboard.status.voted'), tone: 'yes' }
			: s.kind === 'delegated'
				? { label: t('dashboard.status.delegated', { name: s.name }), tone: 'info' }
				: { label: t('dashboard.status.none'), tone: 'muted' };
</script>

<svelte:head><title>{t('nav.dashboard')} · {t('meta.title')}</title></svelte:head>

<div class="container">
	<header class="page-head row between">
		<div>
			<h1>{t('dashboard.title', { name: data.user?.displayName ?? '' })}</h1>
			<p class="lead">{t('dashboard.lead')}</p>
		</div>
		<nav class="row quick" aria-label={t('nav.dashboard')}>
			<a class="btn sm" href="/delegations"><Icon name="delegate" size={16} /> {t('dashboard.quick.delegations')}</a>
			<a class="btn sm" href="/initiatives/new"><Icon name="plus" size={16} /> {t('dashboard.quick.propose')}</a>
			<a class="btn sm ghost" href="/u/{data.user?.username}">
				<Icon name="user" size={16} />
				{t('dashboard.quick.profile')}
			</a>
		</nav>
	</header>

	{#if data.user && !data.user.emailVerified}
		<div class="gap">
			<Callout type="warn">
				{t('dashboard.verify')}
				<form method="POST" action="?/resend" class="inline" {@attach enhanced(busySubmit((b) => (busy = b)))}>
					<button class="link-btn" disabled={busy}>{t('dashboard.resend')}</button>
				</form>
				{#if form?.error}<span class="error-text">{t(form.error as MessageKey)}</span>{/if}
			</Callout>
		</div>
	{/if}
	{#if data.user?.needsPhone}
		<div class="gap">
			<Callout type="warn">
				{t('dashboard.verifyPhone')}
				<a href="/verify/phone">{t('phone.title')} →</a>
			</Callout>
		</div>
	{/if}

	<section class="section tight">
		<div class="section-head row between">
			<div>
				<h2>{t('dashboard.openBallots')}</h2>
				<p class="xsmall muted row" style="gap:.3rem"><Icon name="lock" size={13} /> {t('dashboard.privateStatus')}</p>
				<p class="xsmall muted row" style="gap:.3rem">
					<Icon name="bell" size={13} />
					{t('feed.subscribedOnly')}
					<a href="/topics">{t('feed.manage')}</a>
				</p>
			</div>
			<a href="/initiatives?stage=open">{t('dashboard.allOpen')} →</a>
		</div>
		{#if data.open.length}
			<div class="grid grid-3">
				{#each data.open as { item, status } (item.id)}
					<InitiativeCard {item} status={statusLabel(status)} />
				{/each}
			</div>
		{:else}
			<div class="empty">
				<Icon name="vote" size={32} />
				<p>{t('dashboard.nothingOpen')}</p>
			</div>
		{/if}
	</section>

	<section class="section tight">
		<div class="section-head"><h2>{t('dashboard.following')}</h2></div>
		{#if data.followed.length}
			<div class="grid grid-3">
				{#each data.followed as item (item.id)}<InitiativeCard {item} />{/each}
			</div>
		{:else}
			<div class="empty">
				<Icon name="bell" size={32} />
				<p>{t('dashboard.followingNone')}</p>
			</div>
		{/if}
	</section>

	<section class="section tight">
		<div class="section-head"><h2>{t('dashboard.mine')}</h2></div>
		{#if data.mine.length}
			<div class="grid grid-3">
				{#each data.mine as item (item.id)}<InitiativeCard {item} />{/each}
			</div>
		{:else}
			<div class="empty">
				<Icon name="megaphone" size={32} />
				<p>{t('dashboard.mineNone')}</p>
				<a class="btn primary sm" href="/initiatives/new">{t('dashboard.quick.propose')}</a>
			</div>
		{/if}
	</section>
</div>

<style>
	.page-head {
		align-items: flex-end;
		gap: 1rem;
	}
	.quick {
		gap: 0.5rem;
	}
	.inline {
		display: inline;
	}
</style>
