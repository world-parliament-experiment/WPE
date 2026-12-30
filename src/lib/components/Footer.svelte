<script lang="ts">
	import { useI18n } from '#lib/i18n/index.js';

	const i18n = useI18n();
	const t = $derived(i18n().t);
	const original = $derived(t('footer.original', { link: '\u0000' }).split('\u0000'));
	const year = new Date().getFullYear();
</script>

<footer class="site-footer">
	<div class="spectrum-bar"></div>
	<div class="container grid-footer">
		<div class="about">
			<img src="/logo.png" alt={t('meta.title')} width="190" height="85" loading="lazy" />
			<p class="small muted">{t('footer.tagline')}</p>
			<p class="small external">
				<span>
					{original[0]}<a href="https://demo.tgde.org" rel="noopener" target="_blank">
						{t('footer.here')}
					</a>{original[1]}
				</span>
				<a href="https://www.democracywithoutborders.org/files/DWBDPRT2018.pdf" rel="noopener" target="_blank">
					{t('footer.paper')}
				</a>
			</p>
		</div>
		<nav aria-label={t('footer.platform')}>
			<h2>{t('footer.platform')}</h2>
			<a href="/initiatives">{t('nav.explore')}</a>
			<a href="/topics">{t('nav.topics')}</a>
			<a href="/programme">{t('nav.programme')}</a>
			<a href="/delegations">{t('nav.delegations')}</a>
		</nav>
		<nav aria-label={t('footer.about')}>
			<h2>{t('footer.about')}</h2>
			<a href="/about">{t('nav.about')}</a>
			<a href="/about#secrecy">{t('about.secrecy.title')}</a>
			<a href="https://www.democracywithoutborders.org/" rel="noopener" target="_blank">{t('footer.dwb')}</a>
			<a href="https://github.com/world-parliament-experiment/WPE" rel="noopener" target="_blank">
				{t('footer.source')}
			</a>
		</nav>
	</div>
	<div class="container legal xsmall muted">
		<span>© 1999–{year} World Parliament Experiment e. V. · {t('footer.license')}</span>
		<nav class="legal-links" aria-label={t('footer.legal')}>
			<a href="/legal">{t('legal.title')}</a>
			<a href="/privacy">{t('privacy.title')}</a>
			<a href="/disclaimer">{t('terms.short')}</a>
			<a href="/about#rules">{t('about.rules.title')}</a>
		</nav>
		<span>{t('footer.credits')}</span>
	</div>
</footer>

<style>
	.site-footer {
		margin-top: 4rem;
		background: var(--surface);
		border-top: 1px solid var(--line);
	}
	.grid-footer {
		display: grid;
		gap: 2rem;
		grid-template-columns: 2fr 1fr 1fr;
		padding-block: 2.5rem 1.5rem;
	}
	.about img {
		height: 3.4rem;
		width: auto;
		margin-bottom: 0.75rem;
	}
	.external {
		display: grid;
		gap: 0.3rem;
		justify-items: start;
	}
	nav {
		display: grid;
		gap: 0.45rem;
		align-content: start;
	}
	h2 {
		font-size: 0.78rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--ink-3);
		margin: 0 0 0.3rem;
	}
	nav a {
		color: var(--ink-2);
		text-decoration: none;
		font-size: 0.93rem;
	}
	nav a:hover {
		color: var(--primary);
		text-decoration: underline;
	}
	.legal {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.5rem 1.5rem;
		padding-block: 1.25rem 2rem;
		border-top: 1px solid var(--line);
	}
	.legal-links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 1rem;
	}
	.legal-links a {
		font-size: inherit;
		color: inherit;
	}
	@media (max-width: 720px) {
		.grid-footer {
			grid-template-columns: 1fr 1fr;
		}
		.about {
			grid-column: 1 / -1;
		}
	}
</style>
