<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
</script>

<svelte:head><title>{t('admin.audit')} · {t('admin.title')}</title></svelte:head>

<h1>{t('admin.audit')}</h1>
<p class="small muted">{t('admin.auditLead')}</p>

<div class="table-wrap card flat">
	<table>
		<thead>
			<tr>
				<th>{t('admin.when')}</th>
				<th>{t('admin.who')}</th>
				<th>{t('admin.what')}</th>
			</tr>
		</thead>
		<tbody>
			{#each data.entries as e (e.id)}
				<tr>
					<td class="small nowrap" title={i18n().dateTime(e.createdAt)}>{i18n().relative(e.createdAt)}</td>
					<td class="small">{e.actor ? `@${e.actor}` : 'system'}</td>
					<td class="small">
						<code>{e.action}</code>
						{#if e.entityId}<span class="muted">{e.entity} #{e.entityId}</span>{/if}
						{#if e.details}<span class="xsmall muted details">{JSON.stringify(e.details)}</span>{/if}
					</td>
				</tr>
			{:else}
				<tr><td colspan="3" class="muted">{t('admin.nothing')}</td></tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.nowrap {
		white-space: nowrap;
	}
	.details {
		display: block;
		overflow-wrap: anywhere;
	}
</style>
