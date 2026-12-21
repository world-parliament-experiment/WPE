<script lang="ts">
	import DelegationDiagram from '#lib/components/DelegationDiagram.svelte';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);
	const quorum = $derived(i18n().percent(data.rules.quorum));

	const toc = [
		{ id: 'mission', key: 'about.mission.title' },
		{ id: 'lifecycle', key: 'about.lifecycle.title' },
		{ id: 'liquid', key: 'about.liquid.title' },
		{ id: 'secrecy', key: 'about.secrecy.title' },
		{ id: 'eligibility', key: 'about.eligibility.title' },
		{ id: 'principles', key: 'about.principles.title' },
		{ id: 'rules', key: 'about.rules.title' },
		{ id: 'credits', key: 'about.credits.title' }
	] as const;

	const principles: { icon: IconName; key: string }[] = [
		{ icon: 'layers', key: 'subsidiarity' },
		{ icon: 'scale', key: 'equality' },
		{ icon: 'sun', key: 'secularity' },
		{ icon: 'megaphone', key: 'speech' },
		{ icon: 'heart', key: 'rights' },
		{ icon: 'vote', key: 'participation' }
	];
	const rules = ['about.rules.propose', 'about.rules.change', 'about.rules.limits'] as const;
	const pk = (key: string, part: 'title' | 'text') => `principle.${key}.${part}` as MessageKey;
</script>

<svelte:head>
	<title>{t('about.title')} · {t('meta.title')}</title>
	<meta name="description" content={t('about.lead')} />
</svelte:head>

<section class="hero">
	<img src="/images/earth-apollo17.webp" alt="" width="1200" height="1200" />
	<div class="container">
		<h1>{t('about.title')}</h1>
		<p class="lead">{t('about.lead')}</p>
	</div>
</section>

<div class="container layout">
	<nav class="toc sticky" aria-label={t('about.toc')}>
		<p class="eyebrow">{t('about.toc')}</p>
		<ol>
			{#each toc as item (item.id)}<li><a href="#{item.id}">{t(item.key)}</a></li>{/each}
		</ol>
	</nav>

	<article class="prose">
		<section id="mission">
			<h2>{t('about.mission.title')}</h2>
			<p>{t('about.mission.text')}</p>
		</section>

		<section id="lifecycle">
			<h2>{t('about.lifecycle.title')}</h2>
			<ol class="steps">
				<li>
					<span class="badge proposal">{t('stage.proposal')}</span>
					<p>{t('about.lifecycle.proposal', { days: data.rules.supportDays, quorum })}</p>
				</li>
				<li>
					<span class="badge ballot">{t('stage.ballot')}</span>
					<p>{t('about.lifecycle.ballot', { days: data.rules.ballotDays })}</p>
				</li>
				<li>
					<span class="badge adopted">{t('stage.adopted')}</span>
					<p>{t('about.lifecycle.decision', { quorum })}</p>
				</li>
			</ol>
		</section>

		<section id="liquid">
			<h2>{t('about.liquid.title')}</h2>
			<p>{t('about.liquid.text')}</p>
			<div class="card diagram"><DelegationDiagram /></div>
		</section>

		<section id="secrecy">
			<h2>{t('about.secrecy.title')}</h2>
			<p>{t('about.secrecy.lead')}</p>
			<div class="grid grid-2 promises">
				<div class="card secret">
					<h3><Icon name="lock" size={20} /> {t('about.secret.title')}</h3>
					<p>{t('about.secrecy.1')}</p>
					<p>{t('about.secrecy.2')}</p>
				</div>
				<div class="card public">
					<h3><Icon name="eye" size={20} /> {t('about.public.title')}</h3>
					<p>{t('about.secrecy.3')}</p>
					<p class="small">
						<a href="https://github.com/world-parliament-experiment/WPE" rel="noopener" target="_blank">
							{t('about.source')}
							<Icon name="external" size={13} />
						</a>
					</p>
				</div>
			</div>
		</section>

		<section id="eligibility">
			<h2>{t('about.eligibility.title')}</h2>
			<p>{t('about.eligibility.text')}</p>
		</section>

		<section id="principles">
			<h2>{t('about.principles.title')}</h2>
			<ul class="principles">
				{#each principles as p (p.key)}
					<li>
						<span class="p-icon"><Icon name={p.icon} size={20} /></span>
						<span><strong>{t(pk(p.key, 'title'))}</strong> – {t(pk(p.key, 'text'))}</span>
					</li>
				{/each}
			</ul>
		</section>

		<section id="rules">
			<h2>{t('about.rules.title')}</h2>
			<p>{t('about.rules.lead')}</p>
			<ol class="rules">
				{#each rules as key (key)}<li>{t(key)}</li>{/each}
			</ol>
			<p class="card small founding">{t('about.rules.founding')}</p>
		</section>

		<section id="credits">
			<h2>{t('about.credits.title')}</h2>
			<p class="small">{t('about.credits.text')}</p>
			<p class="small muted">{t('about.supported')}</p>
		</section>

		{#if !data.user}
			<p><a class="btn primary lg" href="/register">{t('about.join')}</a></p>
		{/if}
	</article>
</div>

<style>
	.hero {
		position: relative;
		background: var(--night);
		color: #fff;
		padding: 4.5rem 0 3.5rem;
		overflow: hidden;
		isolation: isolate;
	}
	.hero img {
		position: absolute;
		inset-inline-end: -10%;
		top: 50%;
		transform: translateY(-50%);
		height: 160%;
		width: auto;
		opacity: 0.45;
		z-index: -1;
	}
	.hero h1 {
		font-size: clamp(2rem, 4.5vw, 3rem);
		max-width: 18ch;
	}
	.hero .lead {
		color: rgb(255 255 255 / 85%);
		max-width: 55ch;
	}
	.layout {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		gap: 3rem;
		padding-block: 3rem;
	}
	.toc {
		align-self: start;
		font-size: 0.92rem;
	}
	.toc ol {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 0.15rem;
		border-inline-start: 2px solid var(--line);
	}
	.toc a {
		display: block;
		padding: 0.3rem 0.8rem;
		color: var(--ink-2);
		text-decoration: none;
		margin-inline-start: -2px;
		border-inline-start: 2px solid transparent;
	}
	.toc a:hover {
		color: var(--primary);
		border-color: var(--primary);
	}
	.prose {
		max-width: 72ch;
	}
	section {
		scroll-margin-top: 5rem;
		margin-bottom: 2.5rem;
	}
	.steps {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 1rem;
		counter-reset: step;
	}
	.steps li {
		position: relative;
		padding-inline-start: 3rem;
		counter-increment: step;
	}
	.steps li::before {
		content: counter(step);
		position: absolute;
		inset-inline-start: 0;
		top: 0;
		width: 2rem;
		height: 2rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--primary);
		color: #fff;
		font-weight: 700;
	}
	.steps p {
		margin: 0.4rem 0 0;
	}
	.diagram {
		display: grid;
		place-items: center;
		margin-top: 1rem;
	}
	.promises h3 {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0;
	}
	.secret {
		border-top: 4px solid var(--night);
	}
	.public {
		border-top: 4px solid var(--accent);
	}
	.promises p {
		font-size: 0.95rem;
	}
	.principles {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 0.9rem;
	}
	.principles li {
		display: flex;
		gap: 0.8rem;
		align-items: flex-start;
	}
	.rules {
		display: grid;
		gap: 0.6rem;
	}
	.founding {
		border-inline-start: 3px solid var(--primary);
		color: var(--ink-2);
	}
	.p-icon {
		display: grid;
		place-items: center;
		flex: none;
		width: 2.2rem;
		height: 2.2rem;
		border-radius: 0.7rem;
		background: var(--primary-50);
		color: var(--primary);
	}
	@media (max-width: 860px) {
		.layout {
			grid-template-columns: 1fr;
			gap: 1rem;
		}
		.toc {
			position: static;
		}
	}
</style>
