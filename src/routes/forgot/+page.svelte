<script lang="ts">
	import { enhanced } from '#lib/forms.js';
	import AuthShell from '#lib/components/AuthShell.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import { useI18n } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
</script>

<svelte:head><title>{t('auth.forgot.title')} · {t('meta.title')}</title></svelte:head>

<AuthShell title={t('auth.forgot.title')} lead={t('auth.forgot.lead')}>
	{#if form?.sent}
		<Callout type="success">{t('auth.forgot.sent')}</Callout>
	{:else}
		<form method="POST" {@attach enhanced()}>
			{#if form?.rateLimited}
				<div class="gap"><Callout type="error">{t('auth.rateLimited')}</Callout></div>
			{/if}
			<div class="field">
				<label for="email">{t('auth.email')}</label>
				<input id="email" name="email" type="email" autocomplete="email" required />
			</div>
			<button class="btn primary block lg">{t('auth.forgot.submit')}</button>
			{#if data.devMail}<p class="xsmall muted center">{t('auth.devMail')}</p>{/if}
		</form>
	{/if}

	{#snippet footer()}
		<a href="/login">{t('common.back')}</a>
	{/snippet}
</AuthShell>

<style>
	.gap {
		margin-bottom: 1rem;
	}
	.center {
		text-align: center;
		margin-top: 0.75rem;
	}
</style>
