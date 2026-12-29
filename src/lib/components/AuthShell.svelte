<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, lead, children, footer }: { title: string; lead?: string; children: Snippet; footer?: Snippet } =
		$props();
</script>

<div class="auth">
	<div class="visual" aria-hidden="true">
		<img src="/images/earth-apollo17-600.webp" alt="" width="600" height="600" />
	</div>
	<div class="card raised panel">
		<h1>{title}</h1>
		{#if lead}<p class="muted">{lead}</p>{/if}
		{@render children()}
		{#if footer}
			<div class="foot small">{@render footer()}</div>
		{/if}
	</div>
</div>

<style>
	.auth {
		position: relative;
		max-width: 460px;
		margin: clamp(2rem, 6vw, 4rem) auto;
		padding-inline: 1rem;
	}
	.visual {
		position: absolute;
		top: -2.5rem;
		inset-inline-end: -9rem;
		width: 15rem;
		z-index: -1;
		opacity: 0.95;
		filter: drop-shadow(0 20px 40px rgb(20 24 51 / 25%));
	}
	.visual img {
		width: 100%;
		height: auto;
		border-radius: 50%;
	}
	@media (max-width: 760px) {
		.visual {
			display: none;
		}
	}
	.panel {
		padding: clamp(1.5rem, 5vw, 2.25rem);
	}
	h1 {
		font-size: 1.7rem;
		margin-bottom: 0.25rem;
	}
	.panel > p {
		margin-bottom: 1.5rem;
	}
	.foot {
		margin-top: 1.5rem;
		padding-top: 1.25rem;
		border-top: 1px solid var(--line);
		text-align: center;
		color: var(--ink-3);
	}
</style>
