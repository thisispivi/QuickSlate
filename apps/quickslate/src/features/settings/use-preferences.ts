import { useCallback, useState } from 'react';
import { preferencesSchema } from '../../shared/contracts';
import type { Preferences } from '../../shared/contracts';

const preferencesKey = 'quickslate-preferences';

export type PreferenceChange =
  Partial<Preferences> | ((previous: Preferences) => Partial<Preferences>);

function loadPreferences(): Preferences {
  try {
    return preferencesSchema.parse(
      JSON.parse(localStorage.getItem(preferencesKey) ?? '{}') as unknown,
    );
  } catch {
    return preferencesSchema.parse({
      locale: navigator.language.startsWith('it') ? 'it-IT' : 'en-GB',
    });
  }
}

/** Preferences kept in localStorage; an unreadable entry falls back to the defaults. */
export function usePreferences() {
  const [preferences, setPreferences] = useState(loadPreferences);
  const onPreferences = useCallback(
    (changes: PreferenceChange) =>
      setPreferences((previous) => {
        const next = {
          ...previous,
          ...(typeof changes === 'function' ? changes(previous) : changes),
        };
        localStorage.setItem(preferencesKey, JSON.stringify(next));
        return next;
      }),
    [],
  );
  return [preferences, onPreferences] as const;
}
