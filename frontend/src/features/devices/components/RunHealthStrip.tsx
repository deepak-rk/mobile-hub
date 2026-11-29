import { Link } from 'react-router-dom';
import { formatRelative } from 'ts-format-utils';
import { failureRate, type DeviceOverview } from '../lib/overview';
import styles from './RunHealthStrip.module.css';

/**
 * The last finished runs on a device as dots, oldest to newest, so a flaky
 * phone shows where someone picks a phone. Each dot links to its run.
 */
export function RunHealthStrip({ runs }: { runs: DeviceOverview['runHealth'] }) {
  if (runs.length === 0) return <div className={styles.none}>No finished runs yet</div>;
  const rate = failureRate(runs);
  const ordered = [...runs].reverse();
  return (
    <div className={styles.row}>
      <span className={styles.label}>Last {runs.length}</span>
      <span className={styles.dots}>
        {ordered.map((r) => (
          <Link
            key={r.runId}
            to={`/execution/${r.runId}`}
            className={`${styles.dot} ${styles[r.status]}`}
            title={`${r.status} ${formatRelative(r.at)}`}
            aria-label={`Run ${r.status} ${formatRelative(r.at)}`}
          />
        ))}
      </span>
      {rate !== null ? <span className={styles.rate}>{Math.round(rate * 100)}% failed</span> : null}
    </div>
  );
}
