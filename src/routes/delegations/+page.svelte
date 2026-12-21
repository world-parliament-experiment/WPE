<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import DelegateCard from '#lib/components/DelegateCard.svelte';
	import DelegateForm from '#lib/components/DelegateForm.svelte';
	import DelegationDiagram from '#lib/components/DelegationDiagram.svelte';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { enhanced } from '#lib/forms.js';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';
	import { untrack } from 'svelte';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	type Scope = 'platform' | 'category' | 'initiative';
	const SCOPES: { value: Scope; icon: IconName }[] = [
		{ value: 'platform', icon: 'globe' },
		{ value: 'category', icon: 'layers' },
		{ value: 'initiative', icon: 'vote' }
	];
	let scope: Scope = $state(untrack(() => (form?.values?.scope as Scope) ?? data.prefill?.scope ?? 'platform'));
	const incomingTotal = $derived(data.incoming?.people ?? 0);

	const target = (d: NonNullable<typeof data.mine>[number]) =>
		d.scope === 'platform'
			? t('delegations.everything')
			: t('delegations.for', { target: (d.scope === 'category' ? d.categoryName : d.initiativeTitle) ?? '' });
	const href = (d: NonNullable<typeof data.mine>[number]) =>
		d.scope === 'category'
			? `/topics/${d.categorySlug}`
			: d.scope === 'initiative'
				? `/initiatives/${d.initiativeSlug}`
				: null;
</script>

<svelte:head><title>{t('delegations.title')} · {t('meta.title')}</title></svelte:head>

<div class="container">
	<header class="page-head">
		<h1>{t('delegations.title')}</h1>
		<p class="lead">{t('delegations.lead')}</p>
	</header>

	{#if !data.mine}
		<div class="grid grid-2 intro">
			<div class="card">
				<h2>{t('delegations.loginTitle')}</h2>
				<p>{t('home.how.lead')}</p>
				<Callout type="private">{t('delegations.publicNotice')}</Callout>
				<div class="row" style="margin-top:1rem">
					<a class="btn primary" href="/login?next=/delegations">{t('delegations.loginCta')}</a>
					<a class="btn ghost" href="/about#liquid">{t('nav.about')}</a>
				</div>
			</div>
			<div class="card diagram"><DelegationDiagram /></div>
		</div>
		{#if data.suggestions.length}
			<section class="section tight">
				<h2 class="h4">{t('delegations.suggestions')}</h2>
				<div class="grid grid-3">
					{#each data.suggestions as d (d.username)}<DelegateCard delegate={d} />{/each}
				</div>
			</section>
		{/if}
	{:else}
		<div class="layout-aside">
			<div class="stack">
				<section class="card">
					<h2 class="h4">{t('delegations.yours')}</h2>
					{#if data.mine.length}
						<ul class="list mine">
							{#each data.mine as d (d.id)}
								{const link = $derived(href(d))}
								<li class="row">
									<span class="scope-icon" title={t(`delegations.scope.${d.scope}` as MessageKey)}>
										<Icon name={SCOPES.find((s) => s.value === d.scope)!.icon} size={18} />
									</span>
									<span class="what">
										<span class="xsmall muted">
											{#if link}<a href={link}>{target(d)}</a>{:else}{target(d)}{/if}
											· {t('delegations.since', { when: i18n().date(d.createdAt) })}
										</span>
										<a class="who" href="/u/{d.delegate.username}">
											<Avatar name={d.delegate.displayName} seed={d.delegate.username} size={28} />
											<strong>{d.delegate.displayName}</strong>
											<span class="muted small">@{d.delegate.username}</span>
										</a>
									</span>
									<form
										method="POST"
										action="?/revoke"
										{@attach enhanced(({ cancel }) => {
											if (!confirm(t('delegations.revokeConfirm'))) cancel();
										})}
									>
										<input type="hidden" name="scope" value={d.scope} />
										<input type="hidden" name="categoryId" value={d.categoryId ?? ''} />
										<input type="hidden" name="initiativeId" value={d.initiativeId ?? ''} />
										<button class="btn sm ghost"><Icon name="undo" size={15} /> {t('delegations.remove')}</button>
									</form>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="muted">{t('delegations.none')}</p>
					{/if}
					<p class="xsmall muted precedence"><Icon name="info" size={14} /> {t('delegations.precedence')}</p>
				</section>

				<section class="card" id="add">
					<h2 class="h4">{t('delegations.add')}</h2>
					<DelegateForm
						action="?/save"
						id="delegate-to"
						value={form?.values?.delegate ?? data.prefill?.delegate ?? ''}
						error={form?.error}
						suggestions={data.suggestions}
					>
						<fieldset class="scopes">
							<legend class="label">{t('delegations.scope')}</legend>
							{#each SCOPES as s (s.value)}
								<label class={['scope', scope === s.value && 'active']}>
									<input type="radio" name="scope" value={s.value} bind:group={scope} />
									<Icon name={s.icon} size={18} />
									{t(`delegations.scope.${s.value}` as MessageKey)}
								</label>
							{/each}
						</fieldset>
						{#if scope === 'category'}
							<div class="field">
								<label for="categoryId">{t('delegations.topic')}</label>
								<select id="categoryId" name="categoryId" required>
									<option value="" disabled selected={!form?.values?.categoryId}>{t('delegations.chooseTopic')}</option>
									{#each data.categories as c (c.id)}
										<option value={c.id} selected={c.id === form?.values?.categoryId}>
											{c.countryCode ? `${flag(c.countryCode)} ` : ''}{c.name}
										</option>
									{/each}
								</select>
							</div>
						{:else if scope === 'initiative'}
							<div class="field">
								<label for="initiativeId">{t('delegations.ballot')}</label>
								<select id="initiativeId" name="initiativeId" required>
									<option value="" disabled selected={!form?.values?.initiativeId}>
										{t('delegations.chooseBallot')}
									</option>
									{#each data.initiatives as i (i.id)}
										<option value={i.id} selected={i.id === form?.values?.initiativeId}>{i.title}</option>
									{/each}
								</select>
							</div>
						{/if}
					</DelegateForm>
				</section>
			</div>

			<aside class="stack">
				<section class="card">
					<h2 class="h4">{t('delegations.incoming')}</h2>
					{#if incomingTotal}
						<p class="total">{t('delegations.incomingCount', { count: incomingTotal })}</p>
						<ul class="list incoming">
							{#each data.incoming?.byTarget ?? [] as d, i (i)}
								<li class="row">
									<span class="small">
										{d.scope === 'platform'
											? t('delegations.everything')
											: t('delegations.for', { target: (d.categoryName ?? d.initiativeTitle) || '' })}
									</span>
									<span class="count tabular">{i18n().number(d.count)}</span>
								</li>
							{/each}
						</ul>
						<Callout type="private">{t('delegations.incomingNotice')}</Callout>
					{:else}
						<p class="muted small">{t('delegations.incomingNone')}</p>
					{/if}
				</section>
				{#if data.suggestions.length}
					<section>
						<h2 class="h4">{t('delegations.suggestions')}</h2>
						<div class="stack">
							{#each data.suggestions as d (d.username)}<DelegateCard delegate={d} />{/each}
						</div>
					</section>
				{/if}
			</aside>
		</div>
	{/if}
</div>

<style>
	.intro {
		align-items: stretch;
	}
	.diagram {
		display: grid;
		place-items: center;
	}
	.mine li {
		gap: 0.8rem;
		flex-wrap: nowrap;
	}
	.scope-icon {
		display: grid;
		place-items: center;
		width: 2.2rem;
		height: 2.2rem;
		border-radius: 50%;
		background: var(--primary-50);
		color: var(--primary);
		flex: none;
	}
	.what {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 0.2rem;
	}
	.who {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		color: var(--ink);
		text-decoration: none;
	}
	.who:hover strong {
		color: var(--primary);
	}
	.precedence {
		display: flex;
		gap: 0.4rem;
		align-items: flex-start;
		margin: 0.8rem 0 0;
	}
	.scopes {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
		border: 0;
		padding: 0;
		margin: 0 0 1rem;
	}
	.scopes legend {
		margin-bottom: 0.4rem;
	}
	.scope {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.3rem;
		padding: 0.75rem 0.5rem;
		border: 1.5px solid var(--line-2);
		border-radius: var(--radius-sm);
		cursor: pointer;
		font-weight: 600;
		font-size: 0.9rem;
		text-align: center;
		transition:
			border-color 0.15s,
			background 0.15s;
	}
	.scope:hover {
		border-color: var(--primary);
	}
	.scope.active {
		border-color: var(--primary);
		background: var(--primary-50);
		color: var(--primary);
	}
	.scope:has(input:focus-visible) {
		box-shadow: var(--focus);
	}
	.scope input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.incoming li {
		justify-content: space-between;
		gap: 0.6rem;
		flex-wrap: nowrap;
	}
	.incoming .count {
		font-weight: 700;
	}
	.total {
		font-weight: 600;
		margin: 0 0 0.25rem;
	}
</style>
