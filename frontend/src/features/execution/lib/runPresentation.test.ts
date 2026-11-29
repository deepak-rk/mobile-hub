import { describe, it, expect } from 'vitest';
import { failureReason, resultBar, runSource, shortRunId } from './runPresentation';

describe('runSource', () => {
  it('uses the stored source, and derives one for older runs', () => {
    expect(runSource({ source: 'schedule', rerun: null })).toBe('schedule');
    expect(runSource({ source: null, rerun: { of: 'a', scope: 'all', tests: [] } })).toBe('rerun');
    expect(runSource({ rerun: null })).toBe('manual');
  });
});

describe('shortRunId', () => {
  it('keeps the last six characters', () => {
    expect(shortRunId('6b0be819eb09872537e75737')).toBe('e75737');
    expect(shortRunId('abc')).toBe('abc');
  });
});

describe('failureReason', () => {
  const stages = [
    { name: 'pulling', status: 'done', error: null },
    { name: 'execute', status: 'error', error: '2 tests failed' },
  ] as never;
  it('joins the class and the failing stage message', () => {
    expect(failureReason({ status: 'failed', errorClass: 'test_assertion', stages })).toBe('test assertion: 2 tests failed');
  });
  it('falls back to whichever exists, and is null when the run did not fail', () => {
    expect(failureReason({ status: 'failed', errorClass: null, stages })).toBe('2 tests failed');
    expect(failureReason({ status: 'failed', errorClass: 'run_timeout', stages: [] })).toBe('run timeout');
    expect(failureReason({ status: 'failed', errorClass: null, stages: [] })).toBeNull();
    expect(failureReason({ status: 'passed', errorClass: null, stages })).toBeNull();
  });
});

describe('resultBar', () => {
  it('splits the total into the non-empty outcomes', () => {
    const bar = resultBar({ total: 10, passed: 7, failed: 2, broken: 0, skipped: 1 } as never);
    expect(bar?.segments.map((s) => [s.kind, s.count, s.percent])).toEqual([
      ['passed', 7, 70],
      ['failed', 2, 20],
      ['skipped', 1, 10],
    ]);
  });
  it('is unknown, not an empty bar, without a summary or tests', () => {
    expect(resultBar(null)).toBeNull();
    expect(resultBar({ total: 0, passed: 0, failed: 0, broken: 0, skipped: 0 } as never)).toBeNull();
  });
});
