import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import en from './en.json';
import ne from './ne.json';

export type Lang = 'ne' | 'en';
export type Key = keyof typeof en;

const dictionaries: Record<Lang, Record<Key, string>> = { en, ne };
const STORAGE_KEY = 'itahari.lang';

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'ne' || saved === 'en') return saved;
  } catch {
    // storage unavailable (private mode etc.)
  }
  // English by default; Nepali is one tap away and the choice is remembered.
  return 'en';
}

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  /** `{name}` in the text is filled from `vars`; numbers are written in the language's digits. */
  t: (key: Key, vars?: Record<string, string | number>) => string;
  /** Digits as written in the current language. */
  n: (value: string | number) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18n>(() => {
    const n = (v: string | number) =>
      lang === 'ne' ? String(v).replace(/\d/g, (d) => '०१२३४५६७८९'[Number(d)]!) : String(v);
    return {
      lang,
      setLang,
      n,
      t: (key, vars) =>
        (dictionaries[lang][key] ?? dictionaries.en[key]).replace(/\{(\w+)\}/g, (all, name) => {
          const v = vars?.[name];
          return v === undefined ? all : typeof v === 'number' ? n(v) : v;
        }),
    };
  }, [lang, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>');
  return ctx;
}
