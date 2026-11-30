import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  CACHE_COMPLETE_MARKER,
  CACHE_META_FILE,
  deletesNodeModules,
  installEnvironment,
  nearestCacheEntry,
  runnerLoads,
  saveCacheIfMissing,
} from './execution.service';
import { runnerModule } from './automation-commands';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mh-install-'));
}

function entry(root: string, key: string, meta: Record<string, unknown> | null, complete = true): string {
  const dir = path.join(root, key);
  fs.mkdirSync(dir, { recursive: true });
  if (meta) fs.writeFileSync(path.join(dir, CACHE_META_FILE), JSON.stringify(meta));
  if (complete) fs.writeFileSync(path.join(dir, CACHE_COMPLETE_MARKER), 'x');
  return dir;
}

describe('dependency install hardening', () => {
  it('gives npm short fetch timeouts and retries, unless the project set its own', () => {
    const e = installEnvironment({ PATH: '/bin' });
    expect(e).toMatchObject({ PATH: '/bin', npm_config_fetch_timeout: '60000', npm_config_fetch_retries: '3' });
    expect(installEnvironment({ npm_config_fetch_retries: '9' }).npm_config_fetch_retries).toBe('9');
    expect(installEnvironment({ NPM_CONFIG_FETCH_TIMEOUT: '5' }).npm_config_fetch_timeout).toBeUndefined();
  });

  it('seeds a miss from the newest complete entry of the same project, platform and Node only', () => {
    const root = tmp();
    const base = { name: 'suite', platform: 'linux', node: 'v22.1.0' };
    entry(root, 'old', { ...base, savedAt: '2026-11-01' });
    const newest = entry(root, 'new', { ...base, savedAt: '2026-11-20' });
    entry(root, 'half', { ...base, savedAt: '2026-11-29' }, false);
    entry(root, 'other-node', { ...base, node: 'v20.0.0', savedAt: '2026-11-30' });
    entry(root, 'other-os', { ...base, platform: 'win32', savedAt: '2026-11-30' });
    entry(root, 'other-project', { ...base, name: 'x', savedAt: '2026-11-30' });
    entry(root, 'no-meta', null);
    expect(nearestCacheEntry(root, 'suite', 'linux', 'v22.1.0')).toBe(newest);
    expect(nearestCacheEntry(root, null, 'linux', 'v22.1.0')).toBeNull();
    expect(nearestCacheEntry(path.join(root, 'missing'), 'suite')).toBeNull();
  });

  it('records what a saved entry was built for', async () => {
    const repo = tmp();
    fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'suite' }));
    fs.mkdirSync(path.join(repo, 'node_modules', 'a'), { recursive: true });
    const cacheDir = path.join(tmp(), 'key');
    await saveCacheIfMissing(repo, cacheDir);
    const meta = JSON.parse(fs.readFileSync(path.join(cacheDir, CACHE_META_FILE), 'utf8')) as Record<string, string>;
    expect(meta).toMatchObject({ name: 'suite', platform: process.platform, node: process.version });
    expect(nearestCacheEntry(path.dirname(cacheDir), 'suite')).toBe(cacheDir);
  });

  it('load-checks the runner in a separate process: a package that throws on load fails', async () => {
    const repo = tmp();
    const pkg = (name: string, body: string) => {
      const dir = path.join(repo, 'node_modules', name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'index.js'), body);
    };
    pkg('good-runner', 'module.exports = 1;');
    pkg('bad-runner', "throw new Error('native addon built for another platform');");
    expect(await runnerLoads(repo, 'good-runner')).toBe(true);
    expect(await runnerLoads(repo, 'bad-runner')).toBe(false);
    expect(await runnerLoads(repo, 'missing-runner')).toBe(false);
    expect(runnerModule('wdio')).toBe('@wdio/cli');
    expect(runnerModule('custom')).toBeNull();
  });
});

describe('deletesNodeModules', () => {
  it('is true only for npm ci, whose first act is emptying node_modules', () => {
    expect(deletesNodeModules({ command: 'npm', args: ['ci'] })).toBe(true);
    expect(deletesNodeModules({ command: 'npm', args: ['install'] })).toBe(false);
    expect(deletesNodeModules({ command: 'yarn', args: ['install'] })).toBe(false);
    expect(deletesNodeModules(null)).toBe(false);
  });
});
