<script lang="ts">
	import DelegateCard from '#lib/components/DelegateCard.svelte';
	import DelegationDiagram from '#lib/components/DelegationDiagram.svelte';
	import Icon, { type IconName } from '#lib/components/Icon.svelte';
	import InitiativeCard from '#lib/components/InitiativeCard.svelte';
	import { useI18n, type MessageKey } from '#lib/i18n/index.js';

	let { data } = $props();
	const i18n = useI18n();
	const t = $derived(i18n().t);

	const steps: { icon: IconName; key: 'direct' | 'delegate' | 'revoke' }[] = [
		{ icon: 'vote', key: 'direct' },
		{ icon: 'delegate', key: 'delegate' },
		{ icon: 'undo', key: 'revoke' }
	];

	const principles: { icon: IconName; key: string; color: string }[] = [
		{ icon: 'layers', key: 'subsidiarity', color: '#009fe3' },
		{ icon: 'scale', key: 'equality', color: '#2c2a87' },
		{ icon: 'sun', key: 'secularity', color: '#f39200' },
		{ icon: 'megaphone', key: 'speech', color: '#e6007e' },
		{ icon: 'heart', key: 'rights', color: '#0f8a5f' },
		{ icon: 'vote', key: 'participation', color: '#951b81' }
	];
	const pk = (key: string, part: 'title' | 'text') => `principle.${key}.${part}` as MessageKey;
</script>

<svelte:head>
	<title>{t('meta.title')} – {t('meta.tagline')}</title>
	<meta property="og:title" content="{t('meta.title')} – {t('meta.tagline')}" />
</svelte:head>

<section class="hero">
	<picture>
		<source
			srcset="/images/earth-at-night-1200.webp 1200w, /images/earth-at-night.webp 2400w"
			sizes="100vw"
			type="image/webp"
		/>
		<img src="/images/earth-at-night.webp" alt="" fetchpriority="high" />
	</picture>
	<div class="container hero-inner">
		<span class="eyebrow">{t('home.hero.kicker')}</span>
		<h1>
			{#each t('home.hero.title').split('\n') as line, i (i)}
				<span class={{ accent: i > 0 }}>{line}</span>
			{/each}
		</h1>
		<p class="lead">{t('home.hero.lead')}</p>
		<div class="row cta">
			<a class="btn light lg" href="/initiatives?stage=ballot">
				{t('home.hero.cta')}
				<Icon name="arrowRight" size={18} />
			</a>
			{#if !data.user}
				<a class="btn outline-light lg" href="/register">{t('home.hero.join')}</a>
			{/if}
		</div>

		<dl class="stats">
			<div>
				<dt>{t('home.stats.citizens')}</dt>
				<dd class="stat-num">{i18n().number(data.stats.citizens)}</dd>
			</div>
			<div>
				<dt>{t('home.stats.countries')}</dt>
				<dd class="stat-num">{i18n().number(data.stats.countries)}</dd>
			</div>
			<div>
				<dt>{t('home.stats.ballots')}</dt>
				<dd class="stat-num">{i18n().number(data.stats.open_ballots)}</dd>
			</div>
			<div>
				<dt>{t('home.stats.adopted')}</dt>
				<dd class="stat-num">{i18n().number(data.stats.adopted)}</dd>
			</div>
		</dl>
	</div>
	<p class="credit">Earth at Night · NASA (public domain)</p>
</section>

<section class="section">
	<div class="container how">
		<div>
			<span class="eyebrow">{t('nav.about')}</span>
			<h2>{t('home.how.title')}</h2>
			<p class="lead">{t('home.how.lead')}</p>
			<ol class="steps">
				{#each steps as step, i (step.key)}
					<li>
						<span class="step-icon"><Icon name={step.icon} size={22} /></span>
						<div>
							<h3><span class="muted">{i + 1}.</span> {t(`home.how.${step.key}.title`)}</h3>
							<p>{t(`home.how.${step.key}.text`)}</p>
						</div>
					</li>
				{/each}
			</ol>
		</div>
		<div class="diagram card raised">
			<DelegationDiagram title={t('home.how.title')} />
		</div>
	</div>
</section>

<section class="privacy-band">
	<div class="container privacy">
		<div class="lock"><Icon name="shield" size={40} strokeWidth={1.5} /></div>
		<div>
			<h2>{t('home.privacy.title')}</h2>
			<p>{t('home.privacy.text')}</p>
			<a class="btn outline-light" href="/about#secrecy">
				{t('home.privacy.more')}
				<Icon name="arrowRight" size={16} />
			</a>
		</div>
	</div>
</section>

{#if data.ballots.length}
	<section class="section">
		<div class="container">
			<div class="section-head">
				<div>
					<h2>{t('home.ballots.title')}</h2>
					<p>{t('home.ballots.lead')}</p>
					{#if data.user}
						<p class="xsmall muted row" style="gap:.3rem">
							<Icon name="bell" size={13} />
							{t('feed.subscribedOnly')}
							<a href="/topics">{t('feed.manage')}</a>
						</p>
					{/if}
				</div>
				<a class="btn sm" href="/initiatives?stage=ballot">{t('home.viewAll')} <Icon name="arrowRight" size={16} /></a>
			</div>
			<div class="grid grid-3">
				{#each data.ballots as item (item.id)}<InitiativeCard {item} />{/each}
			</div>
		</div>
	</section>
{/if}

{#if data.proposals.length}
	<section class="section alt">
		<div class="container">
			<div class="section-head">
				<div>
					<h2>{t('home.proposals.title')}</h2>
					<p>{t('home.proposals.lead')}</p>
				</div>
				<a class="btn sm" href="/initiatives?stage=proposal&sort=popular">
					{t('home.viewAll')}
					<Icon name="arrowRight" size={16} />
				</a>
			</div>
			<div class="grid grid-3">
				{#each data.proposals as item (item.id)}<InitiativeCard {item} />{/each}
			</div>
		</div>
	</section>
{/if}

{#if data.decided.length}
	<section class="section">
		<div class="container">
			<div class="section-head">
				<h2>{t('home.decided.title')}</h2>
				<a class="btn sm" href="/programme">{t('nav.programme')} <Icon name="arrowRight" size={16} /></a>
			</div>
			<div class="grid grid-3">
				{#each data.decided as item (item.id)}<InitiativeCard {item} />{/each}
			</div>
		</div>
	</section>
{/if}

<section class="section alt">
	<div class="container">
		<div class="section-head"><h2>{t('home.principles.title')}</h2></div>
		<div class="principles">
			{#each principles as p (p.key)}
				<div class="card principle" style:--c={p.color}>
					<span class="p-icon"><Icon name={p.icon} size={22} /></span>
					<h3>{t(pk(p.key, 'title'))}</h3>
					<p class="small">{t(pk(p.key, 'text'))}</p>
				</div>
			{/each}
		</div>
	</div>
</section>

{#if data.delegates.length}
	<section class="section">
		<div class="container">
			<div class="section-head">
				<div>
					<h2>{t('home.delegates.title')}</h2>
					<p>{t('home.delegates.lead')}</p>
				</div>
				<a class="btn sm" href="/delegations">{t('nav.delegations')} <Icon name="arrowRight" size={16} /></a>
			</div>
			<div class="grid grid-3">
				{#each data.delegates as d (d.username)}<DelegateCard delegate={d} />{/each}
			</div>
		</div>
	</section>
{/if}

<section class="container">
	<div class="final-cta">
		<img src="/images/earthrise.webp" alt="" loading="lazy" />
		<div class="final-inner">
			<h2>{t('home.cta.title')}</h2>
			<p>{t('home.cta.text')}</p>
			{#if data.user}
				<a class="btn light lg" href="/initiatives/new"><Icon name="plus" size={18} /> {t('nav.propose')}</a>
			{:else}
				<a class="btn light lg" href="/register">{t('home.hero.join')} <Icon name="arrowRight" size={18} /></a>
			{/if}
		</div>
		<p class="credit">Earthrise · Apollo 8, NASA (public domain)</p>
	</div>
</section>

<style>
	.hero {
		position: relative;
		color: #fff;
		background: var(--night);
		overflow: hidden;
		isolation: isolate;
	}
	.hero picture img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 50% 40%;
		z-index: -2;
		opacity: 0.9;
	}
	.hero::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background:
			linear-gradient(90deg, rgb(8 11 40 / 92%) 0%, rgb(8 11 40 / 70%) 45%, rgb(8 11 40 / 15%) 100%),
			linear-gradient(0deg, rgb(8 11 40 / 85%), transparent 45%);
	}
	.hero-inner {
		padding-block: clamp(4rem, 10vw, 8rem) 2.5rem;
	}
	.hero .eyebrow {
		color: #7fd3f7;
	}
	.hero h1 {
		font-size: clamp(2.3rem, 1.4rem + 4vw, 4.4rem);
		max-width: 16ch;
		margin-bottom: 1.25rem;
		line-height: 1.05;
	}
	.hero h1 span {
		display: block;
	}
	.hero h1 .accent {
		background: linear-gradient(90deg, #ffcc00, #95c11f 30%, #00a19a 55%, #009fe3 80%);
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
	}
	.hero .lead {
		color: rgb(255 255 255 / 85%);
		max-width: 52ch;
		font-size: clamp(1.05rem, 1rem + 0.3vw, 1.25rem);
	}
	.cta {
		margin-top: 2rem;
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 1rem;
		margin: clamp(3rem, 7vw, 5rem) 0 0;
		padding-top: 1.5rem;
		border-top: 1px solid rgb(255 255 255 / 18%);
		max-width: 760px;
	}
	.stats div {
		display: flex;
		flex-direction: column-reverse;
	}
	.stats dt {
		color: rgb(255 255 255 / 70%);
		font-size: 0.88rem;
	}
	.stats dd {
		margin: 0;
	}
	.credit {
		position: absolute;
		inset-inline-end: 1rem;
		bottom: 0.5rem;
		margin: 0;
		font-size: 0.7rem;
		color: rgb(255 255 255 / 55%);
	}
	@media (max-width: 640px) {
		.stats {
			grid-template-columns: repeat(2, 1fr);
		}
	}

	.how {
		display: grid;
		gap: clamp(2rem, 5vw, 4rem);
		grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
		align-items: center;
	}
	@media (max-width: 900px) {
		.how {
			grid-template-columns: 1fr;
		}
	}
	.steps {
		list-style: none;
		padding: 0;
		margin: 2rem 0 0;
		display: grid;
		gap: 1.4rem;
	}
	.steps li {
		display: flex;
		gap: 1rem;
	}
	.steps h3 {
		margin: 0.15rem 0 0.25rem;
	}
	.steps p {
		margin: 0;
		color: var(--ink-2);
	}
	.step-icon {
		flex: none;
		display: grid;
		place-items: center;
		width: 2.9rem;
		height: 2.9rem;
		border-radius: 14px;
		background: var(--primary-50);
		color: var(--primary);
	}
	.diagram {
		padding: clamp(1.5rem, 4vw, 2.5rem);
		background:
			radial-gradient(circle at 80% 20%, #e3f3fc, transparent 55%),
			radial-gradient(circle at 10% 90%, #fde7f0, transparent 50%), var(--surface);
	}

	.privacy-band {
		background:
			radial-gradient(circle at 15% 50%, rgb(0 159 227 / 25%), transparent 45%),
			linear-gradient(120deg, #1b1a5e, var(--night));
		color: #fff;
		padding-block: clamp(2.5rem, 6vw, 4rem);
	}
	.privacy {
		display: flex;
		gap: 2rem;
		align-items: flex-start;
	}
	.privacy h2 {
		color: #fff;
	}
	.privacy p {
		color: rgb(255 255 255 / 82%);
		max-width: 70ch;
		font-size: 1.05rem;
	}
	.lock {
		flex: none;
		display: grid;
		place-items: center;
		width: 5rem;
		height: 5rem;
		border-radius: 24px;
		background: rgb(255 255 255 / 10%);
		color: #7fd3f7;
	}
	@media (max-width: 640px) {
		.privacy {
			flex-direction: column;
		}
	}

	.alt {
		background: linear-gradient(180deg, var(--surface-2), var(--bg));
	}

	.principles {
		display: grid;
		gap: 1rem;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
	}
	.principle {
		border-top: 3px solid var(--c);
	}
	.principle h3 {
		margin: 0.8rem 0 0.3rem;
	}
	.principle p {
		color: var(--ink-2);
		margin: 0;
	}
	.p-icon {
		display: inline-grid;
		place-items: center;
		width: 2.6rem;
		height: 2.6rem;
		border-radius: 12px;
		color: var(--c);
		background: color-mix(in srgb, var(--c) 12%, white);
	}

	.final-cta {
		position: relative;
		margin-top: clamp(2.5rem, 5vw, 4rem);
		border-radius: calc(var(--radius) * 1.6);
		overflow: hidden;
		background: #000;
		color: #fff;
		isolation: isolate;
	}
	.final-cta img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 50% 30%;
		z-index: -2;
	}
	.final-cta::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		background: linear-gradient(90deg, rgb(0 0 0 / 85%), rgb(0 0 0 / 35%));
	}
	.final-inner {
		padding: clamp(2.5rem, 7vw, 5rem) clamp(1.5rem, 5vw, 4rem);
		max-width: 620px;
	}
	.final-inner h2 {
		font-size: clamp(1.7rem, 1.2rem + 2vw, 2.6rem);
	}
	.final-inner p {
		color: rgb(255 255 255 / 85%);
		font-size: 1.1rem;
		margin-bottom: 1.75rem;
	}
</style>
