<script lang="ts">
	import Callout from '#lib/components/Callout.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { busySubmit, enhanced } from '#lib/forms.js';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);
	const submit = busySubmit((b) => (busy = b));

	const li = $derived(data.status.linkedin);
	const fb = $derived(data.status.facebook);
	const dc = $derived(data.discord);
	const counts = $derived({
		pending: data.status.counts.pending ?? 0,
		sent: data.status.counts.sent ?? 0,
		failed: data.status.counts.failed ?? 0
	});
	const date = (d: Date | null) => (d ? i18n().date(d) : t('admin.social.unknown'));
	const soon = (d: Date | null, days: number) => !!d && d.getTime() - Date.now() < days * 86_400_000;
</script>

<svelte:head><title>{t('admin.social')} · {t('admin.title')}</title></svelte:head>

<h1>{t('admin.social')}</h1>
<p class="small muted">{t('admin.social.lead')}</p>

{#if !data.status.enabled}
	<div class="gap"><Callout type="warn">{t('admin.social.disabled')}</Callout></div>
{/if}
{#if form?.error}
	<div class="gap"><Callout type="error">{t('admin.social.error', { message: form.error })}</Callout></div>
{/if}

<div class="grid grid-2 gap">
	<section class="card" aria-labelledby="li-h">
		<h2 class="h4" id="li-h">LinkedIn</h2>
		{#if !li.configured}
			<p class="muted">{t('admin.social.notConfigured')} (LKIN_ORGANIZATION)</p>
		{:else}
			<p class="small muted">{t('admin.social.organization', { id: li.organization })}</p>
			{#if !li.connected}
				<Callout type="warn">{t('admin.social.notConnected')}</Callout>
			{:else}
				<dl class="facts small">
					<dt>{t('admin.social.accessToken')}</dt>
					<dd class={{ warn: soon(li.accessExpiresAt, 7) }}>{date(li.accessExpiresAt)}</dd>
					<dt>{t('admin.social.refreshToken')}</dt>
					<dd class={{ warn: soon(li.refreshExpiresAt, 30) }}>{date(li.refreshExpiresAt)}</dd>
					<dt>{t('admin.social.lastRefresh')}</dt>
					<dd>{li.lastRefreshAt ? i18n().dateTime(li.lastRefreshAt) : '–'}</dd>
					<dt>{t('admin.social.apiVersion')}</dt>
					<dd class={{ warn: soon(li.apiVersionSunset, 30) }}>
						{li.apiVersionSunset
							? t('admin.social.until', { version: li.apiVersion, date: i18n().date(li.apiVersionSunset) })
							: li.apiVersion}
					</dd>
				</dl>
			{/if}
			{#if li.lastError}<p class="error-text small">{li.lastError}</p>{/if}
			<div class="row actions">
				{#if li.canRefresh}
					<form method="POST" action="?/refresh" {@attach enhanced(submit)}>
						<button class="btn sm" disabled={busy}><Icon name="undo" size={15} /> {t('admin.social.refresh')}</button>
					</form>
				{/if}
				{#if li.canReconnect}
					<!-- No enhancement: the action redirects to linkedin.com. -->
					<form method="POST" action="?/connect">
						<button class="btn sm primary"><Icon name="link" size={15} /> {t('admin.social.reconnect')}</button>
					</form>
				{/if}
			</div>
			{#if li.canReconnect}
				<p class="xsmall muted hint">{t('admin.social.redirectHint')} <code>{data.callbackUrl}</code></p>
			{/if}
		{/if}
	</section>

	<section class="card" aria-labelledby="fb-h">
		<h2 class="h4" id="fb-h">Facebook</h2>
		{#if !fb.configured}
			<p class="muted">{t('admin.social.notConfigured')} (FB_PAGE_ID, FB_PAGE_TOKEN)</p>
		{:else}
			<p class="small muted">{t('admin.social.page', { id: fb.pageId })} · Graph API {fb.graphVersion}</p>
			{#if form?.facebook}
				{#if form.facebook.ok}
					<Callout type="success">
						{t('admin.social.fbOk', { page: form.facebook.page })}
						{form.facebook.expiresAt
							? t('admin.social.fbExpires', { date: i18n().date(form.facebook.expiresAt) })
							: t('admin.social.fbNoExpiry')}
					</Callout>
				{:else}
					<Callout type="error">{t('admin.social.fbBad', { message: form.facebook.message })}</Callout>
				{/if}
			{/if}
			<div class="row actions">
				<form method="POST" action="?/facebook" {@attach enhanced(submit)}>
					<button class="btn sm" disabled={busy}>
						<Icon name="check" size={15} />
						{t('admin.social.checkFacebook')}
					</button>
				</form>
			</div>
		{/if}
	</section>

	<section class="card" aria-labelledby="dc-h">
		<h2 class="h4" id="dc-h">Discord</h2>
		{#if !dc.login && !dc.bot}
			<p class="muted">{t('admin.social.notConfigured')} (DISCORD_CLIENT_ID, DISCORD_BOT_TOKEN …)</p>
		{:else}
			<dl class="facts small">
				<dt>{t('admin.discord.login')}</dt>
				<dd class={{ warn: !dc.login }}>{dc.login ? t('admin.discord.on') : t('admin.discord.off')}</dd>
				<dt>{t('admin.discord.forum')}</dt>
				<dd class={{ warn: !dc.forum || dc.channels < dc.topics }}>
					{dc.forum
						? `${t('admin.discord.channels', { count: dc.channels, total: dc.topics })} · ${t('admin.discord.posts', { count: dc.posts })}`
						: t('admin.discord.off')}
				</dd>
				<dt>{t('admin.discord.roles')}</dt>
				<dd class={{ warn: !dc.roles || dc.failingAccounts > 0 }}>
					{dc.roles ? t('admin.discord.linked', { count: dc.linked }) : t('admin.discord.off')}
					{#if dc.failingAccounts}· {t('admin.discord.failing', { count: dc.failingAccounts })}{/if}
				</dd>
			</dl>
			{#each dc.failures as f (f.href)}
				<p class="error-text xsmall"><a href={f.href}>{f.title}</a>: {f.error}</p>
			{/each}
			{#if dc.login}
				<p class="xsmall muted hint">{t('admin.social.redirectHint')} <code>{data.discordCallbackUrl}</code></p>
			{/if}
		{/if}
	</section>
</div>

<section class="section tight" aria-labelledby="posts-h">
	<div class="row between wrap">
		<div>
			<h2 class="h4" id="posts-h">{t('admin.social.posts')}</h2>
			<p class="small muted">{t('admin.social.counts', counts)}</p>
		</div>
		<div class="row actions">
			<form method="POST" action="?/send" {@attach enhanced(submit)}>
				<button class="btn sm" disabled={busy || !data.status.enabled}>{t('admin.social.sendNow')}</button>
			</form>
			{#if counts.failed}
				<form method="POST" action="?/retry" {@attach enhanced(submit)}>
					<button class="btn sm" disabled={busy}>{t('admin.social.retry')}</button>
				</form>
			{/if}
		</div>
	</div>

	<div class="table-wrap card flat">
		<table>
			<thead>
				<tr>
					<th>{t('admin.when')}</th>
					<th>{t('admin.initiatives')}</th>
					<th>{t('admin.social.network')}</th>
					<th>{t('admin.social.status')}</th>
				</tr>
			</thead>
			<tbody>
				{#each data.status.recent as p (p.id)}
					<tr>
						<td class="small nowrap" title={i18n().dateTime(p.sentAt ?? p.createdAt)}>
							{i18n().relative(p.sentAt ?? p.createdAt)}
						</td>
						<td class="small">
							{#if p.slug}<a href="/initiatives/{p.slug}">{p.title}</a>{:else}{p.title}{/if}
							<span class="xsmall muted sub">{t(`admin.social.event.${p.event}` as MessageKey)}</span>
						</td>
						<td class="small">{p.network === 'linkedin' ? 'LinkedIn' : 'Facebook'}</td>
						<td class="small">
							<span class={['badge', p.status === 'failed' && 'rejected', p.status === 'sent' && 'adopted']}>
								{t(`admin.social.state.${p.status}` as MessageKey)}
							</span>
							{#if p.error}<span class="xsmall muted sub" title={p.error}>{p.error}</span>{/if}
						</td>
					</tr>
				{:else}
					<tr><td colspan="4" class="muted">{t('admin.nothing')}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style>
	.gap {
		margin-block-end: 1rem;
	}
	.facts {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.35rem 1rem;
		margin-block: 0.75rem;
	}
	.facts dt {
		color: var(--ink-3);
	}
	.facts dd {
		margin: 0;
	}
	.warn {
		color: var(--no);
		font-weight: 600;
	}
	.actions {
		gap: 0.5rem;
		flex-wrap: wrap;
		margin-block-start: 0.75rem;
	}
	.hint {
		margin-block-start: 0.75rem;
		overflow-wrap: anywhere;
	}
	.sub {
		display: block;
		overflow-wrap: anywhere;
	}
	.nowrap {
		white-space: nowrap;
	}
	.wrap {
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-block-end: 0.75rem;
	}
</style>
