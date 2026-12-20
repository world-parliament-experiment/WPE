import { takeFlash } from '#lib/server/flash.js';
import { isVerified } from '#lib/server/auth.js';
import { config } from '#lib/server/config.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, cookies, url }) => {
	void url.pathname; // re-run on navigation so flash messages show up after redirects
	const user = locals.user;
	return {
		locale: locals.locale,
		staging: config.staging,
		flash: takeFlash(cookies),
		user: user && {
			id: user.id,
			username: user.username,
			displayName: user.displayName,
			role: user.role,
			isAi: user.isAi,
			verified: isVerified(user),
			emailVerified: !!user.emailVerifiedAt,
			needsPhone: !user.isAi && config.phone.required && !user.phoneVerifiedAt
		},
		rules: {
			quorum: config.voting.quorum,
			supportDays: config.voting.supportDays,
			ballotDays: config.voting.ballotDays
		}
	};
};
