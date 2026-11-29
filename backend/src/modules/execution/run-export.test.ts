import { describe, it, expect } from 'vitest';
import { csvCell, runsToCsv } from './run-export';
import type { IExecutionRun } from './execution-run.model';

const run = (over: Record<string, unknown> = {}) =>
  ({
    _id: '6b0be819eb09872537e75737',
    status: 'failed',
    errorClass: 'test_assertion',
    project: 'demo',
    suite: '@smoke',
    branch: 'main',
    variant: null,
    source: 'schedule',
    rerun: null,
    machineId: 'host-a',
    deviceUdid: 'emulator-5554',
    triggeredBy: 'u1',
    createdAt: new Date('2026-11-29T10:00:00Z'),
    startedAt: new Date('2026-11-29T10:00:05Z'),
    endedAt: new Date('2026-11-29T10:02:05Z'),
    testSummary: { total: 4, passed: 3, failed: 1, broken: 0, skipped: 0 },
    ...over,
  }) as unknown as IExecutionRun;

describe('runsToCsv', () => {
  it('writes a header and one quoted row per run, with duration and counts', () => {
    const [header, row, end] = runsToCsv([run()]).split('\r\n');
    expect(header.startsWith('id,status,errorClass,project')).toBe(true);
    // A tag starting with @ is exported as text ('@smoke): spreadsheets read a leading @ as a formula.
    expect(row).toContain(`"failed","test_assertion","demo","'@smoke","main","","schedule"`);
    expect(row).toContain('"120","4","3","1","0","0"');
    expect(end).toBe('');
  });

  it('derives the source of an older run and leaves unknowns empty, never 0', () => {
    const row = runsToCsv([run({ source: null, rerun: { of: 'x' }, startedAt: null, testSummary: null })]).split('\r\n')[1];
    expect(row).toContain('"rerun"');
    expect(row.endsWith('"","","","","",""')).toBe(true);
  });
});

describe('csvCell', () => {
  it('escapes quotes and keeps a formula as text', () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('-1+1')).toBe('"\'-1+1"');
    expect(csvCell('@cmd')).toBe('"\'@cmd"');
    expect(csvCell(null)).toBe('""');
  });
});
