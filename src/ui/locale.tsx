import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { messages } from './messages';

export const languages = { 'zh-Hant': '繁體中文', en: 'English', ja: '日本語' } as const;
type Language = keyof typeof languages;
type Params = Record<string, string | number>;
type Translate = (message: string, params?: Params) => string;
const storageKey = 'ridewell.language';

export function isLanguage(value: unknown): value is Language {
  return value === 'zh-Hant' || value === 'en' || value === 'ja';
}

function getLanguage(): Language {
  try {
    const stored = localStorage.getItem(storageKey);
    if (isLanguage(stored)) return stored;
  } catch { /* The app remains usable when browser storage is unavailable. */ }
  return 'zh-Hant';
}

const LocaleContext = createContext<{ language: Language; setLanguage: (value: Language) => void; t: Translate }>({
  language: 'zh-Hant', setLanguage: () => {}, t: message => message,
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(getLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
    try { localStorage.setItem(storageKey, language); }
    catch { /* The selected language still applies to the current session. */ }
  }, [language]);

  const t: Translate = (message, params = {}) => {
    const translated = language === 'zh-Hant' ? message : messages[message]?.[language === 'en' ? 0 : 1] ?? message;
    return translated.replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.hasOwn(params, name) ? String(params[name]) : match);
  };
  return <LocaleContext.Provider value={{ language, setLanguage, t }}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  return useContext(LocaleContext);
}
