import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import type { SessionUser } from './auth.js';
import { hasRole } from './auth.js';

export const str = (form: FormData, name: string, max = 10_000) => {
	const value = form.get(name);
	return typeof value === 'string' ? value.trim().slice(0, max) : '';
};

export const int = (form: FormData | URLSearchParams, name: string) => {
	const value = Number(form.get(name));
	return Number.isInteger(value) && value > 0 ? value : null;
};

/** Only allow same-site relative redirect targets. */
export const safeNext = (value: string | null | undefined, fallback = '/dashboard') =>
	value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\') ? value : fallback;

export function requireUser(event: Pick<RequestEvent, 'locals' | 'url'>): SessionUser {
	const user = event.locals.user;
	if (!user) redirect(303, `/login?next=${encodeURIComponent(event.url.pathname + event.url.search)}`);
	return user;
}

export function requireRole(event: Pick<RequestEvent, 'locals' | 'url'>, role: SessionUser['role']): SessionUser {
	const user = requireUser(event);
	if (!hasRole(user, role)) error(403, 'Forbidden');
	return user;
}
