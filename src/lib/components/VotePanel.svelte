<script lang="ts">
	import { enhanced } from '#lib/forms.js';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';
	import { CHOICES, isOpenView, supportNeeded, type ChoiceValue, type VotingView } from '#lib/voting.js';
	import Avatar from './Avatar.svelte';
	import Callout from './Callout.svelte';
	import Icon from './Icon.svelte';
	import ProgressBar from './ProgressBar.svelte';

	interface Me {
		ballot: ChoiceValue | null;
		chain: { username: string; displayName: string; scope: string }[];
		cycle: boolean;
		weight: number;
		hasBallotDelegation: boolean;
		suggestions: { username: string; displayName: string }[];
	}

	let {
		user,
		me,
		voting,
		returnTo,
		error,
		delegateError
	}: {
		user: { username: string; isAi: boolean; verified: boolean } | null;
		me: Me | null;
		voting: VotingView | null;
		returnTo: string;
		error?: string;
		delegateError?: string;
	} = $props();

	const i18n = useI18n();
	const t = $derived(i18n().t);

	const open = $derived(isOpenView(voting));
	const isSupport = $derived(voting?.kind === 'support');
	const needed = $derived(voting ? supportNeeded(voting) : 1);
	const supportCount = $derived(voting?.results?.yes ?? 0);
	let selected = $state<ChoiceValue | null>(null);
	let editing = $state(false);
	let busy = $state(false);

	$effect(() => {
		selected = me?.ballot ?? null;
		editing = false;
	});

	const tone = (c: ChoiceValue) => (c === 1 ? 'yes' : c === -1 ? 'no' : 'abstain');
	const submit = () => {
		busy = true;
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			busy = false;
		};
	};
</script>

<section class="card raised vote-panel" aria-labelledby="vote-title">
	<h2 id="vote-title" class="card-title row" style="gap:.5rem">
		<Icon name="vote" size={20} />
		{t('vote.title')}
	</h2>

	{#if !voting || !open}
		<p class="muted">{t('vote.closed')}</p>
	{:else if !user}
		<p>{t('vote.signinText')}</p>
		<a class="btn primary block" href="/login?next={encodeURIComponent(returnTo)}">{t('vote.signin')}</a>
	{:else if user.isAi}
		<Callout type="info">{t('vote.aiAccount')}</Callout>
	{:else if !user.verified}
		<Callout type="warn">{t('vote.unverified')}</Callout>
		<a class="btn block" href="/dashboard" style="margin-top:.75rem">{t('nav.dashboard')}</a>
	{:else if me}
		{#if error}
			<div class="gap"><Callout type="error">{t(error as MessageKey)}</Callout></div>
		{/if}

		{#if isSupport}
			<div class="support-meter">
				<div class="row between small">
					<strong class="tabular">
						{t('vote.supportProgress', { count: i18n().number(supportCount), needed: i18n().number(needed) })}
					</strong>
				</div>
				<ProgressBar value={supportCount} max={needed} label={t('stage.proposal')} />
				<p class="xsmall muted">{t('vote.supportHint', { percent: i18n().percent(voting.quorum) })}</p>
			</div>

			{#if me.ballot === 1}
				<div class="voted yes">
					<Icon name="checkCircle" size={20} />
					<div>
						<strong>{t('vote.supported')}</strong>
						<p class="xsmall">{t('vote.onlyYou')}</p>
					</div>
				</div>
				<form method="POST" action="?/retract" {@attach enhanced(submit)}>
					<input type="hidden" name="votingId" value={voting.id} />
					<button class="btn block ghost sm" disabled={busy}>{t('vote.withdrawSupport')}</button>
				</form>
			{:else}
				<form method="POST" action="?/vote" {@attach enhanced(submit)}>
					<input type="hidden" name="votingId" value={voting.id} />
					<input type="hidden" name="choice" value="1" />
					<button class="btn primary block lg" disabled={busy}>
						<Icon name="thumbsUp" size={18} />
						{t('vote.support')}
					</button>
				</form>
			{/if}
		{:else if me.ballot !== null && !editing}
			<div class="voted {tone(me.ballot)}">
				<Icon name="lock" size={20} />
				<div>
					<span class="xsmall">{t('vote.youVoted')}</span>
					<strong class="choice-text">{t(`choice.${me.ballot}`)}</strong>
					<p class="xsmall">{t('vote.onlyYou')}</p>
				</div>
			</div>
			<div class="row two">
				<button class="btn sm" type="button" onclick={() => (editing = true)}>{t('vote.change')}</button>
				<form method="POST" action="?/retract" {@attach enhanced(submit)}>
					<input type="hidden" name="votingId" value={voting.id} />
					<button class="btn sm ghost" disabled={busy}>{t('vote.retract')}</button>
				</form>
			</div>
		{:else}
			<form method="POST" action="?/vote" {@attach enhanced(submit)}>
				<input type="hidden" name="votingId" value={voting.id} />
				<fieldset>
					<legend class="label">{t('vote.choose')}</legend>
					<div class="choices">
						{#each CHOICES as c (c)}
							<label class={['choice', tone(c), { checked: selected === c }]}>
								<input type="radio" name="choice" value={c} bind:group={selected} required />
								<span class="mark" aria-hidden="true">
									<Icon name={c === 1 ? 'check' : c === -1 ? 'x' : 'info'} size={16} strokeWidth={2.6} />
								</span>
								<span>{t(`choice.${c}`)}</span>
							</label>
						{/each}
					</div>
				</fieldset>
				<button class="btn primary block lg" disabled={busy || selected === null}>
					<Icon name="lock" size={18} />
					{t('vote.cast')}
				</button>
				{#if editing}
					<button class="btn ghost block sm" type="button" onclick={() => (editing = false)}>
						{t('common.cancel')}
					</button>
				{/if}
			</form>
			<p class="xsmall muted center">{t('vote.closes', { when: i18n().relative(voting.closesAt) })}</p>
		{/if}

		<hr class="divider" />

		<div class="delegation small">
			{#if me.ballot !== null}
				{#if me.chain.length}
					<p class="row" style="gap:.5rem"><Icon name="info" size={16} /> {t('vote.overrides')}</p>
				{/if}
			{:else if me.cycle}
				<Callout type="warn">{t('vote.delegationCycle')}</Callout>
			{:else if me.chain.length}
				<div class="chain">
					<Avatar name={me.chain[0].displayName} seed={me.chain[0].username} size={30} />
					<p>
						{t('vote.delegatedTo', { name: me.chain[0].displayName })}
						{#if me.chain.length > 1}
							<span class="muted">
								{t('vote.delegatedVia', { chain: me.chain.map((l) => l.displayName).join(' → ') })}
							</span>
						{/if}
					</p>
				</div>
			{:else}
				<p class="muted">{t('vote.noDelegation')}</p>
			{/if}

			{#if me.weight > 0}
				<Callout type="warn">
					{t('vote.carriesNotice', { count: me.weight })}
					{#if me.ballot === null}{t('vote.public')}{/if}
				</Callout>
			{/if}

			<details class="delegate-this" open={!!delegateError}>
				<summary><Icon name="delegate" size={16} /> {t('vote.delegateThis')}</summary>
				<form method="POST" action="?/delegate" {@attach enhanced(submit)}>
					<label class="sr-only" for="delegate-input">{t('delegations.to')}</label>
					<div class="row nowrap">
						<input
							id="delegate-input"
							name="delegate"
							list="delegate-suggestions"
							placeholder={t('delegations.to')}
							autocomplete="off"
							autocapitalize="none"
							required
							aria-invalid={!!delegateError}
						/>
						<button class="btn sm primary" disabled={busy}>{t('delegations.save')}</button>
					</div>
					<datalist id="delegate-suggestions">
						{#each me.suggestions as s (s.username)}
							{#if s.username !== user.username}<option value={s.username}>{s.displayName}</option>{/if}
						{/each}
					</datalist>
					{#if delegateError}<span class="error-text">{t(delegateError as MessageKey)}</span>{/if}
					<span class="hint">{t('delegations.publicNotice')}</span>
				</form>
				{#if me.hasBallotDelegation}
					<form method="POST" action="?/undelegate" {@attach enhanced(submit)}>
						<button class="link-btn muted small">{t('delegations.remove')}</button>
					</form>
				{/if}
			</details>
		</div>
	{/if}
</section>

<style>
	.vote-panel {
		display: grid;
		gap: 0.9rem;
	}
	.vote-panel > :global(*) {
		margin: 0;
	}
	.gap {
		margin-bottom: 0.25rem;
	}
	.support-meter {
		display: grid;
		gap: 0.45rem;
	}
	.support-meter p {
		margin: 0;
	}
	.choices {
		display: grid;
		gap: 0.5rem;
		margin: 0.5rem 0 1rem;
	}
	.choice {
		--c: var(--ink-3);
		--bg: var(--surface-2);
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem 1rem;
		border: 2px solid var(--line);
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-weight: 600;
		transition:
			border-color 0.15s,
			background 0.15s;
	}
	.choice.yes {
		--c: var(--yes);
		--bg: var(--yes-50);
	}
	.choice.no {
		--c: var(--no);
		--bg: var(--no-50);
	}
	.choice.abstain {
		--c: var(--abstain);
		--bg: var(--abstain-50);
	}
	.choice:hover {
		border-color: color-mix(in srgb, var(--c) 45%, white);
	}
	.choice.checked {
		border-color: var(--c);
		background: var(--bg);
	}
	.choice input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.choice:has(input:focus-visible) {
		box-shadow: var(--focus);
	}
	.mark {
		display: grid;
		place-items: center;
		width: 1.6rem;
		height: 1.6rem;
		border-radius: 50%;
		border: 2px solid var(--line-2);
		color: transparent;
		transition: all 0.15s;
	}
	.checked .mark {
		background: var(--c);
		border-color: var(--c);
		color: #fff;
	}
	.voted {
		display: flex;
		gap: 0.75rem;
		align-items: flex-start;
		padding: 0.9rem 1rem;
		border-radius: var(--radius-sm);
		background: var(--surface-2);
	}
	.voted p {
		margin: 0.2rem 0 0;
		opacity: 0.85;
	}
	.voted.yes {
		background: var(--yes-50);
		color: #0a5c40;
	}
	.voted.no {
		background: var(--no-50);
		color: #861f33;
	}
	.voted.abstain {
		background: var(--abstain-50);
		color: #3b404b;
	}
	.choice-text {
		display: block;
		font-size: 1.25rem;
	}
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
	}
	.two form,
	.two .btn,
	.two form .btn {
		width: 100%;
	}
	.center {
		text-align: center;
	}
	.divider {
		margin: 0.25rem 0;
	}
	.delegation {
		display: grid;
		gap: 0.75rem;
	}
	.delegation p {
		margin: 0;
	}
	.chain {
		display: flex;
		gap: 0.7rem;
		align-items: flex-start;
	}
	.chain span {
		display: block;
	}
	.delegate-this summary {
		display: inline-flex;
		gap: 0.4rem;
		align-items: center;
		cursor: pointer;
		color: var(--primary);
		font-weight: 600;
	}
	.delegate-this form {
		display: grid;
		gap: 0.4rem;
		margin-top: 0.6rem;
	}
	.nowrap {
		flex-wrap: nowrap;
		gap: 0.5rem;
	}
	.nowrap input {
		min-height: 2.25rem;
		padding-block: 0.35rem;
	}
</style>
