<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';
	import type { Stage } from '#lib/voting.js';

	let { stage, hidden = false }: { stage: Stage; hidden?: boolean } = $props();
	const i18n = useI18n();
</script>

<span class={['badge dot', stage, { live: stage === 'ballot' }]}>{i18n().t(`stage.${stage}`)}</span>
{#if hidden}
	<span class="badge hidden">{i18n().t('badge.hidden')}</span>
{/if}
