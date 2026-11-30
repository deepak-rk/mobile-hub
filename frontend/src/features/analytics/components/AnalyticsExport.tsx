import { api } from '@/services/api';
import styles from './AnalyticsExport.module.css';

const REPORTS = [
  ['trends', 'trends'],
  ['failures', 'failure reasons'],
  ['devices', 'device use'],
  ['config', 'flaky configs'],
  ['tests', 'flaky tests'],
] as const;

/** Each analytics table as a CSV download, with the page's current filters. */
export function AnalyticsExport({ project, platform, window }: { project: string; platform: string; window: string }) {
  const base = `${api.defaults.baseURL ?? '/api'}/analytics/export.csv`;
  const href = (report: string) => {
    const params = new URLSearchParams({ report, platform });
    if (project) params.set('project', project);
    if (report === 'trends') params.set('window', window);
    return `${base}?${params.toString()}`;
  };
  return (
    <p className={styles.export}>
      <span className={styles.label}>CSV</span>
      {REPORTS.map(([report, label]) => (
        <a key={report} href={href(report)} download>
          {label}
        </a>
      ))}
    </p>
  );
}
