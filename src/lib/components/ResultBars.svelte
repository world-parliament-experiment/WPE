<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';
	import { share, type VotingView } from '#lib/voting.js';
	import ProgressBar from './ProgressBar.svelte';

	let { voting }: { voting: VotingView & { results: NonNullable<VotingView['results']> } } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const r = $derived(voting.results);
	const cast = $derived(r.yes + r.no + r.abstain);
	const rows = $derived([
		{ key: 'yes', label: t('choice.1'), value: r.yes, delegated: r.yesDelegated },
		{ key: 'no', label: t('choice.-1'), value: r.no, delegated: r.noDelegated },
		{ key: 'abstain', label: t('choice.0'), value: r.abstain, delegated: r.abstainDelegated }
	]);
	const turnout = $derived(share(cast, voting.eligible));
</script>

<div class="results">
	<dl class="bars">
		{#each rows as row (row.key)}
			<div class="bar-row {row.key}">
				<dt>{row.label}</dt>
				<dd>
					<div class="track">
						<span class="fill" style:width="{share(row.value, cast) * 100}%"></span>
						<span class="fill delegated" style:width="{share(row.delegated, cast) * 100}%"></span>
					</div>
					<span class="nums tabular">
						<strong>{i18n().percent(share(row.value, cast))}</strong>
						<span class="muted">{i18n().number(row.value)}</span>
					</span>
				</dd>
			</div>
		{/each}
	</dl>
	<p class="legend xsmall muted">
		<span class="swatch"></span>
		{t('results.delegatedShare')}
	</p>

	<div class="turnout">
		<div class="row between small">
			<span>{t('results.turnout')} <strong class="tabular">{i18n().percent(turnout)}</strong></span>
			<span class="muted">{t('results.quorum', { percent: i18n().percent(voting.quorum) })}</span>
		</div>
		<div class="turnout-track">
			<ProgressBar value={cast} max={Math.max(voting.eligible, 1)} label={t('results.turnout')} tone="turnout" />
			<span
				class="quorum-mark"
				style:left="{Math.min(100, voting.quorum * 100)}%"
				title={t('results.quorum', { percent: i18n().percent(voting.quorum) })}
			></span>
		</div>
		<p class="xsmall muted">{t('results.eligible', { count: i18n().number(voting.eligible) })}</p>
	</div>
</div>

<style>
	.results {
		display: grid;
		gap: 0.9rem;
	}
	.bars {
		display: grid;
		gap: 0.7rem;
		margin: 0;
	}
	.bar-row {
		display: grid;
		grid-template-columns: 4.6rem 1fr;
		align-items: center;
		gap: 0.75rem;
	}
	dt {
		font-weight: 600;
		font-size: 0.92rem;
	}
	dd {
		margin: 0;
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.75rem;
		align-items: center;
	}
	.track {
		position: relative;
		height: 14px;
		background: var(--surface-2);
		border-radius: 99px;
		overflow: hidden;
	}
	.fill {
		position: absolute;
		inset: 0 auto 0 0;
		border-radius: 99px;
		transition: width 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.fill.delegated {
		background-image: repeating-linear-gradient(135deg, rgb(255 255 255 / 55%) 0 3px, transparent 3px 7px);
	}
	.yes .fill {
		background-color: var(--yes);
	}
	.no .fill {
		background-color: var(--no);
	}
	.abstain .fill {
		background-color: var(--abstain);
	}
	.fill.delegated {
		background-color: transparent !important;
	}
	.nums {
		display: flex;
		gap: 0.5rem;
		min-width: 6.5rem;
		justify-content: flex-end;
		font-size: 0.9rem;
	}
	.legend {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		margin: -0.3rem 0 0;
	}
	.swatch {
		width: 1.2rem;
		height: 0.7rem;
		border-radius: 3px;
		background: var(--ink-3) repeating-linear-gradient(135deg, rgb(255 255 255 / 55%) 0 3px, transparent 3px 7px);
	}
	.turnout {
		display: grid;
		gap: 0.4rem;
		padding-top: 0.8rem;
		border-top: 1px solid var(--line);
	}
	.turnout p {
		margin: 0;
	}
	.turnout-track {
		position: relative;
	}
	.quorum-mark {
		position: absolute;
		top: -4px;
		bottom: -4px;
		width: 2px;
		background: var(--ink);
		border-radius: 2px;
	}
</style>
