import { getContext, setContext } from 'svelte';
import type { I18n } from './core.js';

export * from './core.js';

const KEY = Symbol('i18n');

export const provideI18n = (getI18n: () => I18n) => setContext(KEY, getI18n);

/** Access translations inside components: `const i = useI18n(); i().t('key')`. */
export const useI18n = () => getContext<() => I18n>(KEY);
