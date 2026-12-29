<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';
	import type { Stage, VotingView } from '#lib/voting.js';
	import Icon from './Icon.svelte';

	let {
		stage,
		support,
		decision,
		createdAt,
		decidedAt
	}: {
		stage: Stage;
		support: VotingView | null;
		decision: VotingView | null;
		createdAt: Date | string;
		decidedAt: Date | string | null;
	} = $props();

	const i18n = useI18n();
	const t = $derived(i18n().t);

	type State = 'done' | 'current' | 'todo' | 'failed';
	const steps = $derived.by(() => {
		const failedAtSupport = stage === 'rejected' && !decision;
		const s1: State = stage === 'proposal' ? 'current' : failedAtSupport ? 'failed' : 'done';
		const s2: State = stage === 'ballot' ? 'current' : decision ? 'done' : 'todo';
		const s3: State =
			stage === 'adopted' ? 'done' : stage === 'rejected' ? (failedAtSupport ? 'todo' : 'failed') : 'todo';
		return [
			{ state: s1, label: t('initiative.step.proposal'), date: support?.opensAt ?? createdAt },
			{ state: s2, label: t('initiative.step.ballot'), date: decision?.opensAt ?? null },
			{
				state: s3,
				label:
					stage === 'adopted'
						? t('stage.adopted')
						: stage === 'rejected'
							? t('stage.rejected')
							: t('initiative.step.decided'),
				date: decidedAt
			}
		];
	});
</script>

<ol class="stepper" aria-label={t('initiative.timeline')}>
	{#each steps as step, i (i)}
		<li class={step.state} aria-current={step.state === 'current' ? 'step' : undefined}>
			<span class="dot">
				{#if step.state === 'done'}<Icon name="check" size={14} strokeWidth={3} />
				{:else if step.state === 'failed'}<Icon name="x" size={14} strokeWidth={3} />
				{:else}{i + 1}{/if}
			</span>
			<span class="text">
				<strong>{step.label}</strong>
				{#if step.date}<span class="xsmall muted">{i18n().date(step.date)}</span>{/if}
			</span>
		</li>
	{/each}
</ol>

<style>
	.stepper {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		counter-reset: step;
	}
	li {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 0.4rem;
	}
	li:not(:last-child)::after {
		content: '';
		position: absolute;
		top: 0.95rem;
		inset-inline-start: calc(50% + 1.2rem);
		inset-inline-end: calc(-50% + 1.2rem);
		height: 2px;
		background: var(--line-2);
	}
	li.done:not(:last-child)::after {
		background: var(--primary);
	}
	.dot {
		display: grid;
		place-items: center;
		width: 1.9rem;
		height: 1.9rem;
		border-radius: 50%;
		font-size: 0.8rem;
		font-weight: 700;
		background: var(--surface);
		border: 2px solid var(--line-2);
		color: var(--ink-3);
	}
	.done .dot {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}
	.current .dot {
		border-color: var(--accent);
		color: var(--accent);
		box-shadow: 0 0 0 4px rgb(0 159 227 / 18%);
	}
	.failed .dot {
		background: var(--no);
		border-color: var(--no);
		color: #fff;
	}
	.text {
		display: grid;
		line-height: 1.3;
		font-size: 0.88rem;
	}
	.todo strong {
		color: var(--ink-3);
		font-weight: 550;
	}
</style>
