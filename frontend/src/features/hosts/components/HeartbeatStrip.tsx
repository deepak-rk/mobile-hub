import { heartbeatCells } from '../lib/fleet';
import styles from './HeartbeatStrip.module.css';

/**
 * The last 60 minutes of heartbeats, one cell per minute: a dead agent reads
 * as a run of empty cells, a flaky one as a speckled strip, so the strip says
 * when it broke, not only that it did.
 */
export function HeartbeatStrip({ history }: { history: number[] | undefined }) {
  if (!history || history.length === 0) return null;
  const cells = heartbeatCells(history);
  const missed = cells.filter((c) => c === 'none').length;
  const label = missed === 0 ? 'Heartbeats every minute for the last hour' : `${missed} of the last ${history.length} minutes had no heartbeat`;
  return (
    <div className={styles.wrap} data-tour="host-heartbeat">
      <div className={styles.strip} role="img" aria-label={label} title={label}>
        {cells.map((c, i) => (
          <span key={i} className={styles[c]} />
        ))}
      </div>
      <div className={styles.legend}>
        <span>60 min ago</span>
        <span>{missed === 0 ? 'no gaps' : `${missed} min missed`}</span>
        <span>now</span>
      </div>
    </div>
  );
}
