import type { AnalyticsAggregate } from '@/features/analytics/types';
import type { Device } from '@/features/devices/types';

export interface Kpi {
  label: string;
  /** 0-1, or null when there is nothing to measure yet. */
  ratio: number | null;
  /** The figure printed beside the bar ("12/14 runs"). */
  detail: string;
  /** Severity of the value: high is good for pass rates, for load it is only information. */
  tone: 'ok' | 'warn' | 'bad' | 'info';
}

function passTone(r: number): Kpi['tone'] {
  return r >= 0.9 ? 'ok' : r >= 0.7 ? 'warn' : 'bad';
}

/**
 * The runner's headline ratios for today: runs passed, tests passed (both
 * from today's daily rollups, every project, all platforms), and how much of
 * the online lab is busy now. A ratio with nothing behind it is null, shown
 * as "no runs yet", never as 0 %.
 */
export function todayKpis(aggregates: AnalyticsAggregate[], devices: Device[], today: string): Kpi[] {
  const rows = aggregates.filter((a) => a.platform === 'all' && a.date.slice(0, 10) === today);
  const runs = rows.reduce((n, a) => n + a.totalRuns, 0);
  const passed = rows.reduce((n, a) => n + a.passedRuns, 0);
  const tests = rows.reduce((n, a) => n + a.totalTests, 0);
  const testsPassed = rows.reduce((n, a) => n + a.passedTests, 0);
  const online = devices.filter((d) => d.status !== 'offline' && d.status !== 'unreachable').length;
  const busy = devices.filter((d) => d.status === 'in-use').length;
  return [
    { label: 'Runs passed today', ratio: runs ? passed / runs : null, detail: runs ? `${passed}/${runs} runs` : 'no runs yet', tone: runs ? passTone(passed / runs) : 'info' },
    { label: 'Tests passed today', ratio: tests ? testsPassed / tests : null, detail: tests ? `${testsPassed}/${tests} tests` : 'no results yet', tone: tests ? passTone(testsPassed / tests) : 'info' },
    { label: 'Devices busy now', ratio: online ? busy / online : null, detail: online ? `${busy}/${online} online` : 'none online', tone: 'info' },
  ];
}
