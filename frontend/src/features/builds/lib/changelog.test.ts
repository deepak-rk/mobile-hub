import { describe, it, expect } from 'vitest';
import { byPlatform, changelog } from './changelog';
import type { Build } from '../types';

const b = (id: string, platform: 'android' | 'ios', createdAt: string, provenance: Partial<Build['provenance']> | null = null) =>
  ({
    _id: id,
    version: `v${id}`,
    platform,
    createdAt,
    status: 'ready',
    provenance: provenance ? { buildNumber: null, branch: null, commitSha: null, commitTitle: null, sourceTimestamp: null, sourceUrl: null, ...provenance } : null,
  }) as Build;

describe('build changelog', () => {
  const builds = [
    b('1', 'android', '2026-11-01', { buildNumber: '41' }),
    b('2', 'ios', '2026-11-02'),
    b('3', 'android', '2026-11-03', { commitTitle: 'Fix login', branch: 'main', commitSha: 'abcdef1234' }),
  ];

  it('lists newest first, with what each was built from and the version it replaced on its platform', () => {
    expect(changelog(builds).map((e) => [e.build.version, e.change, e.source, e.previousVersion])).toEqual([
      ['v3', 'Fix login', 'main @ abcdef1', 'v1'],
      ['v2', null, null, null],
      ['v1', 'Build #41', null, null],
    ]);
  });

  it('splits a project by platform, newest build of each', () => {
    expect(byPlatform(builds).map((p) => [p.platform, p.latest.version, p.count])).toEqual([
      ['android', 'v3', 2],
      ['ios', 'v2', 1],
    ]);
  });
});
