import type { Build } from '../types';

export interface ChangelogEntry {
  build: Build;
  /** What this build says it was made from: the commit title, else the build number, else nothing known. */
  change: string | null;
  /** `branch @ shortsha`, when known. */
  source: string | null;
  /** The previous build of the same platform, whose version this one replaced. */
  previousVersion: string | null;
}

/**
 * One project's builds as a changelog, newest first, per platform: what each
 * version was built from and which version it followed. Built from each
 * build's provenance (the build source records the head commit); a build
 * whose source records nothing still appears, with no change text.
 */
export function changelog(builds: Build[]): ChangelogEntry[] {
  const sorted = [...builds].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return sorted.map((build) => {
    const previous = sorted.find((b) => b.platform === build.platform && b.createdAt < build.createdAt) ?? null;
    const p = build.provenance;
    const change = p?.commitTitle ?? (p?.buildNumber ? `Build #${p.buildNumber}` : null);
    const source = p?.branch || p?.commitSha ? [p.branch, p.commitSha?.slice(0, 7)].filter(Boolean).join(' @ ') : null;
    return { build, change, source, previousVersion: previous?.version ?? null };
  });
}

/** Per platform: its newest build and how many it has. Platforms in a fixed order (Android, iOS). */
export function byPlatform(builds: Build[]): Array<{ platform: Build['platform']; latest: Build; count: number }> {
  const out: Array<{ platform: Build['platform']; latest: Build; count: number }> = [];
  for (const platform of ['android', 'ios'] as const) {
    const list = builds.filter((b) => b.platform === platform).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (list.length > 0) out.push({ platform, latest: list[0], count: list.length });
  }
  return out;
}
