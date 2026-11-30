import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { env } from '../../config/env';
import { run as runProcess, describeOutcome, isSuccess } from '../../common/process-supervisor';
import { ConflictError, NotFoundError } from '../../common/errors/app-error';
import { assertZipFits, filesUnder, ZipTooLargeError, type ZipEntry } from '../../common/zip';
import { ExecutionRun } from './execution-run.model';
import { ALLURE_RESULTS_DIRNAME } from './allure-summary';
import { getCombinedResults } from './combined-results';

/**
 * Downloads that bundle a run's kept files: everything the run kept (log, raw
 * results, report, cinema frames), and the raw results of a run and all its
 * reruns merged into one folder. Allure reads a test that appears in several
 * runs as retries of one test, so the merged folder is exactly what a merged
 * report is generated from.
 */

export const COMBINED_REPORT_DIRNAME = 'combined-report';
const GENERATE_TIMEOUT_MS = 5 * 60_000;

function checked(entries: ZipEntry[]): ZipEntry[] {
  try {
    assertZipFits(entries);
  } catch (err) {
    if (err instanceof ZipTooLargeError) throw new ConflictError(err.message, 'ARCHIVE_TOO_LARGE');
    throw err;
  }
  return entries;
}

/** Every file the run kept, under `run-<id>/`. */
export async function runArtifactEntries(id: string): Promise<ZipEntry[]> {
  const run = await ExecutionRun.findById(id).select('artifactsPath');
  if (!run?.artifactsPath || !fs.existsSync(run.artifactsPath)) {
    throw new NotFoundError('This run kept no artifacts.', 'ARTIFACTS_UNAVAILABLE');
  }
  const entries = filesUnder(run.artifactsPath, `run-${id}/`).filter((e) => !e.name.endsWith('.part'));
  if (entries.length === 0) throw new NotFoundError('This run kept no artifacts.', 'ARTIFACTS_UNAVAILABLE');
  return checked(entries);
}

/** The chain's runs (oldest result first) and the newest one, which holds the merged report. */
async function chainRuns(id: string): Promise<Array<{ id: string; artifactsPath: string }>> {
  const { runIds } = await getCombinedResults(id);
  const runs = await ExecutionRun.find({ _id: { $in: runIds } }).select('artifactsPath').lean<Array<{ _id: unknown; artifactsPath?: string | null }>>();
  const byId = new Map(runs.map((r) => [String(r._id), r.artifactsPath ?? null]));
  return runIds.flatMap((rid) => {
    const p = byId.get(rid);
    return p ? [{ id: rid, artifactsPath: p }] : [];
  });
}

/**
 * The raw results of the run and its reruns, in one `allure-results/`.
 * Allure names its files by UUID, so names do not collide across runs; if
 * one ever did, the first is kept rather than overwritten.
 */
export async function combinedResultsEntries(id: string): Promise<ZipEntry[]> {
  const seen = new Set<string>();
  const entries: ZipEntry[] = [];
  for (const r of await chainRuns(id)) {
    for (const e of filesUnder(path.join(r.artifactsPath, ALLURE_RESULTS_DIRNAME), `${ALLURE_RESULTS_DIRNAME}/`)) {
      if (seen.has(e.name)) continue;
      seen.add(e.name);
      entries.push(e);
    }
  }
  if (entries.length === 0) throw new NotFoundError('No raw results were kept for these runs.', 'RESULTS_UNAVAILABLE');
  return checked(entries);
}

/** Where the merged report for this run's chain lives (with its newest run). Null when none can. */
export async function combinedReportDir(id: string): Promise<string | null> {
  const runs = await chainRuns(id);
  const newest = runs.at(-1);
  return newest ? path.join(newest.artifactsPath, COMBINED_REPORT_DIRNAME) : null;
}

/**
 * The Allure command line to use: the project's own `allure-commandline`
 * (from the first of `nodeModulesDirs` that has it, run with this Node), else
 * the one the operator configured (ALLURE_CLI). Null when there is neither.
 * Allure itself needs Java on the hub. Exported for testing.
 */
export function allureCommand(nodeModulesDirs: string[]): { command: string; args: string[] } | null {
  for (const dir of nodeModulesDirs) {
    const bin = path.join(dir, 'allure-commandline', 'bin', 'allure');
    if (fs.existsSync(bin)) return { command: process.execPath, args: [bin] };
  }
  return env.ALLURE_CLI ? { command: env.ALLURE_CLI, args: [] } : null;
}

/**
 * Builds one run's HTML report from its kept raw results into `outDir`,
 * written beside it and swapped in whole. Never throws: a run's result does
 * not depend on its report.
 */
export async function generateRunReport(
  resultsDir: string,
  outDir: string,
  nodeModulesDirs: string[],
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const cli = allureCommand(nodeModulesDirs);
  if (!cli) return { ok: false, reason: 'the project has no allure-commandline and ALLURE_CLI is not set' };
  const part = `${outDir}.part`;
  try {
    fs.rmSync(part, { recursive: true, force: true });
    const outcome = await runProcess({
      command: cli.command,
      args: [...cli.args, 'generate', resultsDir, '-o', part, '--clean'],
      cwd: resultsDir,
      env: allureEnv(),
      timeoutMs: GENERATE_TIMEOUT_MS,
    }).result;
    if (!isSuccess(outcome) || !fs.existsSync(path.join(part, 'index.html'))) {
      fs.rmSync(part, { recursive: true, force: true });
      return { ok: false, reason: `Allure did not build it (${describeOutcome(outcome)})` };
    }
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.renameSync(part, outDir);
    return { ok: true };
  } catch (err) {
    fs.rmSync(part, { recursive: true, force: true });
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/** The environment Allure (a Java program) needs, and nothing else of the hub's. */
function allureEnv(): NodeJS.ProcessEnv {
  const keep = ['PATH', 'Path', 'JAVA_HOME', 'SystemRoot', 'ComSpec', 'TEMP', 'TMP', 'HOME', 'USERPROFILE'];
  return Object.fromEntries(keep.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
}

/**
 * Builds the merged HTML report with the Allure command line the operator
 * configured (ALLURE_CLI). Off unless configured: Allure needs Java, which the
 * hub does not otherwise require.
 */
export async function generateCombinedReport(id: string): Promise<{ dir: string }> {
  // The project's own Allure, from the cached dependencies of the chain's runs, newest first.
  const { runIds } = await getCombinedResults(id);
  const keyed = await ExecutionRun.find({ _id: { $in: runIds } })
    .select('cacheKey')
    .sort({ createdAt: -1 })
    .lean<Array<{ cacheKey?: string | null }>>();
  const cli = allureCommand(keyed.flatMap((r) => (r.cacheKey ? [path.join(env.EXECUTIONS_DIR, '.cache', r.cacheKey)] : [])));
  if (!cli) {
    throw new ConflictError(
      'No Allure command line: the project has no allure-commandline in its cached dependencies and ALLURE_CLI is not set.',
      'ALLURE_CLI_UNSET',
    );
  }
  const entries = await combinedResultsEntries(id);
  const out = await combinedReportDir(id);
  if (!out) throw new NotFoundError('No run in this chain kept artifacts.', 'ARTIFACTS_UNAVAILABLE');

  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-combined-'));
  try {
    for (const e of entries) fs.copyFileSync(e.file, path.join(staging, path.basename(e.name)));
    const proc = runProcess({
      command: cli.command,
      args: [...cli.args, 'generate', staging, '-o', `${out}.part`, '--clean'],
      cwd: staging,
      env: allureEnv(),
      timeoutMs: GENERATE_TIMEOUT_MS,
    });
    const outcome = await proc.result;
    if (!isSuccess(outcome) || !fs.existsSync(path.join(`${out}.part`, 'index.html'))) {
      fs.rmSync(`${out}.part`, { recursive: true, force: true });
      throw new ConflictError(`Allure could not build the report: ${describeOutcome(outcome)}`, 'ALLURE_FAILED');
    }
    // Swap in whole: a viewer never sees a half-written report.
    fs.rmSync(out, { recursive: true, force: true });
    fs.renameSync(`${out}.part`, out);
    return { dir: out };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}
