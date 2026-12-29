import { config } from '../config.js';

/**
 * Facebook page posts, as in the legacy SocialmediaPoster (Graph API `/{page}/feed`).
 * The version is pinned (FB_GRAPH_VERSION): unversioned calls follow the app's default version,
 * which Meta retires about two years after its release.
 */

export class FacebookError extends Error {}

const graph = (path: string) => {
	const { graphVersion } = config.social.facebook;
	return `https://graph.facebook.com/${graphVersion ? `${graphVersion}/` : ''}${path}`;
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
	const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number } };
	if (!res.ok || data.error) {
		throw new FacebookError(
			`Facebook ${res.status}${data.error?.code ? ` (${data.error.code})` : ''}: ${data.error?.message ?? res.statusText}`
		);
	}
	return data;
}

/** Publish a link post on the page. Returns the post id. */
export async function postToFacebook(post: { message: string; link: string }): Promise<string> {
	const { pageId, pageToken } = config.social.facebook;
	if (!pageId || !pageToken) throw new FacebookError('FB_PAGE_ID and FB_PAGE_TOKEN are needed.');
	const data = await call<{ id?: string }>(graph(`${encodeURIComponent(pageId)}/feed`), {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ message: post.message, link: post.link, access_token: pageToken })
	});
	return data.id ?? '';
}

export type FacebookTokenCheck = { ok: true; page: string; expiresAt: Date | null } | { ok: false; message: string };

/**
 * Check the page token. Page tokens made from a long-lived user token never expire; they stop
 * working when the password changes or the app loses access, so this is a health check, not a refresh.
 */
export async function checkFacebookToken(): Promise<FacebookTokenCheck> {
	const { pageId, pageToken, appId, appSecret } = config.social.facebook;
	if (!pageId || !pageToken) return { ok: false, message: 'FB_PAGE_ID and FB_PAGE_TOKEN are not set.' };
	try {
		const page = await call<{ name?: string }>(
			graph(`${encodeURIComponent(pageId)}?${new URLSearchParams({ fields: 'name', access_token: pageToken })}`)
		);
		let expiresAt: Date | null = null;
		if (appId && appSecret) {
			const params = new URLSearchParams({ input_token: pageToken, access_token: `${appId}|${appSecret}` });
			const debug = await call<{ data?: { expires_at?: number } }>(graph(`debug_token?${params}`));
			const at = debug.data?.expires_at;
			expiresAt = at ? new Date(at * 1000) : null;
		}
		return { ok: true, page: page.name ?? pageId, expiresAt };
	} catch (err) {
		return { ok: false, message: err instanceof Error ? err.message : String(err) };
	}
}
