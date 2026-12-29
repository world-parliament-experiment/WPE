<script lang="ts">
	import { enhanced } from '#lib/forms.js';
	import AuthShell from '#lib/components/AuthShell.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import { useI18n } from '#lib/i18n/index.js';

	let { form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
</script>

<svelte:head>
	<title>{t('auth.reset.title')} · {t('meta.title')}</title>
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<AuthShell title={t('auth.reset.title')}>
	<form method="POST" {@attach enhanced()}>
		{#if form?.error}
			<div class="gap"><Callout type="error">{t(form.error)}</Callout></div>
		{/if}
		<div class="field">
			<label for="password">{t('settings.newPassword')}</label>
			<input id="password" name="password" type="password" autocomplete="new-password" minlength="10" required />
			<span class="hint">{t('auth.passwordHint')}</span>
		</div>
		<button class="btn primary block lg">{t('auth.reset.submit')}</button>
	</form>
</AuthShell>

<style>
	.gap {
		margin-bottom: 1rem;
	}
</style>
