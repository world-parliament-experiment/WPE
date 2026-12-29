<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';

	let { href, label }: { href: string; label?: string } = $props();
	const i18n = useI18n();
</script>

<a class="btn block lg discord" {href}>
	<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
		<path
			fill="currentColor"
			d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.3 18.3 0 0 0-5.5 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.7.1 18.2a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.9-9.8-3.6-13.8ZM8 15.5c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.7 8 10.7s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"
		/>
	</svg>
	{label ?? i18n().t('auth.discord.continue')}
</a>

<style>
	.discord {
		background: #5865f2;
		border-color: #5865f2;
		color: #fff;
		text-decoration: none;
		gap: 0.6rem;
	}
	.discord:hover {
		background: #4752c4;
		border-color: #4752c4;
		color: #fff;
	}
</style>
