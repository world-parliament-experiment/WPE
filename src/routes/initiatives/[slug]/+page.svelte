<script lang="ts">
	import { enhanced } from '#lib/forms.js';
	import { page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import CommentThread from '#lib/components/CommentThread.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import LifecycleStepper from '#lib/components/LifecycleStepper.svelte';
	import PublicRecord from '#lib/components/PublicRecord.svelte';
	import ResultBars from '#lib/components/ResultBars.svelte';
	import StageBadge from '#lib/components/StageBadge.svelte';
	import VotePanel from '#lib/components/VotePanel.svelte';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';
	import { excerpt, renderText } from '#lib/text.js';
	import type { VotingView } from '#lib/voting.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const ini = $derived(data.initiative);
	const voting = $derived.by((): VotingView | null => {
		if (data.decision && data.activeVotingId === data.decision.id) return data.decision;
		if (data.support && data.activeVotingId === data.support.id) return data.support;
		return data.decision ?? data.support;
	});
	const byline = $derived(t('initiative.by', { name: '\u0000' }).split('\u0000'));
	const returnTo = $derived(page.url.pathname);
	const shown = (v: VotingView | null): v is VotingView & { results: NonNullable<VotingView['results']> } =>
		!!v && !!v.results && v.state === 'closed';

	let copied = $state(false);
	async function share() {
		const url = page.url.href;
		if (navigator.share) {
			await navigator.share({ title: ini.title, url }).catch(() => {});
		} else {
			await navigator.clipboard.writeText(url);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		}
	}

	const formError = $derived((form as { error?: string } | null)?.error);
	const delegateError = $derived((form as { delegateError?: string } | null)?.delegateError);
	const commentError = $derived((form as { commentError?: string; body?: string } | null)?.commentError);
	const commentDraft = $derived((form as { body?: string } | null)?.body ?? '');
</script>

<svelte:head>
	<title>{ini.title} · {t('meta.title')}</title>
	<meta name="description" content={excerpt(ini.summary || ini.body, 160)} />
	<meta property="og:title" content={ini.title} />
	<meta property="og:description" content={excerpt(ini.summary || ini.body, 200)} />
</svelte:head>

<div class="container">
	<nav class="crumbs small" aria-label="Breadcrumb">
		<a href="/initiatives">{t('nav.explore')}</a>
		<Icon name="chevronRight" size={14} />
		<a href="/topics/{data.category.slug}">
			{#if data.category.countryCode}{flag(data.category.countryCode)}{/if}
			{data.category.name}
		</a>
	</nav>

	<div class="layout-aside">
		<article class="main">
			<header class="head">
				<div class="row">
					<StageBadge stage={ini.stage} hidden={ini.hidden} />
					<span class="xsmall muted">{t('initiative.views', { count: i18n().number(ini.views) })}</span>
				</div>
				<h1>{ini.title}</h1>
				{#if ini.summary}<p class="lead">{ini.summary}</p>{/if}

				<div class="row between byline">
					<div class="row author">
						{#if data.author}
							<Avatar name={data.author.displayName} seed={data.author.username} size={36} ai={data.author.isAi} />
							<span class="small">
								{byline[0]}<a href="/u/{data.author.username}">{data.author.displayName}</a>{byline[1]}
								<span class="muted">· {i18n().date(ini.createdAt)}</span>
							</span>
						{:else}
							<span class="small muted">{i18n().date(ini.createdAt)}</span>
						{/if}
					</div>
					<div class="row actions">
						{#if data.me}
							<form method="POST" action="?/follow" {@attach enhanced()}>
								<button class="btn sm" aria-pressed={data.me.following}>
									<Icon name={data.me.following ? 'bellOff' : 'bell'} size={16} />
									{data.me.following ? t('initiative.following') : t('initiative.follow')}
								</button>
							</form>
						{/if}
						<button class="btn sm" onclick={share}>
							<Icon name={copied ? 'check' : 'share'} size={16} />
							{t('initiative.share')}
						</button>
					</div>
				</div>
			</header>

			{#if ini.hidden}
				<Callout type="warn">{t('initiative.hiddenNotice')}</Callout>
			{/if}

			<div class="card flat stepper-card">
				<LifecycleStepper
					stage={ini.stage}
					support={data.support}
					decision={data.decision}
					createdAt={ini.createdAt}
					decidedAt={ini.decidedAt}
				/>
			</div>

			{#if shown(data.decision)}
				<section class="card results-card" aria-labelledby="results-title">
					<div class="row between">
						<h2 id="results-title" class="card-title">{t('results.title')}</h2>
						<span class={['badge', data.decision.outcome === 'accepted' ? 'adopted' : 'rejected']}>
							{t(`outcome.${data.decision.outcome}` as MessageKey)}
						</span>
					</div>
					<ResultBars voting={data.decision} />
				</section>
			{/if}

			<div class="prose body">
				{@html renderText(ini.body)}
			</div>
			{#if ini.sourceUrl}
				<p class="small">
					<Icon name="external" size={14} />
					{t('initiative.source')}:
					<a href={ini.sourceUrl} rel="noopener nofollow ugc" target="_blank">{new URL(ini.sourceUrl).hostname}</a>
				</p>
			{/if}

			{#if data.records.decision}
				<div class="card"><PublicRecord record={data.records.decision} /></div>
			{/if}
			{#if data.records.support && data.records.support.length}
				<details class="card support-record">
					<summary class="row between">
						<strong>{t('results.support')} – {t('results.public.title')}</strong>
						<Icon name="chevronDown" size={16} />
					</summary>
					<PublicRecord record={data.records.support} />
				</details>
			{/if}

			<div class="card">
				<CommentThread
					comments={data.comments}
					user={data.user}
					moderator={data.moderator}
					{returnTo}
					error={commentError}
					draft={commentDraft}
				/>
			</div>
		</article>

		<aside class="sticky aside">
			<VotePanel user={data.user} me={data.me} {voting} {returnTo} error={formError} {delegateError} />

			{#if data.support?.state === 'closed' && data.support.results && ini.stage !== 'proposal'}
				<div class="card small">
					<h2 class="card-title">{t('results.support')}</h2>
					<dl class="kv">
						<dt>{t('choice.1')}</dt>
						<dd class="tabular">{i18n().number(data.support.results.yes)}</dd>
						<dt>{t('results.public.weight')}</dt>
						<dd class="tabular">{i18n().number(data.support.results.yesDelegated)}</dd>
						<dt>{t('results.turnout')}</dt>
						<dd class="tabular">
							{i18n().percent(data.support.eligible ? data.support.results.yes / data.support.eligible : 0)}
						</dd>
					</dl>
				</div>
			{/if}

			{#if data.discord}
				<div class="card small">
					<h2 class="card-title"><Icon name="message" size={16} /> {t('initiative.discord.title')}</h2>
					<p>{t('initiative.discord.lead')}</p>
					<a class="btn sm block" href={data.discord.url} target="_blank" rel="noopener">
						{t('initiative.discord.open')}
						<Icon name="external" size={14} />
					</a>
					{#if data.discord.inviteUrl}
						<p class="xsmall muted invite">
							<a href={data.discord.inviteUrl} target="_blank" rel="noopener">{t('initiative.discord.join')}</a>
						</p>
					{/if}
				</div>
			{/if}

			{#if data.moderator}
				<form method="POST" action="?/toggleHidden" {@attach enhanced()} class="card small">
					<h2 class="card-title"><Icon name="shield" size={16} /> {t('nav.admin')}</h2>
					<button class="btn sm block danger">{ini.hidden ? t('admin.unhide') : t('admin.hide')}</button>
				</form>
			{/if}
		</aside>
	</div>
</div>

<style>
	.invite {
		margin: 0.6rem 0 0;
		text-align: center;
	}
	.crumbs {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding-top: 1.5rem;
		color: var(--ink-3);
	}
	.crumbs a {
		color: var(--ink-3);
		text-decoration: none;
	}
	.crumbs a:hover {
		color: var(--primary);
	}
	.layout-aside {
		margin-top: 1rem;
	}
	.main {
		display: grid;
		gap: 1.5rem;
		min-width: 0;
	}
	.head h1 {
		margin: 0.75rem 0 0.75rem;
		font-size: clamp(1.7rem, 1.2rem + 2vw, 2.5rem);
	}
	.byline {
		margin-top: 1rem;
		padding-block: 1rem;
		border-block: 1px solid var(--line);
	}
	.author {
		gap: 0.6rem;
		flex-wrap: nowrap;
	}
	.actions {
		gap: 0.5rem;
	}
	.stepper-card {
		padding-block: 1.25rem 1rem;
	}
	.body {
		max-width: 70ch;
	}
	.aside {
		display: grid;
		gap: 1rem;
	}
	.support-record summary {
		cursor: pointer;
		list-style: none;
	}
	.support-record[open] summary {
		margin-bottom: 1rem;
	}
	.card-title {
		display: flex;
		gap: 0.4rem;
		align-items: center;
	}
</style>
