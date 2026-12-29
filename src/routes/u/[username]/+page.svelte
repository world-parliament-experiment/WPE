<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import InitiativeCard from '#lib/components/InitiativeCard.svelte';
	import { busySubmit, enhanced } from '#lib/forms.js';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	const p = $derived(data.profile);
	let busy = $state(false);

	const general = $derived(data.myDelegations.find((d) => d.scope === 'platform'));
	const tone = (choice: number) => (choice === 1 ? 'yes' : choice === -1 ? 'no' : 'abstain');
</script>

<svelte:head>
	<title>{p.displayName} · {t('meta.title')}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="container">
	<header class="profile-head card raised">
		<Avatar name={p.displayName} seed={p.username} size={88} />
		<div class="who">
			<h1>{p.displayName}</h1>
			<p class="muted row meta">
				<span>@{p.username}</span>
				{#if p.country}<span>
						{flag(p.country)}
						{[p.city, i18n().country(p.country)].filter(Boolean).join(', ')}
					</span>{/if}
				<span>{t('profile.joined', { when: i18n().date(p.createdAt) })}</span>
				{#if p.isAi}<span class="badge role"><Icon name="ai" size={13} /> {t('profile.ai')}</span>{/if}
				{#if p.role !== 'user'}<span class="badge role">{p.role}</span>{/if}
			</p>
			{#if p.bio}<p class="bio">{p.bio}</p>{/if}
		</div>
		<dl class="stats">
			<div>
				<dt>{t('profile.trustedBy')}</dt>
				<dd class="stat-num">{i18n().number(data.stats.trustedBy)}</dd>
			</div>
			<div>
				<dt>{t('profile.initiatives')}</dt>
				<dd class="stat-num">{i18n().number(data.stats.authored)}</dd>
			</div>
		</dl>
	</header>

	<div class="layout-aside section tight">
		<div class="stack">
			<section>
				<div class="section-head">
					<h2>{t('profile.publicVotes')}</h2>
					<p>{t('profile.publicVotesLead', { name: p.displayName })}</p>
				</div>
				{#if data.stats.publicVotes.length}
					<div class="table-wrap card flat">
						<table>
							<thead>
								<tr>
									<th>{t('delegations.ballot')}</th>
									<th>{t('results.public.choice')}</th>
									<th class="num">{t('results.public.weight')}</th>
								</tr>
							</thead>
							<tbody>
								{#each data.stats.publicVotes as v, i (i)}
									<tr>
										<td>
											<a href="/initiatives/{v.slug}">{v.title}</a>
											<span class="xsmall muted sub">
												{t(v.kind === 'support' ? 'results.support' : 'results.decision')}
												{#if v.talliedAt}· {i18n().date(v.talliedAt)}{/if}
											</span>
										</td>
										<td><span class="choice {tone(v.choice)}">{t(`choice.${v.choice}` as MessageKey)}</span></td>
										<td class="num tabular">{i18n().number(v.weight)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{:else}
					<div class="empty">
						<Icon name="scale" size={28} />
						<p>{t('profile.publicVotesNone')}</p>
					</div>
				{/if}
			</section>

			{#if data.proposals.length}
				<section>
					<div class="section-head row between">
						<h2>{t('profile.initiatives')}</h2>
					</div>
					<div class="grid grid-2">
						{#each data.proposals as item (item.id)}<InitiativeCard {item} />{/each}
					</div>
				</section>
			{/if}
		</div>

		<aside class="sticky">
			{#if data.isMe}
				<a class="btn block" href="/settings"><Icon name="settings" size={16} /> {t('profile.edit')}</a>
			{:else if !p.isAi}
				<section class="card">
					<h2 class="h4 row" style="gap:.5rem">
						<Icon name="delegate" size={20} />
						{t('profile.delegate', { name: p.displayName })}
					</h2>
					{#if data.myDelegations.length}
						<ul class="list small">
							{#each data.myDelegations as d, i (i)}
								<li class="row" style="gap:.4rem">
									<Icon name="checkCircle" size={15} />
									{t('profile.delegatedToThem', { name: p.displayName })}
									<span class="muted">
										{d.target ? t('delegations.for', { target: d.target }) : t('delegations.everything')}
									</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if !general}
						<p class="small muted">{t('profile.delegateLead', { name: p.displayName })}</p>
						{#if data.myPlatformDelegate}
							<p class="small">
								<Icon name="info" size={14} />
								{t('profile.replaces', { name: data.myPlatformDelegate })}
							</p>
						{/if}
						{#if form?.error}<div class="gap"><Callout type="error">{t(form.error as MessageKey)}</Callout></div>{/if}
						{#if data.user}
							<form method="POST" action="?/delegate" {@attach enhanced(busySubmit((b) => (busy = b)))}>
								<button class="btn primary block" disabled={busy}>{t('delegations.scope.platform')}</button>
							</form>
						{:else}
							<a class="btn primary block" href="/login?next=/u/{p.username}">{t('delegations.loginCta')}</a>
						{/if}
					{/if}
					<a class="btn ghost block topic-link" href="/delegations?to={p.username}&scope=category#add">
						{t('profile.delegateTopic')}
					</a>
					<p class="xsmall muted">{t('delegations.publicNotice')}</p>
				</section>
			{/if}
		</aside>
	</div>
</div>

<style>
	.profile-head {
		display: grid;
		grid-template-columns: auto 1fr auto;
		gap: 1.5rem;
		align-items: center;
		margin-top: 2rem;
	}
	.profile-head h1 {
		margin: 0 0 0.2rem;
	}
	.meta {
		gap: 0.3rem 1rem;
		font-size: 0.92rem;
	}
	.bio {
		margin: 0.6rem 0 0;
		max-width: 60ch;
		white-space: pre-line;
	}
	.stats {
		display: flex;
		gap: 2rem;
		margin: 0;
		text-align: center;
	}
	.stats dt {
		font-size: 0.78rem;
		color: var(--ink-3);
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-weight: 650;
	}
	.stats dd {
		margin: 0;
	}
	.sub {
		display: block;
	}
	.choice {
		font-weight: 700;
	}
	.choice.yes {
		color: var(--yes);
	}
	.choice.no {
		color: var(--no);
	}
	.choice.abstain {
		color: var(--abstain);
	}
	.topic-link {
		margin: 0.5rem 0;
	}
	@media (max-width: 720px) {
		.profile-head {
			grid-template-columns: auto 1fr;
		}
		.stats {
			grid-column: 1 / -1;
			justify-content: flex-start;
			text-align: start;
		}
	}
</style>
