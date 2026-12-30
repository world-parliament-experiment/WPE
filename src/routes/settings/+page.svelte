<script lang="ts">
	import Callout from '#lib/components/Callout.svelte';
	import DiscordButton from '#lib/components/DiscordButton.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { busySubmit, enhanced } from '#lib/forms.js';
	import { COUNTRY_CODES } from '#lib/countries.js';
	import { flag, LOCALES, useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data, form } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	let busy = $state(false);

	const s = $derived(form?.profile && 'values' in form.profile ? form.profile.values : data.settings);
	const countries = $derived(
		COUNTRY_CODES.map((code) => ({ code, name: i18n().country(code) })).sort((a, b) =>
			a.name.localeCompare(b.name, i18n().locale)
		)
	);
	const formError = (section: 'profile' | 'password' | 'discord' | 'delete') => {
		const value = form?.[section] as { error?: string } | undefined;
		return value?.error ? t(value.error as MessageKey) : '';
	};
	const submit = busySubmit((b) => (busy = b));
</script>

<svelte:head><title>{t('settings.title')} · {t('meta.title')}</title></svelte:head>

<div class="container narrow">
	<header class="page-head">
		<h1>{t('settings.title')}</h1>
		<p class="lead">{t('settings.lead')}</p>
	</header>

	<div class="stack">
		<section class="card" aria-labelledby="profile-h">
			<h2 class="h4" id="profile-h"><Icon name="user" size={18} /> {t('settings.profile')}</h2>
			<form method="POST" action="?/profile" {@attach enhanced(submit)}>
				{#if formError('profile')}<div class="gap"><Callout type="error">{formError('profile')}</Callout></div>{/if}
				<div class="grid grid-2">
					<div class="field">
						<label for="displayName">{t('settings.displayName')}</label>
						<input id="displayName" name="displayName" required minlength="2" maxlength="60" value={s.displayName} />
					</div>
					<div class="field">
						<label for="email">{t('settings.email')}</label>
						<input id="email" type="email" value={data.settings.email} readonly aria-describedby="email-hint" />
						<span class="hint" id="email-hint"><Icon name="lock" size={12} /> {t('settings.emailHint')}</span>
					</div>
				</div>
				<p class="field small row phone">
					<Icon name="lock" size={14} />
					{data.phone.verified ? t('phone.verified', { number: data.phone.verified }) : t('phone.none')}
					<a href="/verify/phone?next=/settings">{data.phone.verified ? t('phone.change') : t('phone.title')}</a>
				</p>
				<div class="field">
					<label for="bio">{t('settings.bio')}</label>
					<textarea id="bio" name="bio" rows="4" maxlength="1000" aria-describedby="bio-hint">{s.bio}</textarea>
					<span class="hint" id="bio-hint">{t('settings.bioHint')}</span>
				</div>
				<div class="grid grid-3">
					<div class="field">
						<label for="country">{t('settings.country')}</label>
						<select id="country" name="country">
							<option value="" selected={!s.country}>{t('settings.noCountry')}</option>
							{#each countries as c (c.code)}
								<option value={c.code} selected={c.code === s.country}>{flag(c.code)} {c.name}</option>
							{/each}
						</select>
					</div>
					<div class="field">
						<label for="city">{t('settings.city')} <span class="muted small">({t('common.optional')})</span></label>
						<input id="city" name="city" maxlength="80" value={s.city ?? ''} autocomplete="address-level2" />
					</div>
					<div class="field">
						<label for="locale">{t('settings.locale')}</label>
						<select id="locale" name="locale">
							{#each Object.entries(LOCALES) as [code, name] (code)}
								<option value={code} selected={code === s.locale}>{name}</option>
							{/each}
						</select>
					</div>
				</div>
				<button class="btn primary" disabled={busy}>{t('settings.save')}</button>
			</form>
		</section>

		<section class="card" aria-labelledby="password-h">
			<h2 class="h4" id="password-h"><Icon name="lock" size={18} /> {t('settings.password')}</h2>
			<form method="POST" action="?/password" {@attach enhanced(submit)}>
				{#if formError('password')}<div class="gap"><Callout type="error">{formError('password')}</Callout></div>{/if}
				<input type="text" name="username" autocomplete="username" value={data.user?.username} hidden />
				{#if !data.hasPassword}<p class="small">{t('settings.noPassword')}</p>{/if}
				<div class="grid grid-2">
					{#if data.hasPassword}
						<div class="field">
							<label for="current">{t('settings.currentPassword')}</label>
							<input id="current" name="current" type="password" autocomplete="current-password" required />
						</div>
					{/if}
					<div class="field">
						<label for="next">{t('settings.newPassword')}</label>
						<input
							id="next"
							name="next"
							type="password"
							autocomplete="new-password"
							minlength="10"
							required
							aria-describedby="next-hint"
						/>
						<span class="hint" id="next-hint">{t('auth.passwordHint')}</span>
					</div>
				</div>
				<button class="btn" disabled={busy}>{t('settings.password')}</button>
			</form>
		</section>

		{#if data.discord.enabled || data.discord.username}
			<section class="card" aria-labelledby="discord-h">
				<h2 class="h4" id="discord-h"><Icon name="message" size={18} /> Discord</h2>
				{#if formError('discord')}<div class="gap"><Callout type="error">{formError('discord')}</Callout></div>{/if}
				<p class="small">{t('settings.discord.lead')}</p>
				{#if data.discord.username}
					<form method="POST" action="?/discordUnlink" class="row discord-row" {@attach enhanced(submit)}>
						<span>{t('settings.discord.connected', { name: data.discord.username })}</span>
						<button class="btn sm" disabled={busy}>{t('settings.discord.disconnect')}</button>
					</form>
					{#if data.discord.inviteUrl}
						<p class="small">
							<a href={data.discord.inviteUrl} target="_blank" rel="noopener">{t('settings.discord.open')}</a>
						</p>
					{/if}
				{:else}
					<div class="discord-connect">
						<DiscordButton href="/auth/discord?link=1" label={t('settings.discord.connect')} />
					</div>
				{/if}
				<p class="xsmall muted">{t('auth.discord.phoneNote')}</p>
			</section>
		{/if}

		<section class="card" aria-labelledby="data-h">
			<h2 class="h4" id="data-h"><Icon name="shield" size={18} /> {t('settings.data')}</h2>
			<p class="small">{t('settings.dataText')} <a href="/privacy">{t('privacy.title')}</a></p>
			<a class="btn" href="/settings/export" download>{t('settings.export')}</a>
		</section>

		<section class="card danger-zone" aria-labelledby="delete-h">
			<h2 class="h4" id="delete-h"><Icon name="trash" size={18} /> {t('settings.danger')}</h2>
			<p class="small">{t('settings.dangerText')}</p>
			{#if formError('delete')}<div class="gap"><Callout type="error">{formError('delete')}</Callout></div>{/if}
			{#if data.hasPassword}
				<!-- No enhancement: the deletion signs the person out and redirects to the home page. -->
				<form method="POST" action="?/delete">
					<input type="text" name="username" autocomplete="username" value={data.user?.username} hidden />
					<div class="field">
						<label for="delete-password">{t('settings.deletePassword')}</label>
						<input id="delete-password" name="password" type="password" autocomplete="current-password" required />
					</div>
					<label class="check field">
						<input type="checkbox" name="removeComments" />
						<span>{t('settings.removeComments')}</span>
					</label>
					<button class="btn danger">{t('settings.delete')}</button>
				</form>
			{:else if form?.delete && 'mailSent' in form.delete}
				<Callout type="success">{t('settings.deleteMailSent', { email: data.settings.email })}</Callout>
			{:else}
				<form method="POST" action="?/deleteRequest" {@attach enhanced(submit)}>
					<p class="small">{t('settings.deleteByMail')}</p>
					<button class="btn danger" disabled={busy}>{t('settings.deleteSendMail')}</button>
				</form>
			{/if}
		</section>
	</div>
</div>

<style>
	.phone {
		gap: 0.4rem;
		flex-wrap: wrap;
	}
	h2 {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.discord-row {
		gap: 0.75rem;
		flex-wrap: wrap;
		align-items: center;
		margin-bottom: 0.75rem;
	}
	.discord-connect {
		max-width: 22rem;
		margin-bottom: 0.75rem;
	}
	.danger-zone {
		border-color: color-mix(in srgb, var(--no) 35%, var(--line));
	}
	.danger-zone h2 {
		color: var(--no);
	}
</style>
