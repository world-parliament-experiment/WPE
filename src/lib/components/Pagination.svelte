<script lang="ts">
	import { page as appPage } from '$app/state';
	import { useI18n } from '#lib/i18n/index.js';
	import Icon from './Icon.svelte';

	let { page, pages }: { page: number; pages: number } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const href = (p: number) => {
		const params = new URLSearchParams(appPage.url.search);
		if (p === 1) params.delete('page');
		else params.set('page', String(p));
		const qs = params.toString();
		return qs ? `?${qs}` : appPage.url.pathname;
	};
</script>

{#if pages > 1}
	<nav class="pager" aria-label={t('pager.page', { page, pages })}>
		{#if page > 1}
			<a class="btn sm" href={href(page - 1)} rel="prev"><Icon name="chevronLeft" size={16} /> {t('pager.prev')}</a>
		{:else}
			<span></span>
		{/if}
		<span class="small muted tabular">{t('pager.page', { page, pages })}</span>
		{#if page < pages}
			<a class="btn sm" href={href(page + 1)} rel="next">{t('pager.next')} <Icon name="chevronRight" size={16} /></a>
		{:else}
			<span></span>
		{/if}
	</nav>
{/if}

<style>
	.pager {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: 1rem;
		margin-top: 2rem;
	}
	.pager > :last-child {
		justify-self: end;
	}
</style>
