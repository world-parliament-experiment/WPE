<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { useI18n } from '#lib/i18n/index.js';
	import { OPERATOR } from '#lib/legal.js';

	const i18n = useI18n();
	const t = $derived(i18n().t);
</script>

<svelte:head><title>{t('legal.title')} · {t('meta.title')}</title></svelte:head>

<div class="container narrow section">
	<h1>{t('legal.title')}</h1>
	<p class="muted">{t('legal.tmg')}<br />{t('legal.rstv')}</p>

	<div class="card stack">
		<section>
			<h2 class="h4 row"><Icon name="pin" size={18} /> {t('legal.address')}</h2>
			<address>
				<strong>{OPERATOR.name}</strong><br />
				{#each OPERATOR.address as line (line)}{line}<br />{/each}
			</address>
		</section>
		<section>
			<h2 class="h4 row"><Icon name="mail" size={18} /> {t('legal.contact')}</h2>
			<dl>
				<dt>{t('legal.email')}</dt>
				<dd><a href="mailto:{OPERATOR.email}">{OPERATOR.email}</a></dd>
				<dt>{t('legal.phone')}</dt>
				<dd><a href="tel:{OPERATOR.phone.replaceAll(' ', '')}">{OPERATOR.phone}</a></dd>
				<dt>{t('legal.web')}</dt>
				<dd><a href={OPERATOR.web}>{OPERATOR.web.replace('https://', '')}</a></dd>
			</dl>
		</section>
	</div>

	<p class="small muted">{t('about.supported')}</p>
	<p class="small">
		<a href="/disclaimer">{t('terms.title')}</a> · <a href="/about#rules">{t('about.rules.title')}</a>
	</p>
</div>

<style>
	h2 {
		gap: 0.5rem;
		margin: 0 0 0.5rem;
	}
	address {
		font-style: normal;
		line-height: 1.6;
	}
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.35rem 1rem;
		margin: 0;
	}
	dt {
		color: var(--ink-3);
	}
	dd {
		margin: 0;
	}
</style>
