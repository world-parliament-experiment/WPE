<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';
	import type { ChoiceValue } from '#lib/voting.js';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';

	interface Carrier {
		userId: number;
		username: string;
		displayName: string;
		choice: ChoiceValue;
		weight: number;
		delegators: { delegatorId: number; username: string; displayName: string; path: number[] }[];
	}

	let { record }: { record: Carrier[] } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	const names = $derived(
		Object.fromEntries(
			record.flatMap((c) => [[c.userId, c.displayName], ...c.delegators.map((d) => [d.delegatorId, d.displayName])])
		) as Record<number, string>
	);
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
					<details>
						<summary>
							<Avatar name={c.displayName} seed={c.username} size={32} />
							<span class="who">
								<a href="/u/{c.username}">{c.displayName}</a>
								<span class="xsmall muted">@{c.username}</span>
							</span>
							<span class="choice {tone(c.choice)}">{t(`choice.${c.choice}`)}</span>
							<span class="weight tabular" title={t('results.public.weight')}>×{i18n().number(c.weight)}</span>
							<Icon name="chevronDown" size={16} class="chev" />
						</summary>
						<div class="delegators">
							<p class="xsmall muted">{t('results.public.delegators')}</p>
							<ul>
								{#each c.delegators as d (d.delegatorId)}
									<li>
										<a href="/u/{d.username}">{d.displayName}</a>
										{#if d.path.length > 2}
											<span class="xsmall muted">
												{t('vote.delegatedVia', {
													chain: d.path
														.slice(1, -1)
														.map((id) => names[id] ?? '…')
														.join(' → ')
												})}
											</span>
										{/if}
									</li>
								{/each}
							</ul>
						</div>
					</details>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	h3 {
		margin-bottom: 0.25rem;
	}
	summary {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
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
	:global(.chev) {
		color: var(--ink-3);
		transition: transform 0.2s;
	}
	details[open] :global(.chev) {
		transform: rotate(180deg);
	}
	.delegators {
		padding: 0.6rem 0 0.2rem 2.7rem;
	}
	.delegators p {
		margin: 0 0 0.3rem;
	}
	.delegators ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 1rem;
		font-size: 0.9rem;
	}
	.delegators a {
		color: var(--ink-2);
	}
</style>
