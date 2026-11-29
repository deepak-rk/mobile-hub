import type { ViewMode } from '@/lib/useViewPreference';
import styles from './ViewToggle.module.css';

/** Cards ⇄ table: two pressed-state buttons, not a tab widget. */
export function ViewToggle({ mode, onChange, label = 'View' }: { mode: ViewMode; onChange: (m: ViewMode) => void; label?: string }) {
  return (
    <div className={styles.group} role="group" aria-label={label}>
      {(['cards', 'table'] as const).map((m) => (
        <button key={m} type="button" className={styles.button} aria-pressed={mode === m} onClick={() => onChange(m)}>
          {m === 'cards' ? 'Cards' : 'Table'}
        </button>
      ))}
    </div>
  );
}
