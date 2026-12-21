import { describe, expect, it } from 'vitest';
import {
	createI18n,
	dictionaries,
	LOCALES,
	negotiateLocale,
	textDirection,
	type Locale
} from '../src/lib/i18n/index.js';
import { en } from '../src/lib/i18n/en.js';

const placeholders = (s: string) => [...new Set([...s.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]))].sort();
const keys = Object.keys(en) as (keyof typeof en)[];
const locales = Object.keys(LOCALES) as Locale[];

describe('i18n', () => {
	it('interpolates and pluralises', () => {
		const { t } = createI18n('en');
		expect(t('card.comments', { count: 1 })).toBe('1 comment');
		expect(t('card.comments', { count: 0 })).toBe('0 comments');
		expect(t('card.comments', { count: 1234 })).toBe('1,234 comments');
		expect(t('dashboard.title', { name: 'Ada' })).toBe('Hello, Ada');
		expect(createI18n('de').t('card.comments', { count: 1 })).toBe('1 Kommentar');
	});

	it('uses the plural rules of each language', () => {
		const ru = createI18n('ru').t;
		expect(ru('card.comments', { count: 1 })).not.toBe(ru('card.comments', { count: 5 }));
		expect(ru('card.comments', { count: 2 })).not.toBe(ru('card.comments', { count: 5 }));
	});

	it.each(locales)('%s translates every key with the same placeholders', (locale) => {
		const dict = dictionaries[locale];
		expect(Object.keys(dict).sort()).toEqual([...keys].sort());
		for (const key of keys) {
			expect(dict[key], key).toBeTruthy();
			expect(placeholders(dict[key]), `${locale}:${key}`).toEqual(placeholders(en[key]));
		}
	});

	it.each(locales)('%s plural messages resolve for any count', (locale) => {
		const { t } = createI18n(locale);
		for (const key of keys) {
			if (!en[key].includes(', plural,')) continue;
			const names = placeholders(en[key]);
			for (const n of [0, 1, 2, 3, 5, 11, 21, 101, 1000]) {
				const out = t(key, Object.fromEntries(names.map((p) => [p, n])));
				expect(out, `${locale}:${key}:${n}`).not.toMatch(/plural,|\{|\}/);
			}
		}
	});

	it('negotiates the locale from Accept-Language', () => {
		expect(negotiateLocale('de-CH,de;q=0.9,en;q=0.8')).toBe('de');
		expect(negotiateLocale('nl-NL,fr;q=0.7,en;q=0.9')).toBe('en');
		expect(negotiateLocale('ar-EG')).toBe('ar');
		expect(negotiateLocale('zh-Hans-CN,zh;q=0.9')).toBe('zh');
		expect(negotiateLocale('pt-BR')).toBe('en');
		expect(negotiateLocale(null)).toBe('en');
	});

	it('marks Arabic as right-to-left', () => {
		expect(textDirection('ar')).toBe('rtl');
		expect(textDirection('fr')).toBe('ltr');
	});
});
