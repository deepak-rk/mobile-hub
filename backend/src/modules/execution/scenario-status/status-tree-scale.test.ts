import { afterEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { ScenarioState } from './scenario-state.model';
import { getStatusTree } from './scenario-status.service';

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * A reference farm's tree build was quadratic in scenarios and hung its
 * browser on a large suite. 30,000 scenarios: a linear build takes tens of
 * milliseconds; a scan per scenario would be ~10^9 steps. The bound is
 * generous so a slow CI box never flakes, and still far below quadratic.
 */
describe('getStatusTree at suite scale', () => {
  it('builds 30,000 scenarios across 2 groups and 600 features in linear time', async () => {
    const runId = new Types.ObjectId();
    const nodes = Array.from({ length: 30_000 }, (_, i) => ({
      platform: i % 2 ? 'ios' : 'android',
      variant: '',
      spec: `features/area-${Math.floor(i / 100) % 300}.feature`,
      testId: `t${i}`,
      title: `scenario ${i}`,
      status: i % 7 ? 'completed' : 'failed',
      runId,
      updatedAt: new Date(0),
      history: [],
    }));
    vi.spyOn(ScenarioState, 'find').mockReturnValue({
      sort: () => ({ lean: () => Promise.resolve(nodes) }),
    } as never);

    const started = performance.now();
    const tree = await getStatusTree('p');
    const elapsed = performance.now() - started;

    expect(tree.groups).toHaveLength(2);
    expect(tree.groups.reduce((n, g) => n + g.features.length, 0)).toBe(600);
    expect(
      tree.groups.reduce((n, g) => n + g.features.reduce((m, f) => m + f.scenarios.length, 0), 0),
    ).toBe(30_000);
    expect(tree.groups[0].status).toBe('partial');
    expect(elapsed).toBeLessThan(1500);
  });
});
