import { Link } from 'react-router-dom';
import { icons, iconSize } from '@/lib/icons';
import { useAuth } from '@/features/auth/useAuth';
import { useUnreadActivity } from '../api/activity.api';
import styles from './ActivityBell.module.css';

/** Header bell: unread notifications (failed runs, devices or hosts offline, failed schedules). */
export function ActivityBell() {
  const { user } = useAuth();
  const { data } = useUnreadActivity(Boolean(user));
  if (!user) return null;
  const count = data?.count ?? 0;
  const label = count > 0 ? `Activity, ${count} unread` : 'Activity';
  return (
    <Link to="/activity" className={styles.bell} aria-label={label} title={label}>
      <icons.activity size={iconSize.control} aria-hidden="true" />
      {count > 0 ? <span className={styles.badge}>{count > 99 ? '99+' : count}</span> : null}
    </Link>
  );
}
