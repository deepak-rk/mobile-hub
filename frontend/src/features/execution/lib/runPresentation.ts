import type { ExecutionRun } from '../types';

export type RunSourceLabel = 'manual' | 'schedule' | 'rerun';

/** Where a run came from. Runs from before the field existed: rerun when `rerun` is set, else manual. */
export function runSource(run: Pick<ExecutionRun, 'source' | 'rerun'>): RunSourceLabel {
  if (run.source) return run.source;
  return run.rerun ? 'rerun' : 'manual';
}

/** The short handle shown in lists: the last 6 hex characters of the id. The full id stays in the link and tooltip. */
export function shortRunId(id: string): string {
  return id.length > 6 ? id.slice(-6) : id;
}

/**
 * Why a run failed, in one line: the error class plus the failing stage's
 * own message. Null for a run that did not fail. Never invents a reason.
 */
export function failureReason(run: Pick<ExecutionRun, 'status' | 'errorClass' | 'stages'>): string | null {
  if (run.status !== 'failed') return null;
  const stage = (run.stages ?? []).find((s) => s.status === 'error' && s.error);
  const cls = run.errorClass ? run.errorClass.replace(/_/g, ' ') : null;
  if (cls && stage?.error) return `${cls}: ${stage.error}`;
  return cls ?? stage?.error ?? null;
}

export interface BarSegment {
  kind: 'passed' | 'failed' | 'broken' | 'skipped';
  count: number;
  /** Share of the total, 0-100. */
  percent: number;
}

/** Stacked pass/fail bar from the test summary; null when there is no summary or no tests (unknown, never 0 %). */
export function resultBar(summary: ExecutionRun['testSummary']): { total: number; segments: BarSegment[] } | null {
  if (!summary || !summary.total) return null;
  const kinds: BarSegment['kind'][] = ['passed', 'failed', 'broken', 'skipped'];
  const segments = kinds
    .map((kind) => ({ kind, count: (summary as unknown as Record<string, number | undefined>)[kind] ?? 0 }))
    .filter((s) => s.count > 0)
    .map((s) => ({ ...s, percent: (s.count / summary.total) * 100 }));
  return { total: summary.total, segments };
}

/** "t+1m05s" from the first frame. */
export function offsetLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `t+${s}s` : `t+${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
}
