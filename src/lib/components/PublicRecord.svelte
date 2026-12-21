<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';
	import type { ChoiceValue } from '#lib/voting.js';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';

	// Delegations are anonymous: only the delegate, their choice and how many votes they carried.
	interface Carrier {
		userId: number;
		username: string;
		displayName: string;
		choice: ChoiceValue;
		weight: number;
	}

	let { record }: { record: Carrier[] } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	const tone = (c: ChoiceValue) => (c === 1 ? 'yes' : c === -1 ? 'no' : 'abstain');
</script>

<section class="public-record" aria-labelledby="public-record-title">
	<h3 id="public-record-title" class="row" style="gap:.5rem">
		<Icon name="eye" size={18} />
		{t('results.public.title')}
	</h3>
	<p class="small muted">{t('results.public.lead')}</p>

	{#if record.length === 0}
		<p class="empty small">{t('results.public.none')}</p>
	{:else}
		<ul class="list">
			{#each record as c (c.userId)}
				<li>
					<Avatar name={c.displayName} seed={c.username} size={32} />
					<span class="who">
						<a href="/u/{c.username}">{c.displayName}</a>
						<span class="xsmall muted">{t('results.public.onBehalf', { count: c.weight - 1 })}</span>
					</span>
					<span class="choice {tone(c.choice)}">{t(`choice.${c.choice}`)}</span>
					<span class="weight tabular" title={t('results.public.weight')}>×{i18n().number(c.weight)}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	h3 {
		margin-bottom: 0.25rem;
	}
	li {
		display: flex;
		align-items: center;
		gap: 0.7rem;
	}
	.who {
		display: grid;
		line-height: 1.25;
		flex: 1;
		min-width: 0;
	}
	.who a {
		font-weight: 600;
		text-decoration: none;
		color: var(--ink);
	}
	.choice {
		font-size: 0.8rem;
		font-weight: 700;
		padding: 0.15rem 0.6rem;
		border-radius: 99px;
	}
	.choice.yes {
		background: var(--yes-50);
		color: var(--yes);
	}
	.choice.no {
		background: var(--no-50);
		color: var(--no);
	}
	.choice.abstain {
		background: var(--abstain-50);
		color: var(--abstain);
	}
	.weight {
		font-weight: 700;
		min-width: 2.5rem;
		text-align: end;
	}
</style>
