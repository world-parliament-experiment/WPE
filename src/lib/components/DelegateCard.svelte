<script lang="ts">
	import { flag, useI18n } from '#lib/i18n/index.js';
	import Avatar from './Avatar.svelte';

	let { delegate }: { delegate: { username: string; displayName: string; country: string | null; trustedBy: number } } =
		$props();
	const i18n = useI18n();
</script>

<a class="card delegate" href="/u/{delegate.username}">
	<Avatar name={delegate.displayName} seed={delegate.username} size={44} />
	<span class="info">
		<strong>{delegate.displayName}</strong>
		<span class="xsmall muted">
			{#if delegate.country}{flag(delegate.country)} {i18n().country(delegate.country)} ·{/if}
			{i18n().t('delegations.trustedBy', { count: delegate.trustedBy })}
		</span>
	</span>
</a>

<style>
	.delegate {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		text-decoration: none;
		color: var(--ink);
		padding: 0.9rem 1rem;
		transition:
			box-shadow 0.2s,
			transform 0.2s;
	}
	.delegate:hover {
		color: var(--ink);
		box-shadow: var(--shadow);
		transform: translateY(-2px);
	}
	.info {
		display: grid;
		line-height: 1.35;
		min-width: 0;
	}
	strong {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
