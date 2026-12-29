import { ar } from './ar.js';
import { de } from './de.js';
import { en, type MessageKey } from './en.js';
import { es } from './es.js';
import { fr } from './fr.js';
import { ru } from './ru.js';
import { zh } from './zh.js';

/** The six official UN languages plus German, each named in its own language. */
export const LOCALES = {
	en: 'English',
	fr: 'Français',
	es: 'Español',
	ar: 'العربية',
	ru: 'Русский',
	zh: '中文',
	de: 'Deutsch'
} as const;
export type Locale = keyof typeof LOCALES;
export type { MessageKey };

export const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, fr, es, ar, ru, zh, de };

export const isLocale = (value: unknown): value is Locale => typeof value === 'string' && Object.hasOwn(LOCALES, value);

export const textDirection = (locale: Locale): 'rtl' | 'ltr' => (locale === 'ar' ? 'rtl' : 'ltr');

export function negotiateLocale(header: string | null): Locale {
	const ranked = (header ?? '')
		.split(',')
		.map((part) => {
			const [tag, ...params] = part.trim().split(';');
			const q = Number(
				params
					.find((p) => p.trim().startsWith('q='))
					?.trim()
					.slice(2) ?? 1
			);
			return { tag: tag.slice(0, 2).toLowerCase(), q: Number.isFinite(q) ? q : 0 };
		})
		.sort((a, b) => b.q - a.q);
	for (const { tag, q } of ranked) if (q > 0 && isLocale(tag)) return tag;
	return 'en';
}

const PLURAL = /\{(\w+), plural,((?:\s*(?:=\d+|zero|one|two|few|many|other)\s*\{[^{}]*\})+)\s*\}/g;
const PLURAL_FORM = /(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g;

const toNumber = (value: string | number) =>
	typeof value === 'number'
		? value
		: Number(
				String(value)
					.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
					.replace(/[^\d-]/g, '')
			);

export function createI18n(locale: Locale) {
	const dict = dictionaries[locale];
	const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
	const nf = new Intl.NumberFormat(locale);
	const pf = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
	const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
	const dtf = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
	const regions = new Intl.DisplayNames([locale], { type: 'region' });

	const plural = new Intl.PluralRules(locale);
	/**
	 * Supports `{name}` and ICU-style plurals:
	 * `{n, plural, =0 {none} zero {…} one {# item} two {…} few {…} many {…} other {# items}}`.
	 */
	const t = (key: MessageKey, params?: Record<string, string | number>) => {
		const template = dict[key] || en[key] || key;
		if (!params) return template;
		return template
			.replace(PLURAL, (m, p: string, body: string) => {
				if (!(p in params)) return m;
				const value = params[p];
				const n = toNumber(value);
				const forms = new Map([...body.matchAll(PLURAL_FORM)].map(([, k, v]) => [k, v]));
				const form = forms.get(`=${n}`) ?? forms.get(plural.select(n)) ?? forms.get('other') ?? '';
				return form.replaceAll('#', typeof value === 'number' ? nf.format(value) : String(value));
			})
			.replace(/\{(\w+)\}/g, (m, p) => (p in params ? String(params[p]) : m));
	};

	const relative = (date: Date | string, now = Date.now()) => {
		const diff = (new Date(date).getTime() - now) / 1000;
		const abs = Math.abs(diff);
		const units: [Intl.RelativeTimeFormatUnit, number][] = [
			['year', 31_536_000],
			['month', 2_592_000],
			['week', 604_800],
			['day', 86_400],
			['hour', 3_600],
			['minute', 60]
		];
		for (const [unit, secs] of units) if (abs >= secs) return rtf.format(Math.round(diff / secs), unit);
		return rtf.format(Math.round(diff), 'second');
	};

	return {
		locale,
		t,
		relative,
		number: (n: number) => nf.format(n),
		percent: (n: number) => pf.format(n),
		date: (d: Date | string) => df.format(new Date(d)),
		dateTime: (d: Date | string) => dtf.format(new Date(d)),
		country: (code: string | null | undefined) => {
			if (!code) return '';
			try {
				return regions.of(code.toUpperCase()) ?? code;
			} catch {
				return code;
			}
		}
	};
}

export type I18n = ReturnType<typeof createI18n>;

export const flag = (code: string | null | undefined) =>
	code && /^[A-Za-z]{2}$/.test(code)
		? String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)))
		: '';
