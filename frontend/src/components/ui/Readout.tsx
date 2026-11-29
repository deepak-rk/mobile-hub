import styles from './Readout.module.css';

export interface ReadoutItem {
  value: number | string | null;
  /** Shown small after the value, e.g. "/24" or "m". */
  of?: string;
  label: string;
  /** Colours the figure only when it is non-zero: "0 stale" is not an alarm. */
  tone?: 'ok' | 'bad' | 'hot';
}

/**
 * The Bench readout row: three or four figures in the page head instead of
 * hero tiles. A value that is not known yet reads "—", never 0.
 */
export function Readout({ items }: { items: ReadoutItem[] }) {
  return (
    <dl className={styles.row}>
      {items.map((it) => (
        <div key={it.label} className={styles.item}>
          <dt className={styles.label}>{it.label}</dt>
          <dd className={`${styles.value} ${it.tone && it.value !== null && it.value !== 0 ? styles[it.tone] : ''}`}>
            {it.value ?? '—'}
            {it.of && it.value !== null ? <span className={styles.of}>{it.of}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
