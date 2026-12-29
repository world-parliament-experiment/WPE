<script lang="ts">
	import Icon, { type IconName } from './Icon.svelte';

	let {
		type = 'info',
		children
	}: { type?: 'info' | 'success' | 'error' | 'warn' | 'private'; children: import('svelte').Snippet } = $props();

	const icons: Record<string, IconName> = {
		info: 'info',
		success: 'checkCircle',
		error: 'alert',
		warn: 'alert',
		private: 'lock'
	};
</script>

<div class="callout {type}" role={type === 'error' ? 'alert' : 'status'}>
	<Icon name={icons[type]} size={18} />
	<div>{@render children()}</div>
</div>
