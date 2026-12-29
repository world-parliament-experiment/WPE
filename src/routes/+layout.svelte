<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import Footer from '#lib/components/Footer.svelte';
	import Header from '#lib/components/Header.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { createI18n, provideI18n } from '#lib/i18n/index.js';

	let { data, children } = $props();

	const i18n = $derived(createI18n(data.locale));
	provideI18n(() => i18n);

	let dismissed = $state<unknown>(null);
	const flash = $derived(data.flash && data.flash !== dismissed ? data.flash : null);

	$effect(() => {
		if (!flash) return;
		const current = data.flash;
		const timer = setTimeout(() => (dismissed = current), 7000);
		return () => clearTimeout(timer);
	});
</script>

<svelte:head>
	<meta name="description" content={i18n.t('meta.description')} />
	<meta property="og:site_name" content={i18n.t('meta.title')} />
	<meta property="og:type" content="website" />
	<meta property="og:image" content="{page.url.origin}/images/og-image.jpg" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

{#if data.staging}
	<div class="staging-banner" role="note">{i18n.t('staging.banner')}</div>
{/if}

<Header user={data.user} />

{#if flash}
	<div class="flash-wrap container">
		<div class="callout {flash.type} flash" role={flash.type === 'error' ? 'alert' : 'status'}>
			<Icon name={flash.type === 'success' ? 'checkCircle' : flash.type === 'error' ? 'alert' : 'info'} size={18} />
			<p>{i18n.t(flash.key, flash.params)}</p>
			<button class="close" aria-label={i18n.t('common.cancel')} onclick={() => (dismissed = data.flash)}>
				<Icon name="close" size={16} />
			</button>
		</div>
	</div>
{/if}

<main id="main" tabindex="-1">
	{@render children()}
</main>

<Footer />

<style>
	main {
		min-height: 60vh;
		outline: none;
	}
	.staging-banner {
		background: repeating-linear-gradient(-45deg, #ffe08a 0 14px, #ffd25c 14px 28px);
		color: #3a2a00;
		font-size: 0.875rem;
		font-weight: 600;
		text-align: center;
		padding: 0.4rem 1rem;
	}
	.flash-wrap {
		position: sticky;
		top: 4.8rem;
		z-index: 40;
		height: 0;
	}
	.flash {
		max-width: 640px;
		margin: 0.75rem auto 0;
		box-shadow: var(--shadow-lg);
		align-items: center;
		animation: slide 0.25s ease-out;
	}
	.flash p {
		margin: 0;
		flex: 1;
	}
	.close {
		background: none;
		border: 0;
		color: inherit;
		cursor: pointer;
		padding: 0.25rem;
		border-radius: 6px;
		display: inline-flex;
	}
	@keyframes slide {
		from {
			opacity: 0;
			transform: translateY(-8px);
		}
	}
</style>
