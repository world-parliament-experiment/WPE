import { redirect } from '@sveltejs/kit';
import { cookieOptions, createSession, SESSION_COOKIE } from '#lib/server/auth.js';
import {
	afterDiscordSignIn,
	linkDiscord,
	savePendingSignup,
	takeDiscordAuth,
	userByDiscordId,
	userByEmail
} from '#lib/server/discordauth.js';
import { setFlash } from '#lib/server/flash.js';
import { fetchDiscordProfile, type DiscordProfile } from '#lib/server/integrations/discord.js';
import { rateLimit } from '#lib/server/ratelimit.js';
import type { RequestHandler } from './$types';

/** Discord sends the person back here after "Continue with Discord" / "Connect Discord". */
export const GET: RequestHandler = async (event) => {
	const { url, cookies, locals } = event;
	const auth = takeDiscordAuth(cookies, url.searchParams.get('state'));
	const back = auth?.link ? '/settings' : '/login';

	if (url.searchParams.get('error')) {
		setFlash(cookies, { type: 'info', key: 'auth.discord.cancelled' });
		redirect(303, back);
	}
	const code = url.searchParams.get('code');
	if (!auth || !code || !rateLimit(`discord:${event.getClientAddress()}`, 20, 10 * 60_000)) {
		setFlash(cookies, { type: 'error', key: 'auth.discord.failed' });
		redirect(303, back);
	}

	let profile: DiscordProfile;
	try {
		profile = await fetchDiscordProfile(code);
	} catch (err) {
		console.error('[discord] sign-in failed:', (err as Error).message);
		setFlash(cookies, { type: 'error', key: 'auth.discord.failed' });
		redirect(303, back);
	}

	const owner = await userByDiscordId(profile.id);

	// Connect Discord to the signed-in account (Settings), or sign in with an already connected one.
	if (auth.link || (locals.user && !owner)) {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		const problem = await linkDiscord(user.id, profile);
		if (problem) {
			setFlash(cookies, {
				type: 'error',
				key: problem === 'taken' ? 'settings.discord.taken' : 'settings.discord.otherLinked'
			});
			redirect(303, '/settings');
		}
		await afterDiscordSignIn(user.id, profile);
		setFlash(cookies, { type: 'success', key: 'settings.discord.linked' });
		redirect(303, '/settings');
	}

	if (owner) {
		if (owner.disabled) {
			setFlash(cookies, { type: 'error', key: 'auth.login.invalid' });
			redirect(303, '/login');
		}
		await afterDiscordSignIn(owner.id, profile);
		const session = await createSession(owner.id);
		cookies.set(SESSION_COOKIE, session.token, cookieOptions(session.expiresAt));
		redirect(303, auth.next);
	}

	// New here. Linking by e-mail could hand someone else's account to whoever controls that Discord login,
	// so an existing account must sign in with its password and connect Discord in the settings.
	if (profile.email && (await userByEmail(profile.email))) {
		setFlash(cookies, { type: 'error', key: 'auth.discord.emailExists' });
		redirect(303, '/login');
	}
	savePendingSignup(cookies, profile);
	redirect(303, '/register');
};
