import * as fs from 'fs';
import * as path from 'path';
import * as supervisor from '../../common/process-supervisor';
import { describeOutcome, isSuccess } from '../../common/process-supervisor';
import { bareRepoDir, withRepoLock } from './repo-checkout';

const GIT_TIMEOUT_MS = 120_000;

export class ImpactError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImpactError';
  }
}

export interface TestImpact {
  base: string;
  branch: string;
  /** Every file the branch changed since it left `base` (three-dot diff). */
  changed: string[];
  /** Changed files that are themselves tests: run just these. */
  specs: string[];
  /** Changed files that tests depend on (steps, page objects, config): their reach is unknown. */
  support: string[];
  /** True when a change outside the test files themselves means only a full run is safe. */
  fullSuiteAdvised: boolean;
}

/** A file that is a test by itself: a Gherkin feature or a *.spec / *.test / *.e2e script. */
export function isSpecFile(file: string): boolean {
  return /\.feature$/i.test(file) || /\.(spec|test|e2e)\.[cm]?[jt]sx?$/i.test(file);
}

/**
 * Sorts a branch's changed files. Only a direct change to a test file maps
 * to a test with certainty; any other code change (step definitions, page
 * objects, helpers, config, package.json) can reach any test, so it advises
 * a full run instead of guessing which. Docs and other non-code files reach
 * no test. Exported for testing.
 */
export function classifyChanges(changed: string[]): Pick<TestImpact, 'specs' | 'support' | 'fullSuiteAdvised'> {
  const specs = changed.filter(isSpecFile);
  const support = changed.filter((f) => !isSpecFile(f) && !/\.(md|txt|png|jpe?g|gif|svg)$/i.test(f) && !/(^|\/)\.github\//.test(f));
  return { specs, support, fullSuiteAdvised: support.length > 0 };
}

async function git(args: string[], cwd: string): Promise<string> {
  const chunks: Buffer[] = [];
  const proc = supervisor.run({ command: 'git', args, cwd, timeoutMs: GIT_TIMEOUT_MS, onStdout: (c) => chunks.push(c) });
  const outcome = await proc.result;
  const sub = args[0] === '-C' ? args[2] : args[0];
  if (!isSuccess(outcome)) throw new ImpactError(`git ${sub} failed: ${describeOutcome(outcome)}`);
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * What `branch` changed since it left `base`, in the project's automation
 * repo, and which tests that touches. Uses the same shared bare repo runs
 * check out from (cloned on first use, both branches fetched), under the
 * same lock, so it never races a run's checkout. Both names must already
 * have passed `branchRefSchema`: they are embedded in refspecs.
 */
export async function testImpact(repoUrl: string, branch: string, base: string): Promise<TestImpact> {
  const bare = bareRepoDir(repoUrl);
  return withRepoLock(bare, async () => {
    fs.mkdirSync(path.dirname(bare), { recursive: true });
    if (!fs.existsSync(path.join(bare, 'HEAD'))) {
      fs.rmSync(bare, { recursive: true, force: true });
      try {
        await git(['clone', '--bare', '--', repoUrl, bare], path.dirname(bare));
      } catch (err) {
        fs.rmSync(bare, { recursive: true, force: true });
        throw err;
      }
    }
    const refs = [...new Set([base, branch])].map((b) => `+refs/heads/${b}:refs/heads/${b}`);
    await git(['-C', bare, 'fetch', '--prune', 'origin', ...refs], bare);
    const out = await git(['-C', bare, 'diff', '--name-only', `refs/heads/${base}...refs/heads/${branch}`], bare);
    const changed = out.split(/\r?\n/).filter(Boolean);
    return { base, branch, changed, ...classifyChanges(changed) };
  });
}
