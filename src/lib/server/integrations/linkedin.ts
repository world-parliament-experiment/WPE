import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { config } from '../config.js';
import { blindIndex, decrypt, encrypt } from '../crypto.js';
import { db } from '../db/index.js';
import { integrationTokens } from '../db/schema.js';

/**
 * LinkedIn organisation posts (Community Management API), replacing the legacy SocialmediaPoster
 * and `wpe:tokenrefresh --linkedin`. Tokens start from LKIN_* in .env and are then kept, rotated
 * and encrypted in the database. Replacing them in .env makes the app adopt the new values.
 */

const PROVIDER = 'linkedin';
const DAY = 86_400_000;
/** Refresh the 60-day access token this long before it expires. */
const REFRESH_MARGIN = 7 * DAY;
const OAUTH = 'https://www.linkedin.com/oauth/v2';
const API = 'https://api.linkedin.com/rest';

export class LinkedInError extends Error {}

export interface LinkedInTokens {
	accessToken: string | null;
	refreshToken: string | null;
	accessExpiresAt: Date | null;
	refreshExpiresAt: Date | null;
	lastRefreshAt: Date | null;
	lastError: string | null;
}

const envHash = () => {
	const { accessToken, refreshToken } = config.social.linkedin;
	return accessToken || refreshToken ? blindIndex('linkedin-env', `${accessToken}\n${refreshToken}`) : null;
};

/** Current tokens; adopts the values from .env when they are new or were changed by an operator. */
export async function linkedInTokens(): Promise<LinkedInTokens | null> {
	const hash = envHash();
	let [row] = await db.select().from(integrationTokens).where(eq(integrationTokens.provider, PROVIDER));
	if (hash && row?.envHash !== hash) {
		const { accessToken, refreshToken } = config.social.linkedin;
		const values = {
			accessTokenEnc: accessToken ? encrypt(accessToken) : null,
			refreshTokenEnc: refreshToken ? encrypt(refreshToken) : null,
			accessExpiresAt: null,
			refreshExpiresAt: null,
			envHash: hash,
			lastError: null,
			updatedAt: new Date()
		};
		[row] = await db
			.insert(integrationTokens)
			.values({ provider: PROVIDER, ...values })
			.onConflictDoUpdate({ target: integrationTokens.provider, set: values })
			.returning();
	}
	if (!row) return null;
	return {
		accessToken: row.accessTokenEnc ? decrypt(row.accessTokenEnc) : null,
		refreshToken: row.refreshTokenEnc ? decrypt(row.refreshTokenEnc) : null,
		accessExpiresAt: row.accessExpiresAt,
		refreshExpiresAt: row.refreshExpiresAt,
		lastRefreshAt: row.lastRefreshAt,
		lastError: row.lastError
	};
}

type TokenResponse = {
	access_token?: string;
	expires_in?: number;
	refresh_token?: string;
	refresh_token_expires_in?: number;
	error?: string;
	error_description?: string;
};

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse & { access_token: string }> {
	const { clientId, clientSecret } = config.social.linkedin;
	const res = await fetch(`${OAUTH}/accessToken`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ ...params, client_id: clientId, client_secret: clientSecret }),
		signal: AbortSignal.timeout(20_000)
	});
	const data = (await res.json().catch(() => ({}))) as TokenResponse;
	if (!res.ok || !data.access_token) {
		throw new LinkedInError(
			`LinkedIn token request failed (${res.status}): ${data.error_description ?? data.error ?? res.statusText}`
		);
	}
	return data as TokenResponse & { access_token: string };
}

async function saveTokens(data: TokenResponse & { access_token: string }, previous: LinkedInTokens | null, now: Date) {
	const refreshToken = data.refresh_token || previous?.refreshToken || null;
	const values = {
		accessTokenEnc: encrypt(data.access_token),
		refreshTokenEnc: refreshToken ? encrypt(refreshToken) : null,
		accessExpiresAt: data.expires_in ? new Date(now.getTime() + data.expires_in * 1000) : null,
		refreshExpiresAt: data.refresh_token_expires_in
			? new Date(now.getTime() + data.refresh_token_expires_in * 1000)
			: (previous?.refreshExpiresAt ?? null),
		// Keep the .env fingerprint, so the old .env values do not overwrite the new tokens.
		envHash: envHash(),
		lastRefreshAt: now,
		lastError: null,
		updatedAt: now
	};
	await db
		.insert(integrationTokens)
		.values({ provider: PROVIDER, ...values })
		.onConflictDoUpdate({ target: integrationTokens.provider, set: values });
}

async function saveError(message: string) {
	await db
		.update(integrationTokens)
		.set({ lastError: message.slice(0, 500), updatedAt: new Date() })
		.where(eq(integrationTokens.provider, PROVIDER));
}

export type RefreshResult =
	{ status: 'refreshed' | 'fresh'; expiresAt: Date | null } | { status: 'unconfigured' | 'failed'; message: string };

/** Rotate the access token with the refresh token when it is due (or always, with `force`). */
export async function refreshLinkedIn({ force = false, now = new Date() } = {}): Promise<RefreshResult> {
	const { clientId, clientSecret } = config.social.linkedin;
	const tokens = await linkedInTokens();
	if (!tokens?.refreshToken || !clientId || !clientSecret) {
		return { status: 'unconfigured', message: 'LKIN_REFRESH_TOKEN, LKIN_CLIENT_ID and LKIN_CLIENT_SECRET are needed.' };
	}
	if (
		!force &&
		tokens.accessToken &&
		tokens.accessExpiresAt &&
		tokens.accessExpiresAt.getTime() - now.getTime() > REFRESH_MARGIN
	) {
		return { status: 'fresh', expiresAt: tokens.accessExpiresAt };
	}
	try {
		const data = await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken });
		await saveTokens(data, tokens, now);
		return {
			status: 'refreshed',
			expiresAt: data.expires_in ? new Date(now.getTime() + data.expires_in * 1000) : null
		};
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		await saveError(`${message} – if the refresh token has expired, use "Reconnect LinkedIn" in the admin area.`);
		return { status: 'failed', message };
	}
}

export const LINKEDIN_STATE_COOKIE = 'wpe_linkedin_state';
/** Must be listed under Auth › Authorized redirect URLs of the LinkedIn app. */
export const linkedInCallbackUrl = () => `${config.publicUrl}/admin/social/linkedin`;

/** Step 1 of "Reconnect LinkedIn": the authorisation URL for the page admin. */
export function linkedInAuthorizeUrl(state: string, redirectUri: string) {
	const { clientId, scopes } = config.social.linkedin;
	const params = new URLSearchParams({
		response_type: 'code',
		client_id: clientId,
		redirect_uri: redirectUri,
		state,
		scope: scopes
	});
	return `${OAUTH}/authorization?${params}`;
}

/** Step 2 of "Reconnect LinkedIn": exchange the code for fresh tokens. */
export async function connectLinkedIn(code: string, redirectUri: string, now = new Date()) {
	const previous = await linkedInTokens();
	const data = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
	await saveTokens(data, previous, now);
}

/** Sunset of the configured API version: versions are supported for one year after release. */
export function linkedInVersionSunset(version = config.social.linkedin.apiVersion): Date | null {
	const match = /^(\d{4})(\d{2})$/.exec(version);
	return match ? new Date(Date.UTC(Number(match[1]) + 1, Number(match[2]) - 1, 1)) : null;
}

async function api(path: string, token: string, init: RequestInit & { json?: unknown } = {}) {
	const { json, ...rest } = init;
	const res = await fetch(`${API}${path}`, {
		...rest,
		headers: {
			Authorization: `Bearer ${token}`,
			'LinkedIn-Version': config.social.linkedin.apiVersion,
			'X-Restli-Protocol-Version': '2.0.0',
			...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
			...(rest.headers as Record<string, string> | undefined)
		},
		body: json === undefined ? rest.body : JSON.stringify(json),
		signal: AbortSignal.timeout(30_000)
	});
	if (!res.ok) {
		const data = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
		throw new LinkedInError(
			`LinkedIn ${res.status}${data.code ? ` ${data.code}` : ''}: ${data.message ?? res.statusText}`
		);
	}
	return res;
}

/** Upload a JPEG as post thumbnail; returns the image URN, or null if that fails (the post still goes out). */
async function uploadImage(token: string, owner: string, imagePath: string): Promise<string | null> {
	try {
		const bytes = await readFile(imagePath);
		const init = await api('/images?action=initializeUpload', token, {
			method: 'POST',
			json: { initializeUploadRequest: { owner } }
		});
		const { value } = (await init.json()) as { value?: { uploadUrl?: string; image?: string } };
		if (!value?.uploadUrl || !value.image) return null;
		// Same headers as the legacy app: the upload URL is not a versioned REST endpoint.
		const upload = await fetch(value.uploadUrl, {
			method: 'PUT',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
			body: bytes,
			signal: AbortSignal.timeout(30_000)
		});
		if (!upload.ok) throw new LinkedInError(`image upload ${upload.status}`);
		return value.image;
	} catch (err) {
		console.warn('[social] LinkedIn image upload failed:', err instanceof Error ? err.message : err);
		return null;
	}
}

/** Publish an article post on the organisation page. Returns the post URN. */
export async function postToLinkedIn(post: {
	text: string;
	url: string;
	title: string;
	description?: string;
	imagePath?: string | null;
}): Promise<string> {
	const { organization } = config.social.linkedin;
	if (!organization) throw new LinkedInError('LKIN_ORGANIZATION is not set.');
	await refreshLinkedIn();
	const tokens = await linkedInTokens();
	if (!tokens?.accessToken) throw new LinkedInError('LinkedIn is not connected (no access token).');

	const author = `urn:li:organization:${organization}`;
	const thumbnail = post.imagePath ? await uploadImage(tokens.accessToken, author, post.imagePath) : null;
	const res = await api('/posts', tokens.accessToken, {
		method: 'POST',
		json: {
			author,
			commentary: post.text,
			visibility: 'PUBLIC',
			distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
			content: {
				article: {
					source: post.url,
					title: post.title,
					...(post.description ? { description: post.description } : {}),
					...(thumbnail ? { thumbnail } : {})
				}
			},
			lifecycleState: 'PUBLISHED',
			isReshareDisabledByAuthor: false
		}
	});
	return res.headers.get('x-restli-id') ?? '';
}
