<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import StageBadge from '#lib/components/StageBadge.svelte';
	import { enhanced } from '#lib/forms.js';
	import { useI18n } from '#lib/i18n/index.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
</script>

<svelte:head><title>{t('admin.initiatives')} · {t('admin.title')}</title></svelte:head>

<div class="row between head">
	<div>
		<h1>{t('admin.initiatives')}</h1>
		<p class="small muted">{t('admin.initiativesLead')}</p>
	</div>
	<form method="GET" role="search" class="search">
		{#if data.onlyHidden}<input type="hidden" name="hidden" value="1" />{/if}
		<label class="sr-only" for="q">{t('explore.search')}</label>
		<input id="q" name="q" type="search" value={data.q} placeholder={t('explore.searchPlaceholder')} />
		<button class="btn"><Icon name="search" size={16} /></button>
	</form>
</div>

<nav class="chips gap">
	<a class="chip" href="?" aria-current={!data.onlyHidden ? 'page' : undefined}>{t('admin.showAll')}</a>
	<a class="chip" href="?hidden=1" aria-current={data.onlyHidden ? 'page' : undefined}>{t('admin.showHidden')}</a>
</nav>

<div class="table-wrap card flat">
	<table>
		<tbody>
			{#each data.items as item (item.id)}
				<tr>
					<td><StageBadge stage={item.stage} hidden={item.hidden} /></td>
					<td>
						<a href="/initiatives/{item.slug}">{item.title}</a>
						<span class="xsmall muted sub">{item.category.name} · {i18n().date(item.createdAt)}</span>
					</td>
					<td>
						<form method="POST" action="?/hide" {@attach enhanced()}>
							<input type="hidden" name="id" value={item.id} />
							<input type="hidden" name="hidden" value={item.hidden ? '0' : '1'} />
							<button class={['btn sm', item.hidden ? 'ghost' : 'danger']}>
								<Icon name={item.hidden ? 'eye' : 'bellOff'} size={15} />
								{item.hidden ? t('admin.unhide') : t('admin.hide')}
							</button>
						</form>
					</td>
				</tr>
			{:else}
				<tr><td class="muted">{t('admin.nothing')}</td></tr>
			{/each}
		</tbody>
	</table>
</div>
<Pagination page={data.page} pages={data.pages} />

<style>
	.head {
		gap: 1rem;
		margin-bottom: 1rem;
		align-items: flex-end;
	}
	.head h1 {
		margin: 0;
	}
	.search {
		display: flex;
		gap: 0.4rem;
		min-width: min(100%, 320px);
	}
	.search input {
		flex: 1;
	}
	.sub {
		display: block;
	}
	td:last-child {
		text-align: end;
		white-space: nowrap;
	}
</style>
