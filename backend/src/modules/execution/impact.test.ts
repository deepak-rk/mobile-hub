import { describe, it, expect, onTestFinished } from 'vitest';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { classifyChanges, isSpecFile, testImpact } from './impact';
import { bareRepoDir } from './repo-checkout';

describe('test impact', () => {
  it('tells test files from the code they depend on', () => {
    expect(isSpecFile('test/features/login.feature')).toBe(true);
    expect(isSpecFile('test/specs/cart.e2e.ts')).toBe(true);
    expect(isSpecFile('test/steps/login.steps.ts')).toBe(false);
    expect(classifyChanges(['test/features/a.feature', 'README.md', '.github/workflows/ci.yml'])).toEqual({
      specs: ['test/features/a.feature'],
      support: [],
      fullSuiteAdvised: false,
    });
    expect(classifyChanges(['test/features/a.feature', 'test/steps/a.steps.ts'])).toMatchObject({
      support: ['test/steps/a.steps.ts'],
      fullSuiteAdvised: true,
    });
  });

  it('diffs a branch against where it left the base, in a real repo', async () => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-impact-'));
    const g = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
    g('init', '-q', '-b', 'main');
    g('config', 'user.email', 'test@example.test');
    g('config', 'user.name', 'test');
    fs.mkdirSync(path.join(repo, 'test', 'features'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'test', 'features', 'a.feature'), 'Feature: a\n');
    g('add', '.');
    g('commit', '-q', '-m', 'base');
    g('checkout', '-q', '-b', 'feature/x');
    fs.writeFileSync(path.join(repo, 'test', 'features', 'b.feature'), 'Feature: b\n');
    g('add', '.');
    g('commit', '-q', '-m', 'add b');
    // A later commit on main must not show up: three-dot diff, from the merge base.
    g('checkout', '-q', 'main');
    fs.writeFileSync(path.join(repo, 'main-only.ts'), 'x');
    g('add', '.');
    g('commit', '-q', '-m', 'main moves on');

    const url = pathToFileURL(repo).href;
    // The shared bare clone lands in EXECUTIONS_DIR; this test's own must not outlive it.
    onTestFinished(() => fs.rmSync(bareRepoDir(url), { recursive: true, force: true }));
    const impact = await testImpact(url, 'feature/x', 'main');
    expect(impact).toEqual({
      base: 'main',
      branch: 'feature/x',
      changed: ['test/features/b.feature'],
      specs: ['test/features/b.feature'],
      support: [],
      fullSuiteAdvised: false,
    });
    await expect(testImpact(url, 'no-such-branch', 'main')).rejects.toThrow(/git fetch failed/);
  }, 60_000);
});
