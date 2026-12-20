<script lang="ts">
	import { flag, useI18n } from '#lib/i18n/index.js';
	import { excerpt } from '#lib/text.js';
	import { supportNeeded, type Stage, type VotingView } from '#lib/voting.js';
	import Icon from './Icon.svelte';
	import ProgressBar from './ProgressBar.svelte';
	import StageBadge from './StageBadge.svelte';

	interface Item {
		slug: string;
		title: string;
		summary: string;
		stage: Stage;
		hidden: boolean;
		createdAt: Date | string;
		decidedAt: Date | string | null;
		comments: number;
		category: { name: string; slug: string; scope: string; countryCode?: string | null };
		support: VotingView | null;
		decision: VotingView | null;
	}

	let { item, status }: { item: Item; status?: { label: string; tone: 'yes' | 'muted' | 'info' } } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const support = $derived(item.support);
	const decision = $derived(item.decision);
	const needed = $derived(support ? supportNeeded(support) : 1);
</script>

<article class="card initiative-card">
	<header class="row between">
		<StageBadge stage={item.stage} hidden={item.hidden} />
		<a class="topic" href="/topics/{item.category.slug}">
			{#if item.category.countryCode}<span aria-hidden="true">{flag(item.category.countryCode)}</span>{/if}
			{item.category.name}
		</a>
	</header>

	<h3><a href="/initiatives/{item.slug}" class="stretched">{item.title}</a></h3>
	<p class="summary">{excerpt(item.summary, 170)}</p>

	<footer>
		{#if item.stage === 'proposal' && support?.results}
			<div class="meter">
				<div class="row between small">
					<strong class="tabular">
						{t('card.supporters', { count: i18n().number(support.results.yes), needed: i18n().number(needed) })}
					</strong>
					<span class="muted">{t('card.closesIn', { when: i18n().relative(support.closesAt) })}</span>
				</div>
				<ProgressBar value={support.results.yes} max={needed} label={t('stage.proposal')} />
			</div>
		{:else if item.stage === 'ballot' && decision}
			<div class="row between small">
				<span class="sealed"><Icon name="lock" size={15} /> {t('card.sealed')}</span>
				<strong class="closing">
					<Icon name="clock" size={15} />
					{t('card.closesIn', { when: i18n().relative(decision.closesAt) })}
				</strong>
			</div>
		{:else if decision?.results}
			{const r = $derived(decision.results)}
			{const total = $derived(r.yes + r.no + r.abstain)}
			<div class="mini-result" aria-label={t('results.title')}>
				<span class="yes" style:flex-grow={r.yes || 0.001}></span>
				<span class="no" style:flex-grow={r.no || 0.001}></span>
				<span class="abstain" style:flex-grow={r.abstain || 0.001}></span>
			</div>
			<div class="row between small">
				<span class="tabular">
					<span class="c-yes">{t('choice.1')} {i18n().percent(total ? r.yes / total : 0)}</span> ·
					<span class="c-no">{t('choice.-1')} {i18n().percent(total ? r.no / total : 0)}</span>
				</span>
				{#if item.decidedAt}<span class="muted">
						{t('card.closed', { when: i18n().relative(item.decidedAt) })}
					</span>{/if}
			</div>
		{:else if item.decidedAt}
			<div class="small muted">
				{t('outcome.no_quorum')} · {t('card.closed', { when: i18n().relative(item.decidedAt) })}
			</div>
		{/if}

		<div class="row between meta xsmall muted">
			<span class="row" style="gap:.35rem">
				<Icon name="message" size={14} />
				{t('card.comments', { count: item.comments })}
			</span>
			{#if status}<span class="status {status.tone}">{status.label}</span>{/if}
		</div>
	</footer>
</article>

<style>
	.initiative-card {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		transition:
			box-shadow 0.2s,
			transform 0.2s,
			border-color 0.2s;
	}
	.initiative-card:hover {
		box-shadow: var(--shadow);
		border-color: var(--line-2);
		transform: translateY(-2px);
	}
	.initiative-card:focus-within {
		box-shadow: var(--focus);
	}
	h3 {
		margin: 0.2rem 0 0;
		font-size: 1.08rem;
		line-height: 1.35;
	}
	h3 a {
		color: var(--ink);
		text-decoration: none;
	}
	h3 a:focus-visible {
		box-shadow: none;
	}
	.stretched::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: var(--radius);
	}
	.topic {
		position: relative;
		z-index: 1;
		font-size: 0.8rem;
		font-weight: 550;
		color: var(--ink-3);
		text-decoration: none;
		max-width: 55%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.topic:hover {
		color: var(--primary);
	}
	.summary {
		color: var(--ink-2);
		font-size: 0.93rem;
		margin: 0;
		flex: 1;
	}
	footer {
		display: grid;
		gap: 0.65rem;
		margin-top: 0.4rem;
	}
	.meter {
		display: grid;
		gap: 0.4rem;
	}
	.sealed {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		color: var(--primary);
		font-weight: 550;
	}
	.closing {
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
		color: #035b85;
	}
	.mini-result {
		display: flex;
		gap: 2px;
		height: 8px;
		border-radius: 99px;
		overflow: hidden;
	}
	.mini-result span {
		flex-basis: 0;
	}
	.yes {
		background: var(--yes);
	}
	.no {
		background: var(--no);
	}
	.abstain {
		background: #c7cad3;
	}
	.c-yes {
		color: var(--yes);
		font-weight: 600;
	}
	.c-no {
		color: var(--no);
		font-weight: 600;
	}
	.meta {
		border-top: 1px solid var(--line);
		padding-top: 0.65rem;
	}
	.status {
		font-weight: 650;
		padding: 0.1rem 0.5rem;
		border-radius: 99px;
	}
	.status.yes {
		background: var(--yes-50);
		color: var(--yes);
	}
	.status.info {
		background: var(--info-50);
		color: #035b85;
	}
	.status.muted {
		background: var(--surface-2);
		color: var(--ink-3);
	}
</style>
