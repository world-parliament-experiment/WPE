<script lang="ts">
	import Callout from '#lib/components/Callout.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { COUNTRY_CODES } from '#lib/countries.js';
	import { enhanced } from '#lib/forms.js';
	import { flag, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let editing: number | null = $state(null);

	const countries = $derived(
		COUNTRY_CODES.map((code) => ({ code, name: i18n().country(code) })).sort((a, b) =>
			a.name.localeCompare(b.name, i18n().locale)
		)
	);
	type Cat = (typeof data.categories)[number];
	const done = () => {
		editing = null;
	};
</script>

<svelte:head><title>{t('admin.categories')} · {t('admin.title')}</title></svelte:head>

{#snippet fields(c: Partial<Cat>, prefix: string)}
	<div class="fields">
		<div class="field">
			<label for="{prefix}-name">{t('admin.name')}</label>
			<input id="{prefix}-name" name="name" required minlength="2" maxlength="80" value={c.name ?? ''} />
		</div>
		<div class="field">
			<label for="{prefix}-scope">{t('admin.scope')}</label>
			<select id="{prefix}-scope" name="scope">
				{#each data.scopes as s (s)}
					<option value={s} selected={s === (c.scope ?? 'global')}>{t(`scope.${s}` as MessageKey)}</option>
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="{prefix}-cc">{t('admin.countryCode')}</label>
			<select id="{prefix}-cc" name="countryCode">
				<option value="">{t('admin.noCountry')}</option>
				{#each countries as country (country.code)}
					<option value={country.code} selected={country.code === c.countryCode}>
						{flag(country.code)}
						{country.name}
					</option>
				{/each}
			</select>
		</div>
		<div class="field wide">
			<label for="{prefix}-desc">{t('admin.description')}</label>
			<textarea id="{prefix}-desc" name="description" rows="2" maxlength="500">{c.description ?? ''}</textarea>
		</div>
	</div>
{/snippet}

<h1>{t('admin.categories')}</h1>

{#if form?.error}<div class="gap"><Callout type="error">{t(form.error as MessageKey)}</Callout></div>{/if}

<details class="card gap">
	<summary class="h4"><Icon name="plus" size={16} /> {t('admin.newCategory')}</summary>
	<form method="POST" action="?/create" {@attach enhanced()}>
		{@render fields({}, 'new')}
		<button class="btn primary">{t('admin.create')}</button>
	</form>
</details>

<div class="table-wrap card flat">
	<table>
		<thead>
			<tr>
				<th>{t('admin.name')}</th>
				<th>{t('admin.scope')}</th>
				<th class="num">{t('admin.initiatives')}</th>
				<th>{t('admin.actions')}</th>
			</tr>
		</thead>
		<tbody>
			{#each data.categories as c (c.id)}
				{#if editing === c.id}
					<tr>
						<td colspan="4">
							<form
								method="POST"
								action="?/update"
								{@attach enhanced(
									() =>
										async ({ update }) => (await update(), done())
								)}
							>
								<input type="hidden" name="id" value={c.id} />
								{@render fields(c, `c${c.id}`)}
								<div class="row">
									<button class="btn primary sm">{t('admin.save')}</button>
									<button type="button" class="btn ghost sm" onclick={done}>{t('common.cancel')}</button>
								</div>
							</form>
						</td>
					</tr>
				{:else}
					<tr>
						<td>
							<a href="/topics/{c.slug}">{c.countryCode ? `${flag(c.countryCode)} ` : ''}{c.name}</a>
							{#if c.description}<span class="xsmall muted sub">{c.description}</span>{/if}
						</td>
						<td class="small">{t(`scope.${c.scope}` as MessageKey)}</td>
						<td class="num tabular">{c.total}</td>
						<td>
							<div class="row">
								<button class="btn sm ghost" onclick={() => (editing = c.id)}>{t('admin.edit')}</button>
								{#if c.total === 0}
									<form
										method="POST"
										action="?/delete"
										{@attach enhanced(({ cancel }) => {
											if (!confirm(t('admin.deleteConfirm'))) cancel();
										})}
									>
										<input type="hidden" name="id" value={c.id} />
										<button class="btn sm danger">{t('admin.delete')}</button>
									</form>
								{/if}
							</div>
						</td>
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
</div>

<style>
	.fields {
		display: grid;
		grid-template-columns: 2fr 1fr 1.5fr;
		gap: 0 1rem;
	}
	.wide {
		grid-column: 1 / -1;
	}
	summary {
		cursor: pointer;
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
	}
	details[open] summary {
		margin-bottom: 1rem;
	}
	.sub {
		display: block;
		max-width: 60ch;
	}
	.row {
		gap: 0.4rem;
	}
	@media (max-width: 720px) {
		.fields {
			grid-template-columns: 1fr;
		}
	}
</style>
