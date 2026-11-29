import { useState } from 'react';

export type ViewMode = 'cards' | 'table';

const KEY = (screen: string) => `mh_view_${screen}`;

function read(screen: string): ViewMode {
  try {
    const v = window.localStorage.getItem(KEY(screen));
    return v === 'table' ? 'table' : 'cards';
  } catch {
    // Private windows and blocked storage throw; cards is the default.
    return 'cards';
  }
}

/** Card or table, remembered per screen in localStorage. Defaults to cards; never switches on its own. */
export function useViewPreference(screen: string): [ViewMode, (mode: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>(() => read(screen));
  const set = (next: ViewMode) => {
    setMode(next);
    try {
      window.localStorage.setItem(KEY(screen), next);
    } catch {
      // Not remembered this time; the choice still applies.
    }
  };
  return [mode, set];
}
