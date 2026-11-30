import { useAnalytics } from '@/features/analytics/api/analytics.api';
import { useDevices } from '@/features/devices/api/devices.api';
import { todayKpis, type Kpi } from '../lib/kpis';
import styles from './KpiMeters.module.css';

const TONE_CLASS: Record<Kpi['tone'], string> = {
  ok: styles.ok,
  warn: styles.warn,
  bad: styles.bad,
  info: styles.info,
};

/** The runner's KPIs for today as a meter list: name, bar against its whole, and the figure. */
export function KpiMeters() {
  const { data: aggregates } = useAnalytics({ platform: 'all', window: 'daily' });
  const { data: devices } = useDevices({}, { refetchInterval: 10_000 });
  if (!aggregates || !devices) return null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className={styles.meters} aria-label="Today">
      <h2 className={styles.title}>Today</h2>
      {todayKpis(aggregates, devices, today).map((k) => (
        <div key={k.label} className={styles.row}>
          <span className={styles.name}>{k.label}</span>
          <span
            className={`${styles.track} ${TONE_CLASS[k.tone]}`}
            role="meter"
            aria-label={k.label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={k.ratio === null ? undefined : Math.round(k.ratio * 100)}
            aria-valuetext={k.detail}
          >
            <span className={styles.fill} style={{ width: `${(k.ratio ?? 0) * 100}%` }} />
          </span>
          <span className={styles.figure}>
            {k.ratio === null ? '—' : `${Math.round(k.ratio * 100)}%`} <span className={styles.detail}>{k.detail}</span>
          </span>
        </div>
      ))}
    </section>
  );
}
