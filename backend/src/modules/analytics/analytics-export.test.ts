import { describe, it, expect } from 'vitest';
import { analyticsToCsv } from './analytics-export';

describe('analytics CSV', () => {
  it('writes the table columns in order, quoted, arrays joined, formulas neutralised', () => {
    const csv = analyticsToCsv('tests', [
      { project: 'shop', platform: 'android', suite: 'smoke', branch: 'main', testId: 't1', testName: '=HYPERLINK("x")', alternations: 2, recentStatuses: ['passed', 'failed'] },
    ]);
    expect(csv.split('\r\n')).toEqual([
      'project,platform,suite,branch,testId,testName,alternations,recentStatuses',
      '"shop","android","smoke","main","t1","\'=HYPERLINK(""x"")","2","passed failed"',
      '',
    ]);
  });

  it('writes dates as ISO and missing values as empty', () => {
    const csv = analyticsToCsv('failures', [{ message: 'boom', count: 3, lastSeenAt: new Date('2026-11-30T00:00:00Z') }]);
    expect(csv.split('\r\n')[1]).toBe('"boom","3","","2026-11-30T00:00:00.000Z"');
  });
});
