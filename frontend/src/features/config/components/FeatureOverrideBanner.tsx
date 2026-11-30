import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { parseOverrideParam, readOverrides, writeOverrides, type Overrides } from '../lib/overrides';
import styles from './FeatureOverrideBanner.module.css';

/**
 * QA for module toggles without editing the org config: `?features=analytics:off`
 * (or `:on`) sets an override in this browser only, `?features=` clears it.
 * While any override is active this banner says so on every page, so a
 * hidden module is never mistaken for a broken one. The hub still enforces
 * the real config: a module forced on here still gets FEATURE_DISABLED from
 * the API if the org switched it off.
 */
export function FeatureOverrideBanner() {
  const qc = useQueryClient();
  const [overrides, setOverrides] = useState<Overrides>(() => readOverrides());

  useEffect(() => {
    const url = new URL(window.location.href);
    const param = url.searchParams.get('features');
    if (param === null) return;
    const next = parseOverrideParam(param);
    writeOverrides(next);
    setOverrides(next);
    void qc.invalidateQueries({ queryKey: ['config', 'features'] });
    url.searchParams.delete('features');
    window.history.replaceState(window.history.state, '', url.toString());
  }, [qc]);

  const entries = Object.entries(overrides);
  if (entries.length === 0) return null;
  return (
    <div className={styles.banner} role="status">
      Feature override in this browser only: {entries.map(([k, v]) => `${k} ${v ? 'on' : 'off'}`).join(', ')}.{' '}
      <button
        type="button"
        className={styles.clear}
        onClick={() => {
          writeOverrides({});
          setOverrides({});
          void qc.invalidateQueries({ queryKey: ['config', 'features'] });
        }}
      >
        [ clear ]
      </button>
    </div>
  );
}
