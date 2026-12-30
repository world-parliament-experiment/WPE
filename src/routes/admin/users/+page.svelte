<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import Callout from '#lib/components/Callout.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Pagination from '#lib/components/Pagination.svelte';
	import { enhanced } from '#lib/forms.js';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
</script>

<svelte:head><title>{t('admin.users')} · {t('admin.title')}</title></svelte:head>

<div class="row between head">
	<h1>{t('admin.users')}</h1>
	<form method="GET" role="search" class="search">
		<label class="sr-only" for="q">{t('admin.search')}</label>
		<input id="q" name="q" type="search" value={data.q} placeholder={t('admin.search')} />
		<button class="btn"><Icon name="search" size={16} /></button>
	</form>
</div>

{#if form?.error}<div class="gap"><Callout type="error">{t(form.error as MessageKey)}</Callout></div>{/if}

<div class="table-wrap card flat">
	<table>
		<thead>
			<tr>
				<th>{t('admin.name')}</th>
				<th>{t('admin.role')}</th>
				<th>{t('admin.verified')}</th>
				<th>{t('admin.phone')}</th>
				<th>{t('admin.joined')}</th>
				<th>{t('admin.actions')}</th>
			</tr>
		</thead>
		<tbody>
			{#each data.rows as u (u.id)}
				<tr class={{ disabled: u.disabled }}>
					<td>
						<a class="who" href="/u/{u.username}">
							<Avatar name={u.displayName} seed={u.username} size={30} />
							<span>
								<strong>{u.displayName}</strong>
								{#if u.isAi}<span class="badge role">AI</span>{/if}
								{#if u.disabled}<span class="badge rejected">{t('admin.disabled')}</span>{/if}
								<span class="xsmall muted sub">@{u.username} · {u.email}</span>
							</span>
						</a>
					</td>
					<td>
						{#if u.manageable}
							<form method="POST" action="?/role" class="inline" {@attach enhanced()}>
								<input type="hidden" name="userId" value={u.id} />
								<label class="sr-only" for="role-{u.id}">{t('admin.role')}</label>
								<select id="role-{u.id}" name="role" onchange={(e) => e.currentTarget.form?.requestSubmit()}>
									{#each data.assignableRoles as r (r)}
										<option value={r} selected={r === u.role}>{r}</option>
									{/each}
								</select>
								<noscript><button class="btn sm">{t('admin.save')}</button></noscript>
							</form>
						{:else}
							<span class="badge role">{u.role}</span>
							{#if u.id === data.user?.id}<span class="xsmall muted">{t('admin.self')}</span>{/if}
						{/if}
					</td>
					<td>
						{#if u.verified}
							<Icon name="checkCircle" size={18} />
						{:else if u.manageable}
							<form method="POST" action="?/verify" {@attach enhanced()}>
								<input type="hidden" name="userId" value={u.id} />
								<button class="btn sm ghost">{t('admin.verify')}</button>
							</form>
						{:else}
							<span class="muted">–</span>
						{/if}
					</td>
					<td>
						{#if u.phoneVerified}
							<Icon name="checkCircle" size={18} />
						{:else if u.manageable && !u.isAi}
							<form method="POST" action="?/verifyPhone" {@attach enhanced()}>
								<input type="hidden" name="userId" value={u.id} />
								<button class="btn sm ghost">{t('admin.verifyPhone')}</button>
							</form>
						{:else}
							<span class="muted">–</span>
						{/if}
					</td>
					<td class="small muted">{i18n().date(u.createdAt)}</td>
					<td>
						{#if u.manageable && !u.deleted}
							<form method="POST" action="?/disable" {@attach enhanced()}>
								<input type="hidden" name="userId" value={u.id} />
								<input type="hidden" name="disabled" value={u.disabled ? '0' : '1'} />
								<button class={['btn sm', u.disabled ? 'ghost' : 'danger']}>
									{u.disabled ? t('admin.enable') : t('admin.disable')}
								</button>
							</form>
							<!-- Erasure requests by e-mail: same anonymisation as "Delete account" in the settings. -->
							<details class="anonymize">
								<summary class="btn sm ghost">{t('admin.anonymize')}</summary>
								<form method="POST" action="?/anonymize" class="stack" {@attach enhanced()}>
									<input type="hidden" name="userId" value={u.id} />
									<p class="xsmall">{t('admin.anonymizeText', { name: u.username })}</p>
									<label class="check xsmall">
										<input type="checkbox" name="removeComments" />
										<span>{t('admin.anonymizeComments')}</span>
									</label>
									<label class="check xsmall">
										<input type="checkbox" name="confirm" required />
										<span>{t('admin.anonymizeConfirm')}</span>
									</label>
									<button class="btn sm danger">{t('admin.anonymize')}</button>
								</form>
							</details>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
<Pagination page={data.page} pages={data.pages} />

<style>
	.head {
		gap: 1rem;
		margin-bottom: 1rem;
	}
	.head h1 {
		margin: 0;
	}
	.search {
		display: flex;
		gap: 0.4rem;
		min-width: min(100%, 360px);
	}
	.search input {
		flex: 1;
	}
	.who {
		display: flex;
		gap: 0.6rem;
		align-items: center;
		color: var(--ink);
		text-decoration: none;
	}
	.sub {
		display: block;
	}
	.inline {
		display: inline;
	}
	.anonymize {
		margin-top: 0.4rem;
		max-width: 16rem;
	}
	.anonymize summary {
		list-style: none;
		cursor: pointer;
	}
	.anonymize form {
		margin-top: 0.5rem;
		gap: 0.5rem;
	}
	tr.disabled td {
		opacity: 0.6;
	}
	td :global(svg) {
		color: var(--yes);
	}
</style>
