<script lang="ts">
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { busySubmit, enhanced } from '#lib/forms.js';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);

	const stats = $derived([
		{ key: 'admin.stat.citizens', value: data.stats.citizens, icon: 'users' },
		{ key: 'admin.stat.openBallots', value: data.stats.open_ballots, icon: 'vote' },
		{ key: 'admin.stat.proposals', value: data.stats.proposals, icon: 'megaphone' },
		{ key: 'admin.stat.adopted', value: data.stats.adopted, icon: 'landmark' },
		{ key: 'admin.stat.delegations', value: data.stats.delegations, icon: 'delegate' }
	] satisfies { key: MessageKey; value: number; icon: IconName }[]);
	const todo = $derived([
		{ key: 'admin.stat.reported', value: data.counts.reported, href: '/admin/comments' },
		{ key: 'admin.stat.hidden', value: data.counts.hiddenInitiatives, href: '/admin/initiatives?hidden=1' },
		{ key: 'admin.stat.unverified', value: data.counts.unverified, href: data.isAdmin ? '/admin/users' : null }
	] satisfies { key: MessageKey; value: number; href: string | null }[]);
</script>

<svelte:head><title>{t('admin.overview')} · {t('admin.title')}</title></svelte:head>

<h1>{t('admin.overview')}</h1>

<div class="grid stats">
	{#each stats as s (s.key)}
		<div class="card stat">
			<Icon name={s.icon} size={20} />
			<span class="stat-num">{i18n().number(s.value)}</span>
			<span class="small muted">{t(s.key)}</span>
		</div>
	{/each}
</div>

<div class="grid grid-2 section tight">
	<section class="card">
		<h2 class="h4">{t('admin.comments')}</h2>
		<ul class="list">
			{#each todo as item (item.key)}
				<li class="row between">
					{#if item.href}<a href={item.href}>{t(item.key)}</a>{:else}<span>{t(item.key)}</span>{/if}
					<span class={['badge', item.value > 0 && item.key !== 'admin.stat.unverified' ? 'rejected' : 'hidden']}>
						{i18n().number(item.value)}
					</span>
				</li>
			{/each}
		</ul>
	</section>
	{#if data.isAdmin}
		<section class="card">
			<h2 class="h4">{t('admin.runLifecycle')}</h2>
			<p class="small muted">{t('admin.lifecycleLead')}</p>
			<form method="POST" action="?/lifecycle" {@attach enhanced(busySubmit((b) => (busy = b)))}>
				<button class="btn primary" disabled={busy}><Icon name="clock" size={16} /> {t('admin.runLifecycle')}</button>
			</form>
		</section>
	{/if}
</div>

<style>
	.stats {
		grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
	}
	.stat {
		display: grid;
		gap: 0.2rem;
		color: var(--primary);
	}
	.stat .stat-num {
		color: var(--ink);
	}
</style>
