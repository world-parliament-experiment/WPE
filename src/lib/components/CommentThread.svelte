<script lang="ts">
	import { enhanced } from '#lib/forms.js';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';
	import { renderText } from '#lib/text.js';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';

	interface CommentNode {
		id: number;
		body: string;
		state: 'visible' | 'hidden' | 'deleted';
		reports: number;
		createdAt: Date | string;
		author: { id: number; username: string; displayName: string; isAi: boolean } | null;
		replies?: CommentNode[];
	}

	let {
		comments,
		user,
		moderator,
		returnTo,
		error,
		draft = ''
	}: {
		comments: CommentNode[];
		user: { id: number; verified: boolean; isAi: boolean } | null;
		moderator: boolean;
		returnTo: string;
		error?: string;
		draft?: string;
	} = $props();

	const i18n = useI18n();
	const t = $derived(i18n().t);
	let replyTo = $state<number | null>(null);
	const canPost = $derived(!!user && (user.verified || user.isAi));
	const total = $derived(comments.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0));

	const resetting = () => {
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: (o?: { reset?: boolean }) => Promise<void>;
		}) => {
			await update({ reset: result.type === 'success' });
			if (result.type === 'success') replyTo = null;
		};
	};
</script>

{#snippet commentView(c: CommentNode, isReply: boolean)}
	<article
		class={['comment', { reply: isReply, flagged: moderator && c.reports > 0, muted: c.state !== 'visible' }]}
		id="comment-{c.id}"
	>
		{#if c.author && (c.state === 'visible' || moderator)}
			<Avatar name={c.author.displayName} seed={c.author.username} size={isReply ? 30 : 36} ai={c.author.isAi} />
			<div class="content">
				<header class="row">
					<a href="/u/{c.author.username}" class="name">{c.author.displayName}</a>
					{#if c.author.isAi}<span class="badge role"><Icon name="ai" size={12} /> {t('comments.ai')}</span>{/if}
					<time
						class="xsmall muted"
						datetime={new Date(c.createdAt).toISOString()}
						title={i18n().dateTime(c.createdAt)}
					>
						{i18n().relative(c.createdAt)}
					</time>
					{#if moderator && c.state !== 'visible'}<span class="badge hidden">{c.state}</span>{/if}
					{#if moderator && c.reports > 0}<span class="badge rejected">
							{t('admin.reports', { count: c.reports })}
						</span>{/if}
				</header>
				<div class="body prose">{@html renderText(c.body)}</div>
				{#if user}
					<div class="tools row xsmall">
						{#if !isReply && canPost}
							<button class="link-btn muted" onclick={() => (replyTo = replyTo === c.id ? null : c.id)}>
								<Icon name="reply" size={14} />
								{t('comments.reply')}
							</button>
						{/if}
						{#if c.author.id === user.id}
							<form method="POST" action="?/deleteComment" {@attach enhanced()}>
								<input type="hidden" name="commentId" value={c.id} />
								<button class="link-btn muted"><Icon name="trash" size={14} /> {t('comments.delete')}</button>
							</form>
						{:else if c.state === 'visible'}
							<form method="POST" action="?/report" {@attach enhanced()}>
								<input type="hidden" name="commentId" value={c.id} />
								<button class="link-btn muted"><Icon name="flag" size={14} /> {t('comments.report')}</button>
							</form>
						{/if}
						{#if moderator}
							<form method="POST" action="?/moderateComment" {@attach enhanced()}>
								<input type="hidden" name="commentId" value={c.id} />
								{#if c.state === 'visible'}
									<button class="link-btn muted" name="state" value="hidden">{t('admin.hide')}</button>
								{:else}
									<button class="link-btn muted" name="state" value="visible">{t('admin.approve')}</button>
								{/if}
							</form>
						{/if}
					</div>
				{/if}
			</div>
		{:else}
			<span class="removed-dot" aria-hidden="true"></span>
			<p class="small muted removed">{t('comments.removed')}</p>
		{/if}
	</article>
{/snippet}

<section class="comments" aria-labelledby="comments-title">
	<h2 id="comments-title">{t('comments.title')} <span class="muted count">{total}</span></h2>

	{#if canPost}
		<form method="POST" action="?/comment" class="composer" {@attach enhanced(resetting)}>
			<label class="sr-only" for="comment-body">{t('comments.placeholder')}</label>
			<textarea id="comment-body" name="body" rows="3" placeholder={t('comments.placeholder')} maxlength="4000" required
				>{replyTo === null ? draft : ''}</textarea
			>
			{#if error && replyTo === null}<span class="error-text">{t(error as MessageKey)}</span>{/if}
			<div class="row" style="justify-content:flex-end">
				<button class="btn primary sm">{t('comments.post')}</button>
			</div>
		</form>
	{:else if user}
		<p class="callout warn small">{t('vote.unverified')}</p>
	{:else}
		<p class="small">
			<a href="/login?next={encodeURIComponent(returnTo + '#comments-title')}">{t('comments.signin')}</a>
		</p>
	{/if}

	{#if comments.length === 0}
		<p class="empty small">{t('comments.empty')}</p>
	{:else}
		<div class="thread">
			{#each comments as c (c.id)}
				<div class="root">
					{@render commentView(c, false)}
					{#if c.replies?.length || replyTo === c.id}
						<div class="replies">
							{#each c.replies ?? [] as r (r.id)}
								{@render commentView(r, true)}
							{/each}
							{#if replyTo === c.id}
								<form method="POST" action="?/comment" class="composer" {@attach enhanced(resetting)}>
									<input type="hidden" name="parentId" value={c.id} />
									<label class="sr-only" for="reply-{c.id}">{t('comments.reply')}</label>
									<!-- svelte-ignore a11y_autofocus -->
									<textarea id="reply-{c.id}" name="body" rows="2" maxlength="4000" required autofocus></textarea>
									{#if error}<span class="error-text">{t(error as MessageKey)}</span>{/if}
									<div class="row" style="justify-content:flex-end">
										<button class="btn ghost sm" type="button" onclick={() => (replyTo = null)}>
											{t('common.cancel')}
										</button>
										<button class="btn primary sm">{t('comments.reply')}</button>
									</div>
								</form>
							{/if}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</section>

<style>
	.count {
		font-weight: 500;
		font-size: 0.9em;
	}
	.composer {
		display: grid;
		gap: 0.5rem;
		margin-bottom: 1.5rem;
	}
	.composer textarea {
		min-height: 5rem;
	}
	.thread {
		display: grid;
		gap: 0.5rem;
	}
	.root {
		padding-block: 0.75rem;
		border-bottom: 1px solid var(--line);
	}
	.root:last-child {
		border-bottom: 0;
	}
	.comment {
		display: flex;
		gap: 0.8rem;
		align-items: flex-start;
	}
	.comment.muted {
		opacity: 0.6;
	}
	.comment.flagged {
		background: var(--no-50);
		border-radius: var(--radius-sm);
		padding: 0.5rem;
	}
	.content {
		flex: 1;
		min-width: 0;
	}
	header {
		gap: 0.5rem;
	}
	.name {
		font-weight: 650;
		color: var(--ink);
		text-decoration: none;
	}
	.body {
		font-size: 0.97rem;
		margin-top: 0.15rem;
	}
	.body :global(p:last-child) {
		margin-bottom: 0;
	}
	.tools {
		gap: 1rem;
		margin-top: 0.35rem;
	}
	.tools :global(button) {
		display: inline-flex;
		gap: 0.3rem;
		align-items: center;
		text-decoration: none;
	}
	.tools :global(button:hover) {
		color: var(--ink);
	}
	.replies {
		margin: 0.75rem 0 0 2.9rem;
		padding-inline-start: 1rem;
		border-inline-start: 2px solid var(--line);
		display: grid;
		gap: 0.9rem;
	}
	.removed {
		margin: 0;
		font-style: italic;
	}
	.removed-dot {
		width: 0.6rem;
		height: 0.6rem;
		margin-top: 0.45rem;
		border-radius: 50%;
		background: var(--line-2);
	}
</style>
