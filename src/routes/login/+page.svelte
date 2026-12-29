<script lang="ts">
	import { busySubmit, enhanced } from '#lib/forms.js';
	import AuthShell from '#lib/components/AuthShell.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import DiscordButton from '#lib/components/DiscordButton.svelte';
	import { useI18n } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);
</script>

<svelte:head><title>{t('nav.login')} · {t('meta.title')}</title></svelte:head>

<AuthShell title={t('auth.login.title')} lead={t('auth.login.lead')}>
	<form method="POST" {@attach enhanced(busySubmit((b) => (busy = b)))}>
		{#if form?.error}
			<div class="gap"><Callout type="error">{t(form.error)}</Callout></div>
		{/if}
		<input type="hidden" name="next" value={data.next} />
		<div class="field">
			<label for="login">{t('auth.login.name')}</label>
			<input
				id="login"
				name="login"
				autocomplete="username"
				required
				value={form?.login ?? ''}
				autocapitalize="none"
				spellcheck="false"
			/>
		</div>
		<div class="field">
			<div class="row between">
				<label for="password" class="label">{t('auth.password')}</label>
				<a class="small" href="/forgot">{t('auth.login.forgot')}</a>
			</div>
			<input id="password" name="password" type="password" autocomplete="current-password" required />
		</div>
		<button class="btn primary block lg" disabled={busy}>{t('auth.login.submit')}</button>
	</form>
	{#if data.discordLogin}
		<p class="or-divider"><span>{t('auth.or')}</span></p>
		<DiscordButton href={`/auth/discord?next=${encodeURIComponent(data.next || '/dashboard')}`} />
	{/if}

	{#snippet footer()}
		{t('auth.login.noAccount')} <a href="/register">{t('nav.register')}</a>
	{/snippet}
</AuthShell>

<style>
	.gap {
		margin-bottom: 1rem;
	}
</style>
