<script lang="ts">
	let {
		value,
		max,
		label,
		tone = 'support'
	}: { value: number; max: number; label: string; tone?: 'support' | 'turnout' } = $props();

	const pct = $derived(max > 0 ? Math.min(100, (value / max) * 100) : 0);
</script>

<div
	class="progress {tone}"
	role="progressbar"
	aria-label={label}
	aria-valuemin={0}
	aria-valuemax={max}
	aria-valuenow={Math.min(value, max)}
>
	<span style:width="{pct}%"></span>
</div>

<style>
	.progress {
		height: 8px;
		border-radius: 99px;
		background: var(--surface-2);
		overflow: hidden;
	}
	span {
		display: block;
		height: 100%;
		border-radius: inherit;
		min-width: 4px;
		background: linear-gradient(90deg, #f39200, #ffcc00);
		transition: width 0.6s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.turnout span {
		background: linear-gradient(90deg, #009fe3, #2c2a87);
	}
</style>
