import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** HTTP Basic check for STAGING_PASSWORD: any user name, the shared password. */
export function hasStagingAccess(authorization: string | null, password: string): boolean {
	if (!password) return true;
	const match = /^Basic\s+(\S+)$/i.exec(authorization ?? '');
	if (!match) return false;
	const decoded = Buffer.from(match[1], 'base64').toString('utf8');
	const given = decoded.slice(decoded.indexOf(':') + 1);
	return decoded.includes(':') && timingSafeEqual(digest(given), digest(password));
}

export const stagingChallenge = () =>
	new Response('This test version is password-protected.', {
		status: 401,
		headers: {
			'WWW-Authenticate': 'Basic realm="WPE test version", charset="UTF-8"',
			'X-Robots-Tag': 'noindex, nofollow',
			'Content-Type': 'text/plain; charset=utf-8'
		}
	});
