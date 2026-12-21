<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';
	import { OPERATOR } from '#lib/legal.js';

	const i18n = useI18n();
	const t = $derived(i18n().t);
	const clauses = ['terms.1', 'terms.2', 'terms.3'] as const;
</script>

<svelte:head><title>{t('terms.title')} · {t('meta.title')}</title></svelte:head>

<div class="container narrow section prose">
	<h1>{t('terms.title')}</h1>
	<p class="lead">{t('terms.lead')}</p>
	<ol>
		{#each clauses as key (key)}<li>{t(key)}</li>{/each}
		<li>{t('terms.4')} <a href="mailto:{OPERATOR.email}">{OPERATOR.email}</a></li>
	</ol>
	<p class="small muted">{t('terms.binding')}</p>
	<p class="small"><a href="/legal">{t('legal.title')}</a> · <a href="/about#rules">{t('about.rules.title')}</a></p>
</div>
