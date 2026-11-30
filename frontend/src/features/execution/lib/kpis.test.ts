import { describe, it, expect } from 'vitest';
import { todayKpis } from './kpis';
import type { AnalyticsAggregate } from '@/features/analytics/types';
import type { Device } from '@/features/devices/types';

const agg = (o: Partial<AnalyticsAggregate>) =>
  ({ platform: 'all', date: '2026-11-30T00:00:00.000Z', totalRuns: 0, passedRuns: 0, totalTests: 0, passedTests: 0, ...o }) as AnalyticsAggregate;
const dev = (status: Device['status']) => ({ status }) as Device;

describe('todayKpis', () => {
  it('sums today across projects, all-platform rows only, with a tone by pass rate', () => {
    const kpis = todayKpis(
      [
        agg({ totalRuns: 8, passedRuns: 8, totalTests: 100, passedTests: 75 }),
        agg({ totalRuns: 2, passedRuns: 1 }),
        agg({ platform: 'android', totalRuns: 50, passedRuns: 0 }),
        agg({ date: '2026-11-29T00:00:00.000Z', totalRuns: 50, passedRuns: 0 }),
      ],
      [dev('idle'), dev('in-use'), dev('offline')],
      '2026-11-30',
    );
    expect(kpis.map((k) => [k.label, k.ratio, k.detail, k.tone])).toEqual([
      ['Runs passed today', 0.9, '9/10 runs', 'ok'],
      ['Tests passed today', 0.75, '75/100 tests', 'warn'],
      ['Devices busy now', 0.5, '1/2 online', 'info'],
    ]);
  });

  it('says there is nothing yet rather than 0 %', () => {
    expect(todayKpis([], [], '2026-11-30').map((k) => [k.ratio, k.detail])).toEqual([
      [null, 'no runs yet'],
      [null, 'no results yet'],
      [null, 'none online'],
    ]);
  });
});
