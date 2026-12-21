<script lang="ts">
	import { page } from '$app/state';
	import { LOCALES, useI18n } from '#lib/i18n/index.js';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';

	interface HeaderUser {
		username: string;
		displayName: string;
		role: string;
		isAi: boolean;
	}

	let { user }: { user: HeaderUser | null } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const links = $derived([
		{ href: '/initiatives', label: t('nav.explore') },
		{ href: '/topics', label: t('nav.topics') },
		{ href: '/programme', label: t('nav.programme') },
		{ href: '/delegations', label: t('nav.delegations') },
		{ href: '/about', label: t('nav.about') }
	]);

	const current = (href: string) =>
		page.url.pathname === href || page.url.pathname.startsWith(href + '/') ? 'page' : undefined;

	const isStaff = $derived(!!user && user.role !== 'user');
	const returnTo = $derived(page.url.pathname + page.url.search);

	// Close open <details> menus after navigating.
	let menus: HTMLDetailsElement[] = $state([]);
	$effect(() => {
		void page.url.pathname;
		for (const m of menus) if (m) m.open = false;
	});
</script>

<a class="skip-link" href="#main">{t('nav.skip')}</a>
<header class="site-header">
	<div class="spectrum-bar"></div>
	<div class="container bar">
		<a class="brand" href="/" aria-label={t('meta.title')}>
			<img src="/logo-beta.png" alt="" width="250" height="60" />
		</a>

		<nav class="primary" aria-label="Main">
			{#each links as link (link.href)}
				<a href={link.href} aria-current={current(link.href)}>{link.label}</a>
			{/each}
		</nav>

		<div class="actions">
			<a class="icon-btn hide-sm" href="/initiatives?focus=search" aria-label={t('nav.search')}>
				<Icon name="search" />
			</a>

			<details class="menu lang" bind:this={menus[0]}>
				<summary class="icon-btn" aria-label={t('nav.language')}>
					<Icon name="languages" />
					<span class="code">{i18n().locale.toUpperCase()}</span>
				</summary>
				<form method="POST" action="/locale" class="dropdown">
					<input type="hidden" name="next" value={returnTo} />
					{#each Object.entries(LOCALES) as [code, name] (code)}
						<button name="locale" value={code} aria-current={code === i18n().locale ? 'true' : undefined}>
							{name}
							{#if code === i18n().locale}<Icon name="check" size={16} />{/if}
						</button>
					{/each}
				</form>
			</details>

			{#if user}
				<a class="btn primary sm hide-sm" href="/initiatives/new"><Icon name="plus" size={16} /> {t('nav.propose')}</a>
				<details class="menu" bind:this={menus[1]}>
					<summary class="user-btn" aria-label={t('nav.menu')}>
						<Avatar name={user.displayName} seed={user.username} size={34} ai={user.isAi} />
					</summary>
					<div class="dropdown">
						<div class="who">
							<strong>{user.displayName}</strong>
							<span class="xsmall muted">@{user.username}</span>
						</div>
						<a href="/dashboard"><Icon name="dashboard" size={18} /> {t('nav.dashboard')}</a>
						<a href="/u/{user.username}"><Icon name="user" size={18} /> {t('nav.profile')}</a>
						<a href="/delegations"><Icon name="delegate" size={18} /> {t('nav.delegations')}</a>
						<a href="/settings"><Icon name="settings" size={18} /> {t('nav.settings')}</a>
						{#if isStaff}
							<a href="/admin"><Icon name="shield" size={18} /> {t('nav.admin')}</a>
						{/if}
						<form method="POST" action="/logout">
							<button><Icon name="logout" size={18} /> {t('nav.logout')}</button>
						</form>
					</div>
				</details>
			{:else}
				<a class="btn ghost sm hide-sm" href="/login?next={encodeURIComponent(returnTo)}">{t('nav.login')}</a>
				<a class="btn primary sm" href="/register">{t('nav.register')}</a>
			{/if}

			<details class="menu mobile" bind:this={menus[2]}>
				<summary class="icon-btn" aria-label={t('nav.menu')}>
					<Icon name="menu" />
				</summary>
				<nav class="dropdown" aria-label="Mobile">
					{#each links as link (link.href)}
						<a href={link.href} aria-current={current(link.href)}>{link.label}</a>
					{/each}
					<a href="/initiatives?focus=search"><Icon name="search" size={18} /> {t('nav.search')}</a>
					{#if user}
						<a href="/initiatives/new"><Icon name="plus" size={18} /> {t('nav.propose')}</a>
					{:else}
						<a href="/login?next={encodeURIComponent(returnTo)}">{t('nav.login')}</a>
					{/if}
				</nav>
			</details>
		</div>
	</div>
</header>

<style>
	.site-header {
		position: sticky;
		top: 0;
		z-index: 50;
		background: rgb(255 255 255 / 92%);
		backdrop-filter: saturate(1.6) blur(12px);
		border-bottom: 1px solid var(--line);
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 1.5rem;
		height: 4.25rem;
	}
	.brand {
		display: flex;
		flex: none;
	}
	.brand img {
		height: 2.6rem;
		width: auto;
	}
	.primary {
		display: flex;
		gap: 0.25rem;
		flex: 1;
	}
	.primary a {
		padding: 0.45rem 0.75rem;
		border-radius: 999px;
		color: var(--ink-2);
		text-decoration: none;
		font-weight: 550;
		font-size: 0.95rem;
	}
	.primary a:hover {
		background: var(--surface-2);
		color: var(--ink);
	}
	.primary a[aria-current='page'] {
		color: var(--primary);
		background: var(--primary-50);
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-inline-start: auto;
	}
	.icon-btn,
	.user-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		min-width: 2.5rem;
		height: 2.5rem;
		justify-content: center;
		border-radius: 999px;
		color: var(--ink-2);
		cursor: pointer;
		padding: 0 0.5rem;
	}
	.user-btn {
		padding: 0;
	}
	.icon-btn:hover {
		background: var(--surface-2);
		color: var(--ink);
	}
	.code {
		font-size: 0.75rem;
		font-weight: 700;
	}
	.menu {
		position: relative;
	}
	.menu > summary {
		list-style: none;
	}
	.menu > summary::-webkit-details-marker {
		display: none;
	}
	.dropdown {
		position: absolute;
		inset-inline-end: 0;
		top: calc(100% + 0.5rem);
		min-width: 15rem;
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		box-shadow: var(--shadow-lg);
		padding: 0.4rem;
		display: grid;
		animation: pop 0.14s ease-out;
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(-4px);
		}
	}
	.dropdown a,
	.dropdown button {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		width: 100%;
		padding: 0.6rem 0.75rem;
		border-radius: var(--radius-sm);
		color: var(--ink);
		text-decoration: none;
		font: inherit;
		font-size: 0.95rem;
		background: none;
		border: 0;
		cursor: pointer;
		text-align: start;
		justify-content: flex-start;
	}
	.lang .dropdown button {
		justify-content: space-between;
	}
	.dropdown a:hover,
	.dropdown button:hover {
		background: var(--surface-2);
	}
	.dropdown [aria-current] {
		color: var(--primary);
		font-weight: 600;
	}
	.who {
		display: grid;
		padding: 0.5rem 0.75rem 0.7rem;
		margin-bottom: 0.3rem;
		border-bottom: 1px solid var(--line);
		line-height: 1.3;
	}
	.mobile {
		display: none;
	}

	@media (max-width: 1060px) {
		.primary {
			display: none;
		}
		.mobile {
			display: block;
		}
	}
	@media (max-width: 560px) {
		.hide-sm {
			display: none;
		}
		.bar {
			gap: 0.75rem;
		}
		.brand img {
			height: 2.2rem;
		}
	}
</style>
