<script lang="ts">
	import { page } from '$app/state';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, children } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const tabs = $derived(
		(
			[
				{ href: '/admin', key: 'admin.overview', icon: 'dashboard', admin: false },
				{ href: '/admin/comments', key: 'admin.comments', icon: 'shield', admin: false },
				{ href: '/admin/initiatives', key: 'admin.initiatives', icon: 'megaphone', admin: false },
				{ href: '/admin/users', key: 'admin.users', icon: 'users', admin: true },
				{ href: '/admin/categories', key: 'admin.categories', icon: 'layers', admin: true },
				{ href: '/admin/audit', key: 'admin.audit', icon: 'book', admin: true },
				{ href: '/admin/social', key: 'admin.social', icon: 'link', admin: true, superadmin: true }
			] satisfies { href: string; key: MessageKey; icon: IconName; admin: boolean; superadmin?: boolean }[]
		).filter((tab) => (!tab.admin || data.isAdmin) && (!('superadmin' in tab) || data.isSuperadmin))
	);
</script>

<svelte:head><meta name="robots" content="noindex" /></svelte:head>

<div class="container admin">
	<header class="page-head">
		<p class="eyebrow">{t('admin.title')}</p>
	</header>
	<nav class="chips scroll tabs" aria-label={t('admin.title')}>
		{#each tabs as tab (tab.href)}
			<a class="chip" href={tab.href} aria-current={page.url.pathname === tab.href ? 'page' : undefined}>
				<Icon name={tab.icon} size={15} />
				{t(tab.key)}
			</a>
		{/each}
	</nav>
	{@render children()}
</div>

<style>
	.page-head {
		padding-bottom: 0;
		margin-bottom: 0.5rem;
	}
	.tabs {
		margin-bottom: 1.5rem;
	}
	.tabs :global(.chip) {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
	}
</style>
