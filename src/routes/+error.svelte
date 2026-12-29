<script lang="ts">
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';

	const i18n = useI18n();
	const t = $derived(i18n().t);
	const status = $derived(page.status);
	const title = $derived(
		status === 404 ? t('error.notFoundTitle') : status === 403 ? t('error.forbiddenTitle') : t('error.title')
	);
	const message = $derived.by(() => {
		const raw = page.error?.message ?? '';
		if (/^[a-z]+\.[a-zA-Z_.]+$/.test(raw)) return t(raw as MessageKey);
		return status === 404 ? t('error.notFoundText') : status === 403 ? t('error.forbidden') : t('error.generic');
	});
</script>

<svelte:head><title>{title} · {t('meta.title')}</title></svelte:head>

<div class="container narrow error-page">
	<p class="code" aria-hidden="true">{status}</p>
	<h1>{title}</h1>
	<p class="lead">{message}</p>
	<div class="row actions">
		<a class="btn primary" href="/">{t('error.home')}</a>
		<a class="btn ghost" href="/initiatives"><Icon name="search" size={16} /> {t('error.explore')}</a>
	</div>
</div>

<style>
	.error-page {
		text-align: center;
		padding-block: 5rem 6rem;
	}
	.code {
		font-size: clamp(4rem, 14vw, 8rem);
		font-weight: 800;
		line-height: 1;
		margin: 0 0 1rem;
		background: var(--spectrum);
		background-clip: text;
		-webkit-background-clip: text;
		color: transparent;
	}
	.actions {
		justify-content: center;
		gap: 0.75rem;
	}
</style>
