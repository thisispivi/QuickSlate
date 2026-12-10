import { createContext, useContext, useMemo } from 'react';
import { en, it } from './messages';
import type { MessageKey } from './messages';

export type Locale = 'en-GB' | 'it-IT';
export function translator(locale: Locale) {
  const dictionary = locale === 'it-IT' ? it : en;
  return (key: MessageKey, values: Record<string, string | number> = {}) => {
    const pluralKey =
      'count' in values
        ? `${key.replace(/_(?:zero|one|two|few|many|other)$/, '')}_${new Intl.PluralRules(locale).select(Number(values.count))}`
        : key;
    const template =
      pluralKey in dictionary ? dictionary[pluralKey as MessageKey] : dictionary[key];
    return Object.entries(values).reduce(
      (text, [name, value]) =>
        text.replaceAll(
          `{${name}}`,
          typeof value === 'number' ? new Intl.NumberFormat(locale).format(value) : value,
        ),
      template,
    );
  };
}
export const LocaleContext = createContext<Locale>('en-GB');
export function useI18n() {
  const locale = useContext(LocaleContext);
  return { locale, t: useMemo(() => translator(locale), [locale]) };
}
export function errorKey(error: unknown): MessageKey {
  const code = error instanceof Error ? error.message : 'server';
  const key = `error_${code}`;
  return key in en ? (key as MessageKey) : 'error_server';
}
