import { resultBar } from '../lib/runPresentation';
import type { ExecutionRun } from '../types';
import styles from './ResultBar.module.css';

/** Stacked passed / failed / broken / skipped bar with the counts as text (never colour alone). */
export function ResultBar({ summary }: { summary: ExecutionRun['testSummary'] }) {
  const bar = resultBar(summary);
  if (!bar) return <span className={styles.none}>—</span>;
  const label = bar.segments.map((s) => `${s.count} ${s.kind}`).join(', ');
  return (
    <div className={styles.wrap} title={label}>
      <div className={styles.bar} role="img" aria-label={`${bar.total} tests: ${label}`}>
        {bar.segments.map((s) => (
          <span key={s.kind} className={styles[s.kind]} style={{ width: `${s.percent}%` }} />
        ))}
      </div>
      <span className={styles.count}>
        {bar.segments.find((s) => s.kind === 'passed')?.count ?? 0}/{bar.total}
      </span>
    </div>
  );
}
