import { redirect } from '@sveltejs/kit';
import { audit } from '#lib/server/admin.js';
import { setFlash } from '#lib/server/flash.js';
import { requireRole } from '#lib/server/forms.js';
import { connectLinkedIn, LINKEDIN_STATE_COOKIE, linkedInCallbackUrl } from '#lib/server/integrations/linkedin.js';
import type { RequestHandler } from './$types';

/** OAuth callback of "Reconnect LinkedIn" (Admin › Social media). */
export const GET: RequestHandler = async (event) => {
	const user = requireRole(event, 'superadmin');
	const { searchParams } = event.url;
	const expected = event.cookies.get(LINKEDIN_STATE_COOKIE);
	event.cookies.delete(LINKEDIN_STATE_COOKIE, { path: '/admin/social' });

	const fail = (message: string) => {
		setFlash(event.cookies, { type: 'error', key: 'admin.social.error', params: { message } });
		redirect(303, '/admin/social');
	};
	const code = searchParams.get('code');
	if (searchParams.get('error')) fail(searchParams.get('error_description') ?? searchParams.get('error')!);
	if (!expected || searchParams.get('state') !== expected || !code)
		fail('invalid or expired request – please try again');

	try {
		await connectLinkedIn(code!, linkedInCallbackUrl());
	} catch (err) {
		fail(err instanceof Error ? err.message : String(err));
	}
	await audit(user.id, 'social.linkedin_connected', 'integration', null);
	setFlash(event.cookies, { type: 'success', key: 'admin.social.connected' });
	redirect(303, '/admin/social');
};
