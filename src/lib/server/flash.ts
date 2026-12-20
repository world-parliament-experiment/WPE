import type { Cookies } from '@sveltejs/kit';
import type { MessageKey } from '../i18n/en.js';

export type Flash = { type: 'success' | 'info' | 'error'; key: MessageKey; params?: Record<string, string | number> };

const NAME = 'wpe_flash';

export function setFlash(cookies: Cookies, flash: Flash) {
	cookies.set(NAME, JSON.stringify(flash), { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 });
}

export function takeFlash(cookies: Cookies): Flash | null {
	const raw = cookies.get(NAME);
	if (!raw) return null;
	cookies.delete(NAME, { path: '/' });
	try {
		return JSON.parse(raw) as Flash;
	} catch {
		return null;
	}
}
