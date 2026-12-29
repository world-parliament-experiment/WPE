<script lang="ts">
	import { busySubmit, enhanced } from '#lib/forms.js';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';
	import type { Snippet } from 'svelte';

	let {
		action,
		id,
		value = '',
		error,
		suggestions = [],
		submitLabel,
		children
	}: {
		action: string;
		id: string;
		value?: string;
		error?: string;
		suggestions?: { username: string; displayName: string }[];
		submitLabel?: string;
		children?: Snippet;
	} = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);
	let found: { username: string; displayName: string }[] | null = $state(null);
	const options = $derived(found ?? suggestions);

	let timer: ReturnType<typeof setTimeout> | undefined;
	let controller: AbortController | undefined;
	function search(event: Event) {
		const q = (event.currentTarget as HTMLInputElement).value.replace(/^@/, '').trim();
		clearTimeout(timer);
		if (q.length < 2) {
			found = null;
			return;
		}
		timer = setTimeout(async () => {
			controller?.abort();
			controller = new AbortController();
			try {
				const res = await fetch(`/api/delegates?q=${encodeURIComponent(q)}`, { signal: controller.signal });
				if (res.ok) found = await res.json();
			} catch {
				/* aborted or offline: keep the previous suggestions */
			}
		}, 200);
	}
</script>

<form method="POST" {action} class="delegate-form" {@attach enhanced(busySubmit((b) => (busy = b)))}>
	{@render children?.()}
	<label class="label" for={id}>{t('delegations.to')}</label>
	<div class="row">
		<input
			{id}
			name="delegate"
			list="{id}-list"
			autocomplete="off"
			autocapitalize="none"
			spellcheck="false"
			required
			placeholder="@username"
			{value}
			oninput={search}
			aria-invalid={!!error}
			aria-describedby="{id}-hint"
		/>
		<button class="btn primary" disabled={busy}>{submitLabel ?? t('delegations.save')}</button>
	</div>
	<datalist id="{id}-list">
		{#each options as s (s.username)}<option value={s.username}>{s.displayName}</option>{/each}
	</datalist>
	{#if error}<span class="error-text">{t(error as MessageKey)}</span>{/if}
	<span class="hint" id="{id}-hint">{t('delegations.toHint')} {t('delegations.publicNotice')}</span>
</form>

<style>
	.delegate-form {
		display: grid;
		gap: 0.35rem;
	}
	.row {
		flex-wrap: nowrap;
	}
	.row input {
		flex: 1;
		min-width: 0;
	}
</style>
