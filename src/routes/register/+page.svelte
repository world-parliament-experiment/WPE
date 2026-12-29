<script lang="ts">
	import { busySubmit, enhanced } from '#lib/forms.js';
	import AuthShell from '#lib/components/AuthShell.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import DiscordButton from '#lib/components/DiscordButton.svelte';
	import { COUNTRY_CODES } from '#lib/countries.js';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);

	const err = (field: string) => {
		const code = form?.errors?.[field];
		return code ? t(`error.${code}` as MessageKey) : '';
	};
	const countries = $derived(
		COUNTRY_CODES.map((code) => ({ code, name: i18n().country(code) })).sort((a, b) =>
			a.name.localeCompare(b.name, i18n().locale)
		)
	);
</script>

<svelte:head><title>{t('nav.register')} · {t('meta.title')}</title></svelte:head>

<AuthShell title={t('auth.register.title')} lead={t('auth.register.lead')}>
	{#if !data.discord && data.discordLogin}
		<DiscordButton href="/auth/discord" />
		<p class="or-divider"><span>{t('auth.or')}</span></p>
	{/if}
	<form method="POST" novalidate {@attach enhanced(busySubmit((b) => (busy = b)))}>
		{#if form?.rateLimited}
			<div class="gap"><Callout type="error">{t('auth.rateLimited')}</Callout></div>
		{/if}
		{#if data.discord}
			<input type="hidden" name="discord" value="1" />
			<div class="gap">
				<Callout type="info">
					{t('auth.discord.as', { name: data.discord.name })}
					{t('auth.discord.phoneNote')}
				</Callout>
			</div>
		{/if}

		<div class="field">
			<label for="displayName">{t('auth.displayName')}</label>
			<input
				id="displayName"
				name="displayName"
				autocomplete="name"
				required
				maxlength="60"
				value={form?.values?.displayName ?? data.discord?.name ?? ''}
				aria-invalid={!!err('displayName')}
				aria-describedby="displayName-hint"
			/>
			{#if err('displayName')}<span class="error-text">{err('displayName')}</span>{/if}
			<span class="hint" id="displayName-hint">{t('auth.displayNameHint')}</span>
		</div>

		<div class="field">
			<label for="username">{t('auth.username')}</label>
			<input
				id="username"
				name="username"
				autocomplete="username"
				autocapitalize="none"
				spellcheck="false"
				required
				pattern="[a-zA-Z0-9_.\-]{'{3,32}'}"
				value={form?.values?.username ?? data.discord?.username ?? ''}
				aria-invalid={!!err('username')}
				aria-describedby="username-hint"
			/>
			{#if err('username')}<span class="error-text">{err('username')}</span>{/if}
			<span class="hint" id="username-hint">{t('auth.usernameHint')}</span>
		</div>

		<div class="field">
			<label for="email">{t('auth.email')}</label>
			<input
				id="email"
				name="email"
				type="email"
				autocomplete="email"
				required
				value={form?.values?.email ?? data.discord?.email ?? ''}
				aria-invalid={!!err('email')}
				aria-describedby="email-hint"
			/>
			{#if err('email')}<span class="error-text">{err('email')}</span>{/if}
			<span class="hint" id="email-hint">{t('auth.emailHint')}</span>
		</div>

		{#if !data.discord}<div class="field">
				<label for="password">{t('auth.password')}</label>
				<input
					id="password"
					name="password"
					type="password"
					autocomplete="new-password"
					required
					minlength="10"
					aria-invalid={!!err('password')}
					aria-describedby="password-hint"
				/>
				{#if err('password')}<span class="error-text">{err('password')}</span>{/if}
				<span class="hint" id="password-hint">{t('auth.passwordHint')}</span>
			</div>{/if}

		<div class="field">
			<label for="country">{t('auth.country')}</label>
			<select id="country" name="country" autocomplete="country">
				<option value="">—</option>
				{#each countries as c (c.code)}
					<option value={c.code} selected={form?.values?.country === c.code}>{flag(c.code)} {c.name}</option>
				{/each}
			</select>
		</div>

		<div class="field checks">
			<label class="check">
				<input type="checkbox" name="oneHuman" required aria-invalid={!!err('oneHuman')} />
				<span>{t('auth.oneHuman')}</span>
			</label>
			<label class="check">
				<input type="checkbox" name="principles" required aria-invalid={!!err('principles')} />
				<span>{t('auth.principles')} <a href="/about#principles" target="_blank">{t('home.principles.title')}</a></span>
			</label>
			<label class="check">
				<input type="checkbox" name="terms" required aria-invalid={!!err('terms')} />
				<span>{t('auth.terms')} <a href="/disclaimer" target="_blank">{t('terms.short')}</a></span>
			</label>
			{#if err('oneHuman') || err('principles') || err('terms')}<span class="error-text">
					{t('error.confirm')}
				</span>{/if}
		</div>

		<button class="btn primary block lg" disabled={busy}>{t('auth.register.submit')}</button>
		{#if data.devMail}<p class="xsmall muted center">{t('auth.devMail')}</p>{/if}
	</form>

	{#snippet footer()}
		{#if data.discord}
			<a href="/auth/discord/cancel">{t('auth.discord.useEmail')}</a>
		{:else}
			{t('auth.register.haveAccount')} <a href="/login">{t('nav.login')}</a>
		{/if}
	{/snippet}
</AuthShell>

<style>
	.gap {
		margin-bottom: 1rem;
	}
	.checks {
		gap: 0.7rem;
		margin-block: 1.25rem;
	}
	.center {
		text-align: center;
		margin-top: 0.75rem;
	}
</style>
