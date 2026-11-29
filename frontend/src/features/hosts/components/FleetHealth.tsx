import { Link } from 'react-router-dom';
import { useHosts } from '../api/hosts.api';
import { fleetHealth } from '../lib/fleet';
import styles from './FleetHealth.module.css';

/**
 * Always-visible "is the lab healthy" signal in the header: agents online out
 * of all agents. Shows nothing until the list loads (unknown is not healthy
 * or unhealthy), and nothing on a lab with no agents yet.
 */
export function FleetHealth() {
  const { data } = useHosts();
  const health = fleetHealth(data);
  if (!health || health.total === 0) return null;
  const state = health.online === health.total ? 'ok' : health.online === 0 ? 'down' : 'partial';
  const label = `${health.online}/${health.total} agents online`;
  return (
    <Link to="/hosts" className={`${styles.pill} ${styles[state]}`} title={label} aria-label={label}>
      <span className={styles.dot} aria-hidden="true" />
      {health.online}/{health.total}
    </Link>
  );
}
