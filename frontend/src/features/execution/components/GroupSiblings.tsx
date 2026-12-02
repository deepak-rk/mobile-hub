import { Link } from 'react-router-dom';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useExecutionRuns } from '../api/execution.api';
import styles from './GroupSiblings.module.css';

/** The other runs one multi-variant trigger started with this one, each with its status. */
export function GroupSiblings({ groupId, currentId }: { groupId: string; currentId: string }) {
  const { data } = useExecutionRuns({ group: groupId });
  if (!data) return <span className={styles.muted}>Loading…</span>;
  const sorted = [...data].sort((a, b) => (a.variant ?? '').localeCompare(b.variant ?? ''));
  return (
    <ul className={styles.list}>
      {sorted.map((r) => (
        <li key={r._id} className={styles.item}>
          {r._id === currentId ? (
            <span className={styles.current}>{r.variant ?? '—'} (this run)</span>
          ) : (
            <Link to={`/execution/${r._id}`}>{r.variant ?? '—'}</Link>
          )}
          <StatusBadge status={r.status} bare />
        </li>
      ))}
    </ul>
  );
}
