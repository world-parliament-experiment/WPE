<script lang="ts">
	import Callout from '#lib/components/Callout.svelte';
	import { useI18n } from '#lib/i18n/index.js';
	import { OPERATOR } from '#lib/legal.js';

	const i18n = useI18n();
	const t = $derived(i18n().t);

	// DRAFT – placeholders in [brackets] must be filled in and the text reviewed before publication.
	// Once final: remove the draft notice and the noindex tag, and add /privacy to the sitemap.
	const LAST_UPDATED = '[date]';
</script>

<svelte:head>
	<title>{t('privacy.title')} · {t('meta.title')}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="container narrow section prose">
	<h1>{t('privacy.title')}</h1>
	<div class="gap"><Callout type="warn">{t('privacy.draft')}</Callout></div>
	{#if i18n().locale !== 'en'}<p class="muted small">{t('privacy.englishOnly')}</p>{/if}

	<h2>1. Who is responsible</h2>
	<p>
		<strong>{OPERATOR.name}</strong>, {OPERATOR.address.join(', ')}<br />
		E-mail: <a href="mailto:{OPERATOR.email}">{OPERATOR.email}</a> · Phone: {OPERATOR.phone}
	</p>
	<p>For all questions about your data and to exercise your rights, write to {OPERATOR.email}.</p>

	<h2>2. What we store and why</h2>
	<ul>
		<li>
			<strong>Account:</strong> username, display name, e-mail address and a hashed password (or none, if you signed up with
			Discord), plus the language you chose. Optional: short bio, country and city. Purpose: running your membership (Art.
			6(1)(b) GDPR).
		</li>
		<li>
			<strong>Mobile number:</strong> to make sure every person has only one vote, voting requires a mobile number verified
			by SMS. It is stored encrypted, and uniqueness is checked with a keyed hash, so the database never contains numbers
			in clear text. It is never shown to anyone (Art. 6(1)(b) GDPR).
		</li>
		<li>
			<strong>Real name (members of the previous platform only):</strong> if you registered on the earlier version of the
			World Parliament Experiment, the first and last name you entered there were taken over encrypted. They are never shown
			publicly.
		</li>
		<li>
			<strong>Contributions:</strong> proposals and comments you write are public, with your display name.
		</li>
		<li>
			<strong>Topics and follows:</strong> the topics you subscribe to and the proposals you follow, to show you the right
			feed.
		</li>
		<li>
			<strong>Sign-in and security:</strong> session cookies, the time of your last sign-in, and short-lived tokens for confirming
			your e-mail address or resetting your password (Art. 6(1)(b) and (f) GDPR).
		</li>
	</ul>

	<h2>3. Voting and delegations</h2>
	<ul>
		<li>
			<strong>Secret ballots:</strong> while a vote is open, your ballot is linked to you only through a key that lets you
			change it. When the vote closes, this key is deleted, so nobody – including us – can tell afterwards how you voted.
			Ballots carry no timestamps.
		</li>
		<li>
			<strong>Delegations:</strong> who delegated to whom is not published. If you vote with votes delegated to you, your
			name, your choice and the number of votes you carried are published with the result, as part of the public record of
			that vote.
		</li>
	</ul>

	<h2>4. Discord (optional)</h2>
	<p>
		If you sign in with Discord or connect it in your settings, we store your Discord user ID and username, add you to
		the World Parliament Experiment Discord server and give you roles there (Member, and Voter once your phone is
		verified). The access token Discord gives us is used once for this and not kept. Messages you write on Discord are
		stored by Discord Inc. under
		<a href="https://discord.com/privacy" rel="noopener" target="_blank">Discord's privacy policy</a>
		and are not controlled by us.
	</p>

	<h2>5. Cookies</h2>
	<p>
		We only use cookies that are necessary for the site to work: your sign-in session (<code>wpe_session</code>), your
		language (<code>wpe_locale</code>), one-time messages after an action (<code>wpe_flash</code>) and, while signing in
		with Discord, two short-lived cookies (<code>wpe_discord_state</code>,
		<code>wpe_discord_signup</code>). There is no tracking, no advertising and no third-party analytics, and no scripts
		are loaded from other websites.
	</p>

	<h2>6. Service providers</h2>
	<p>We use the following processors, bound by data processing agreements:</p>
	<ul>
		<li><strong>Hosting:</strong> [hosting provider, location].</li>
		<li><strong>E-mail delivery:</strong> [e-mail provider] – sends confirmation and notification e-mails.</li>
		<li>
			<strong>SMS:</strong> Twilio Inc., USA – sends the verification code to your mobile number. [Transfer basis, e.g. EU–US
			Data Privacy Framework / standard contractual clauses; Twilio's retention of message logs.]
		</li>
		<li>
			<strong>AI drafting assistant:</strong> Google (Gemini API), USA – only if you use “Generate draft” when writing a proposal:
			the title and text you entered are sent to Google to create the draft. [Transfer basis; Google's retention of API requests.]
		</li>
		<li>
			<strong>Discord:</strong> Discord Inc., USA – only if you use the Discord features (section 4).
		</li>
	</ul>
	<p>
		New proposals in global topics are announced on our LinkedIn and Facebook pages. These posts contain the title and a
		link, but no personal data about you.
	</p>

	<h2>7. How long we keep data</h2>
	<ul>
		<li>Account data: until you delete your account (section 9).</li>
		<li>The link between you and your ballot: until the vote closes.</li>
		<li>Sign-in sessions: 30 days after your last visit. Confirmation links: 2–72 hours.</li>
		<li>Server logs (IP addresses): [X] days.</li>
		<li>Backups: [X] days; deleted accounts disappear from backups when these expire.</li>
	</ul>

	<h2>8. Your rights</h2>
	<p>You have the right to:</p>
	<ul>
		<li>
			<strong>access and take your data with you</strong> (Art. 15 and 20 GDPR):
			<em>Settings › Your data › Download my data</em> gives you everything stored about you as a file;
		</li>
		<li><strong>correct it</strong> (Art. 16): most of it directly under <em>Settings</em>;</li>
		<li><strong>have it erased</strong> (Art. 17): see section 9;</li>
		<li><strong>restrict processing and object to it</strong> (Art. 18 and 21);</li>
		<li>
			<strong>complain to a supervisory authority</strong> (Art. 77), for us: Berliner Beauftragte für Datenschutz und Informationsfreiheit,
			[address / website].
		</li>
	</ul>

	<h2>9. Deleting your account</h2>
	<p>
		You can delete your account at any time under <em>Settings › Delete account</em>, or ask us at
		{OPERATOR.email}. Deleting it:
	</p>
	<ul>
		<li>
			erases your name, username, e-mail address, mobile number, bio, country, city and password, and signs you out
			everywhere;
		</li>
		<li>removes all delegations to and from you, so the people who delegated to you get their vote back;</li>
		<li>removes your topic subscriptions, follows and Discord connection (and your roles on our Discord server);</li>
		<li>
			on request, also erases the text of all your comments. Otherwise your comments remain, shown as written by
			"Deleted user";
		</li>
		<li>
			keeps your proposals, shown as written by "Deleted user", because other members have discussed and voted on them
			(Art. 17(3) GDPR);
		</li>
		<li>
			leaves results unchanged: secret ballots were never linked to you, and public records of votes you carried for
			others then show "Deleted user".
		</li>
	</ul>
	<p>We send a short confirmation to your old e-mail address. [Data of the previous platform: retention / deletion.]</p>

	<p class="muted small">Last updated: {LAST_UPDATED}</p>
</div>

<style>
	.gap {
		margin-block: 1rem;
	}
	.prose h2 {
		font-size: 1.15rem;
		margin-top: 2rem;
	}
	.prose li {
		margin-bottom: 0.5rem;
	}
</style>
