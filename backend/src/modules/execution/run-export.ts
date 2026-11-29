import type { IExecutionRun } from './execution-run.model';

/**
 * Run history as CSV, one row per run, for a spreadsheet or a report.
 *
 * Every cell is quoted, and a cell that a spreadsheet would read as a
 * formula (starting with = + - @, or a tab / carriage return) is prefixed
 * with an apostrophe: project, suite and branch names are user-supplied, and
 * "=HYPERLINK(...)" in a branch name must stay text.
 */
const COLUMNS = [
  'id',
  'status',
  'errorClass',
  'project',
  'suite',
  'branch',
  'variant',
  'source',
  'machineId',
  'deviceUdid',
  'triggeredBy',
  'createdAt',
  'startedAt',
  'endedAt',
  'durationSeconds',
  'tests',
  'passed',
  'failed',
  'broken',
  'skipped',
] as const;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function runsToCsv(runs: IExecutionRun[]): string {
  const lines = [COLUMNS.join(',')];
  for (const r of runs) {
    const t = r.testSummary;
    const duration = r.startedAt && r.endedAt ? Math.round((r.endedAt.getTime() - r.startedAt.getTime()) / 1000) : null;
    const source = r.source ?? (r.rerun ? 'rerun' : 'manual');
    const row = [
      String(r._id),
      r.status,
      r.errorClass ?? null,
      r.project,
      r.suite,
      r.branch,
      r.variant ?? null,
      source,
      r.machineId,
      r.deviceUdid,
      r.triggeredBy,
      r.createdAt,
      r.startedAt ?? null,
      r.endedAt ?? null,
      duration,
      t?.total ?? null,
      t?.passed ?? null,
      t?.failed ?? null,
      t?.broken ?? null,
      t?.skipped ?? null,
    ];
    lines.push(row.map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
