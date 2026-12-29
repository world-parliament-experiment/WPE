import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { rateLimit } from './ratelimit.js';

/**
 * Shared-password gate for test copies (STAGING_PASSWORD), e.g. `npm run share`.
 * A small password page sets a cookie; HTTP Basic is accepted too (curl, scripts).
 * Browser Basic-auth prompts are not used: in-app and some mobile browsers never show them.
 */

export const STAGING_COOKIE = 'wpe_staging';
export const STAGING_PATH = '/__staging';
const MAX_AGE = 30 * 24 * 3600;

const digest = (value: string) => createHash('sha256').update(value).digest();
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
const accessToken = (password: string) =>
	createHmac('sha256', password).update('wpe-staging-access').digest('base64url');

/** HTTP Basic check: any user name, the shared password. */
export function hasStagingAccess(authorization: string | null, password: string): boolean {
	if (!password) return true;
	const match = /^Basic\s+(\S+)$/i.exec(authorization ?? '');
	if (!match) return false;
	const decoded = Buffer.from(match[1], 'base64').toString('utf8');
	return decoded.includes(':') && same(decoded.slice(decoded.indexOf(':') + 1), password);
}

const escapeHtml = (s: string) =>
	s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const safeNext = (next: string | null) =>
	next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith(STAGING_PATH) ? next : '/';

function passwordPage(next: string, error: boolean) {
	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>World Parliament Experiment – test version</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#0b1033;color:#141833}
main{background:#fff;border-radius:14px;padding:2rem;width:min(22rem,calc(100% - 2rem));box-sizing:border-box}
h1{font-size:1.25rem;margin:0 0 .25rem}
p{margin:0 0 1rem;color:#3e4463}
label{display:block;font-weight:600;margin-block-end:.35rem}
input{box-sizing:border-box;width:100%;padding:.65rem .75rem;border:1px solid #d0d3e2;border-radius:9px;font:inherit}
button{margin-block-start:1rem;width:100%;padding:.7rem;border:0;border-radius:9px;background:#2c2a87;color:#fff;font:inherit;font-weight:600;cursor:pointer}
.error{color:#c2334d;font-weight:600}
</style>
</head>
<body>
<main>
<h1>World Parliament Experiment</h1>
<p>This test version is password-protected. Please enter the password you received.</p>
${error ? '<p class="error" role="alert">Wrong password – please try again.</p>' : ''}
<form method="post" action="${STAGING_PATH}">
<input type="hidden" name="next" value="${escapeHtml(next)}">
<label for="pw">Password</label>
<input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
<button>Continue</button>
</form>
<p class="error" role="alert" id="err" hidden>Wrong password – please try again.</p>
</main>
<script>
// JSON instead of a form post: browsers that omit or blank the Origin header (privacy settings,
// local copies) would otherwise trip the framework's cross-site form check.
document.querySelector('form').addEventListener('submit', async (e) => {
e.preventDefault();
const f = e.target;
try {
const res = await fetch(f.action, {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ password: f.password.value, next: f.next.value })
});
if (res.ok) return location.assign((await res.json()).next);
} catch {}
document.getElementById('err').hidden = false;
f.password.select();
});
</script>
</body>
</html>`;
	return new Response(html, {
		status: 401,
		headers: {
			'Content-Type': 'text/html; charset=utf-8',
			'Cache-Control': 'no-store',
			'X-Robots-Tag': 'noindex, nofollow'
		}
	});
}

/** A response for visitors who still need the password, or null to let the request through. */
export async function stagingGate(event: RequestEvent, password: string): Promise<Response | null> {
	if (!password) return null;
	const { url, request, cookies } = event;

	if (url.pathname === STAGING_PATH && request.method === 'POST') {
		const json = request.headers.get('content-type')?.startsWith('application/json') ?? false;
		const body: Record<string, unknown> = json
			? await request.json().catch(() => ({}))
			: Object.fromEntries((await request.formData().catch(() => new FormData())).entries());
		const next = safeNext(typeof body.next === 'string' ? body.next : null);
		const given = typeof body.password === 'string' ? body.password : '';
		if (!rateLimit(`staging:${event.getClientAddress()}`, 20, 10 * 60_000) || !same(given, password)) {
			return json ? Response.json({ ok: false }, { status: 401 }) : passwordPage(next, true);
		}
		const cookie = cookies.serialize(STAGING_COOKIE, accessToken(password), {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: url.protocol === 'https:',
			maxAge: MAX_AGE
		});
		if (json) return Response.json({ ok: true, next }, { headers: { 'Set-Cookie': cookie } });
		return new Response(null, { status: 303, headers: { Location: next, 'Set-Cookie': cookie } });
	}

	const cookie = cookies.get(STAGING_COOKIE);
	if (cookie && same(cookie, accessToken(password))) return null;
	if (hasStagingAccess(request.headers.get('authorization'), password)) return null;
	return passwordPage(safeNext(url.pathname + url.search), false);
}
