<script lang="ts">
	import AuthShell from '#lib/components/AuthShell.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import { useI18n } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
</script>

<svelte:head>
	<title>{t('settings.danger')} · {t('meta.title')}</title>
	<meta name="referrer" content="no-referrer" />
	<meta name="robots" content="noindex" />
</svelte:head>

<AuthShell title={t('settings.danger')}>
	{#if !data.valid || form?.error}
		<Callout type="error">{t('auth.verify.invalid')}</Callout>
	{:else}
		<!-- No enhancement: the deletion signs the person out and redirects to the home page. -->
		<form method="POST" class="stack">
			<p class="small">{t('settings.dangerText')}</p>
			<label class="check">
				<input type="checkbox" name="removeComments" />
				<span>{t('settings.removeComments')}</span>
			</label>
			<button class="btn danger block lg">{t('settings.delete')}</button>
		</form>
	{/if}
</AuthShell>
