import { csvCell } from '../execution/run-export';

/** The analytics tables that export as CSV, and the columns each one writes, in order. */
export const EXPORT_COLUMNS = {
  trends: ['window', 'date', 'project', 'platform', 'totalRuns', 'passedRuns', 'failedRuns', 'cancelledRuns', 'passRate', 'totalTests', 'passedTests', 'testPassRate', 'avgDurationMs'],
  failures: ['message', 'count', 'runCount', 'lastSeenAt'],
  devices: ['machineId', 'deviceUdid', 'runs', 'busyMs', 'windowMs', 'utilisation'],
  config: ['project', 'platform', 'suite', 'suiteKind', 'branch', 'runs', 'passRate', 'flakiness'],
  tests: ['project', 'platform', 'suite', 'branch', 'testId', 'testName', 'alternations', 'recentStatuses'],
} as const;

export type ExportReport = keyof typeof EXPORT_COLUMNS;

/**
 * One analytics table as CSV. Cells go through the same quoting as the run
 * export (`csvCell`: quoted, and a leading = + - @ neutralised so a
 * spreadsheet never runs a failure message as a formula). Arrays are joined
 * with spaces ("passed failed passed").
 */
export function analyticsToCsv(report: ExportReport, rows: readonly object[]): string {
  const columns = EXPORT_COLUMNS[report];
  const lines = [columns.join(',')];
  for (const row of rows) {
    const record = row as Record<string, unknown>;
    lines.push(columns.map((c) => csvCell(Array.isArray(record[c]) ? (record[c] as unknown[]).join(' ') : record[c])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
