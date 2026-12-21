<script lang="ts">
	import AuthShell from '#lib/components/AuthShell.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import { busySubmit, enhanced } from '#lib/forms.js';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);
	let changing = $state(false);
	const submit = busySubmit((b) => (busy = b));

	const countries = $derived(
		data.countries
			.map((c) => ({ ...c, name: i18n().country(c.country) }))
			.sort((a, b) => a.name.localeCompare(b.name, i18n().locale))
	);
	const selected = $derived(form?.send?.country ?? data.defaultCountry ?? '');
	const sendError = $derived(form?.send?.error ? t(form.send.error as MessageKey) : '');
	const verifyError = $derived(form?.verify?.error ? t(form.verify.error as MessageKey) : '');
	const showNumberForm = $derived(!data.status.pending && (!data.status.verified || changing));
</script>

<svelte:head><title>{t('phone.title')} · {t('meta.title')}</title></svelte:head>

<AuthShell title={t('phone.title')} lead={t('phone.intro')}>
	{#if data.status.verified && !changing && !data.status.pending}
		<Callout type="success">{t('phone.verified', { number: data.status.verified })}</Callout>
		<div class="row actions">
			<a class="btn primary" href={data.next}>{t('common.continue')}</a>
			<button type="button" class="link-btn" onclick={() => (changing = true)}>{t('phone.change')}</button>
		</div>
	{/if}

	{#if data.status.pending}
		<div class="gap"><Callout type="info">{t('phone.sent', { number: data.status.pending })}</Callout></div>
		<form method="POST" action="?/verify" {@attach enhanced(submit)}>
			<input type="hidden" name="next" value={data.next} />
			<div class="field">
				<label for="code">{t('phone.code')}</label>
				<!-- svelte-ignore a11y_autofocus -->
				<input
					id="code"
					name="code"
					class="code"
					inputmode="numeric"
					autocomplete="one-time-code"
					pattern="[0-9 ]{'{6,7}'}"
					maxlength="7"
					required
					autofocus
					aria-invalid={!!verifyError}
					aria-describedby={verifyError ? 'code-error' : undefined}
				/>
				{#if verifyError}<span class="error-text" id="code-error">{verifyError}</span>{/if}
			</div>
			<button class="btn primary block lg" disabled={busy}>{t('phone.verify')}</button>
		</form>
		<div class="row actions">
			<form method="POST" action="?/resend" {@attach enhanced(submit)}>
				<button class="link-btn" disabled={busy}>{t('phone.resend')}</button>
			</form>
			<form method="POST" action="?/cancel" {@attach enhanced(submit)}>
				<button class="link-btn" disabled={busy}>{t('phone.change')}</button>
			</form>
		</div>
	{:else if showNumberForm}
		<form method="POST" action="?/send" {@attach enhanced(submit)}>
			{#if verifyError}<div class="gap"><Callout type="error">{verifyError}</Callout></div>{/if}
			<div class="field">
				<label for="country">{t('phone.country')}</label>
				<select id="country" name="country" autocomplete="tel-country-code">
					<option value="" selected={!selected}>+ …</option>
					{#each countries as c (c.country)}
						<option value={c.country} selected={c.country === selected}>
							{flag(c.country)}
							{c.name} (+{c.code})
						</option>
					{/each}
				</select>
			</div>
			<div class="field">
				<label for="number">{t('phone.number')}</label>
				<input
					id="number"
					name="number"
					type="tel"
					autocomplete="tel-national"
					required
					maxlength="40"
					value={form?.send?.number ?? ''}
					aria-invalid={!!sendError}
					aria-describedby="number-hint"
				/>
				{#if sendError}<span class="error-text">{sendError}</span>{/if}
				<span class="hint" id="number-hint">{t('phone.numberHint')}</span>
			</div>
			<button class="btn primary block lg" disabled={busy}>{t('phone.send')}</button>
		</form>
	{/if}

	{#snippet footer()}
		<a href="/dashboard">{t('nav.dashboard')}</a>
	{/snippet}
</AuthShell>

<style>
	.gap {
		margin-bottom: 1rem;
	}
	.actions {
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 1rem;
	}
	.code {
		font-size: 1.5rem;
		letter-spacing: 0.4em;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
</style>
