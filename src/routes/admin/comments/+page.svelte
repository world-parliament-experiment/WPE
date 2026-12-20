<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { enhanced } from '#lib/forms.js';
	import { useI18n } from '#lib/i18n/index.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
</script>

<svelte:head><title>{t('admin.comments')} · {t('admin.title')}</title></svelte:head>

<h1>{t('admin.comments')}</h1>

{#if data.queue.length}
	<ul class="queue">
		{#each data.queue as c (c.id)}
			<li class="card">
				<header class="row between">
					<span class="row who">
						<Avatar name={c.author?.displayName ?? '?'} seed={c.author?.username ?? '?'} size={28} />
						<strong>{c.author?.displayName ?? '–'}</strong>
						<span class="xsmall muted">
							{t('admin.on', { title: '' })}<a href="/initiatives/{c.initiative.slug}#comment-{c.id}">
								{c.initiative.title}
							</a>
							· {i18n().relative(c.createdAt)}
						</span>
					</span>
					<span class="row">
						{#if c.state === 'hidden'}<span class="badge hidden">{t('badge.hidden')}</span>{/if}
						{#if c.reports > 0}<span class="badge rejected">
								<Icon name="flag" size={12} />
								{t('admin.reports', { count: c.reports })}
							</span>{/if}
					</span>
				</header>
				<blockquote>{c.body}</blockquote>
				<div class="row actions">
					{#each [{ d: 'approve', cls: 'primary', label: t('admin.approve') }, { d: 'hide', cls: '', label: t('admin.hide') }, { d: 'delete', cls: 'danger', label: t('admin.delete') }] as a (a.d)}
						{#if !(a.d === 'hide' && c.state === 'hidden')}
							<form method="POST" action="?/moderate" {@attach enhanced()}>
								<input type="hidden" name="id" value={c.id} />
								<input type="hidden" name="decision" value={a.d} />
								<button class={['btn sm', a.cls]}>{a.label}</button>
							</form>
						{/if}
					{/each}
				</div>
			</li>
		{/each}
	</ul>
{:else}
	<div class="empty">
		<Icon name="checkCircle" size={32} />
		<p>{t('admin.nothing')}</p>
	</div>
{/if}

<style>
	.queue {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 1rem;
	}
	.who {
		gap: 0.5rem;
	}
	blockquote {
		margin: 0.8rem 0;
		padding: 0.6rem 0.9rem;
		border-inline-start: 3px solid var(--line-2);
		background: var(--surface-2);
		border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.actions {
		gap: 0.5rem;
	}
</style>
