import { Link } from 'react-router-dom';
import { useHosts } from '../api/hosts.api';
import { fleetHealth } from '../lib/fleet';
import styles from './FleetHealth.module.css';

/**
 * Always-visible "is the lab healthy" signal in the header, as the Bench
 * direction's fleet bar: "4 hosts · 1 stale", the stale count in the failure
 * colour when it is not zero. Shows nothing until the list loads (unknown is not healthy
 * or unhealthy), and nothing on a lab with no agents yet.
 */
export function FleetHealth() {
  const { data } = useHosts();
  const health = fleetHealth(data);
  if (!health || health.total === 0) return null;
  const state = health.online === health.total ? 'ok' : health.online === 0 ? 'down' : 'partial';
  const stale = health.total - health.online;
  const label = `${health.total} host${health.total === 1 ? '' : 's'} · ${stale} stale`;
  return (
    <Link to="/hosts" className={`${styles.pill} ${styles[state]}`} title={label} aria-label={label}>
      <span className={styles.dot} aria-hidden="true" />
      {health.total} host{health.total === 1 ? '' : 's'} · <span className={stale > 0 ? styles.staleCount : undefined}>{stale} stale</span>
    </Link>
  );
}
