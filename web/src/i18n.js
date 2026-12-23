// Tiny i18n: t('live.start', { team }) with ar.json / en.json. Changing the language also sets
// <html dir> and <html lang>, so RTL/LTR follows the language.
import { createContext, useContext, useMemo, useState, useCallback, createElement } from 'react';
import ar from './locales/ar.json';
import en from './locales/en.json';

const dicts = { ar, en };
const I18n = createContext(null);

function lookup(dict, key) {
  return key.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);
}

export function translate(lang, key, vars) {
  let s = lookup(dicts[lang], key) ?? lookup(dicts.ar, key) ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export function applyDir(lang) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => localStorage.getItem('sb.lang') || 'ar');
  applyDir(lang);
  const setLang = useCallback((l, { remember = true } = {}) => {
    if (remember) localStorage.setItem('sb.lang', l);
    applyDir(l);
    setLangState(l);
  }, []);
  const value = useMemo(() => ({ lang, setLang, t: (k, v) => translate(lang, k, v) }), [lang, setLang]);
  return createElement(I18n.Provider, { value }, children);
}

export const useI18n = () => useContext(I18n);
