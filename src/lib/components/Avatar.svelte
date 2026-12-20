<script lang="ts">
	import { initials } from '#lib/text.js';

	let {
		name,
		seed = name,
		size = 36,
		ai = false
	}: { name: string; seed?: string; size?: number; ai?: boolean } = $props();

	const palette = [
		'#e30613',
		'#e06c00',
		'#c79a00',
		'#5f8f12',
		'#00877f',
		'#0083bf',
		'#1d63b0',
		'#2c2a87',
		'#7a1f7a',
		'#c4006b'
	];

	const color = $derived.by(() => {
		let h = 0;
		for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
		return palette[h % palette.length];
	});
</script>

<span class={['avatar', { ai }]} style:--size="{size}px" style:--c={ai ? '#4b5160' : color} aria-hidden="true">
	{initials(name)}
</span>

<style>
	.avatar {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--size);
		height: var(--size);
		border-radius: 50%;
		background: color-mix(in srgb, var(--c) 14%, white);
		color: var(--c);
		box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c) 35%, white);
		font-size: calc(var(--size) * 0.38);
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1;
		user-select: none;
	}
	.avatar.ai {
		border-radius: 28%;
	}
</style>
