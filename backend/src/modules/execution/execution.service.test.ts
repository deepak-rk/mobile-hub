import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execSync } from 'child_process';
import { Types } from 'mongoose';
import { ExecutionRun } from './execution-run.model';
import { Build } from '../builds/build.model';
import { env } from '../../config/env';
import { PLATFORM_DEFAULTS, resolveProjects } from '../../config/org-config.schema';
import * as devicesService from '../devices/devices.service';
import * as deviceJobsService from '../device-jobs/device-jobs.service';
import * as activityService from '../activity/activity.service';
import {
  triggerExecutionRun,
  triggerVariantGroup,
  cancelExecutionRun,
  recoverOrphanedRuns,
  sweepFinishedWorkspaces,
  computeCacheKey,
  getActiveRunCountForMachine,
  listExecutionRuns,
  getQueuePosition,
  dispatchQueuedRuns,
  setStatus,
  hasRunningProcess,
  isStaleRegistryError,
  ranZeroTests,
  moveIntoCache,
  isCompleteCache,
  CACHE_COMPLETE_MARKER,
  sweepStaleCacheSnapshots,
  copyDirCancellable,
  OFFLINE_FAIL_FAST_MS,
  TriggerExecutionInput,
  resyncExecutionRun,
  acquirePrepSlot,
  releasePrepSlot,
  prepSlotsInUse,
} from './execution.service';

/**
 * The one property this module exists for: the device lock is released in
 * every terminal path — success, failure, AND cancellation (backend/CLAUDE.md's
 * process-cleanup gotcha). Orchestration runs in the background
 * (`void runExecution(...)`), so each test waits on `releaseLock` actually
 * being called rather than a fixed delay — deterministic regardless of how
 * fast the spawned process happens to exit.
 *
 * Real `node -e` child processes are used (matching the sibling E2E suite's
 * proven pattern) rather than mocking `child_process.spawn` — the thing being
 * tested is what happens around a real process's exit, so faking the process
 * would test nothing. No database is used: Mongoose calls are stubbed.
 */
let tmpDir: string;
let origExecDir: string;
let artifactsDir: string;
let origArtifactsDir: string;

function fakeRunDoc(overrides: Partial<Record<string, unknown>> = {}) {
  const doc: Record<string, unknown> = {
    id: 'run-1',
    status: 'queued',
    stages: [
      { name: 'pulling', status: 'skipped' },
      { name: 'restoring_cache', status: 'skipped' },
      { name: 'installing', status: 'skipped' },
      { name: 'execute', status: 'pending' },
    ],
    workspacePath: path.join(tmpDir, 'run-1'),
    // Mirrors the real split: the log lives under the artifacts root, NOT
    // inside the workspace, which is deleted when the run ends.
    artifactsPath: path.join(artifactsDir, 'run-1'),
    logPath: path.join(artifactsDir, 'run-1', 'run.log'),
    deviceUdid: 'd1',
    // Required on the real model, and load-bearing: every device/lock call
    // this module makes scopes by it, since the same udid can exist on two
    // hosts (device.model.ts's compound unique index exists for exactly that).
    machineId: 'host-1',
    triggeredBy: 'user-1',
    ...overrides,
  };
  doc._id = doc.id;
  (doc as { save: () => Promise<void> }).save = vi.fn().mockResolvedValue(undefined);
  (doc as { unmarkModified: () => void }).unmarkModified = vi.fn();
  fakeDocs.set(doc.id as string, doc);
  return doc;
}

/**
 * Status transitions are conditional `updateOne`s (`{_id, status: ...}`), so
 * the stub *evaluates the filter* against the fake doc rather than always
 * reporting success — otherwise a test could never observe a write being
 * refused, which is the behaviour those writes exist for.
 */
const fakeDocs = new Map<string, Record<string, unknown>>();
function matchesStatus(actual: unknown, cond: unknown): boolean {
  if (cond === undefined) return true;
  if (typeof cond === 'string') return actual === cond;
  const { $nin, $ne } = cond as { $nin?: unknown[]; $ne?: unknown };
  if ($nin) return !$nin.includes(actual);
  if ($ne !== undefined) return actual !== $ne;
  return true;
}
function stubConditionalUpdates() {
  return vi.spyOn(ExecutionRun, 'updateOne').mockImplementation(((filter: { _id: string; status?: unknown }, update: { $set: Record<string, unknown> }) => {
    const doc = fakeDocs.get(filter._id);
    if (!doc || !matchesStatus(doc.status, filter.status)) return Promise.resolve({ matchedCount: 0, modifiedCount: 0 });
    Object.assign(doc, update.$set);
    return Promise.resolve({ matchedCount: 1, modifiedCount: 1 });
  }) as never);
}

function waitForReleaseLock() {
  let released!: () => void;
  const promise = new Promise<void>((resolve) => {
    released = resolve;
  });
  vi.spyOn(devicesService, 'releaseLock').mockImplementation(async () => {
    // A macrotask later: the run releases the device before it removes the
    // workspace, and callers assert on the state after both.
    setTimeout(released, 0);
    return null;
  });
  return promise;
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-exec-test-'));
  // Deliberately a sibling of the workspace root, not a child — the whole
  // point of the split is that wiping one cannot touch the other.
  artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-exec-artifacts-'));
  origExecDir = env.EXECUTIONS_DIR;
  origArtifactsDir = env.EXECUTION_ARTIFACTS_DIR;
  env.EXECUTIONS_DIR = tmpDir;
  env.EXECUTION_ARTIFACTS_DIR = artifactsDir;

  // triggerExecutionRun looks for an identical in-flight run first; none by
  // default. Same never-settling-query reason as the device stub below.
  vi.spyOn(ExecutionRun, 'findOne').mockReturnValue({ select: () => Promise.resolve(null) } as never);

  // triggerExecutionRun reads the device to snapshot its platform/model onto
  // the run. Stubbed for every test, not just the ones that care: an unmocked
  // Mongoose query against no database never settles, so leaving it real turns
  // an unrelated assertion into a 5s timeout with nothing to diagnose. Same
  // trap as builds.service.test.ts's claim upsert.
  vi.spyOn(devicesService, 'getDevice').mockResolvedValue({
    udid: 'd1',
    platform: 'android',
    model: 'Pixel 7',
    name: 'Lab phone',
  } as never);
  fakeDocs.clear();
  stubConditionalUpdates();
});

/**
 * The log write stream's fd can still be closing when cleanup runs (its
 * `.end()` in runExecution's finally block is async) — Windows won't remove a
 * directory while a file inside it has an open handle. `rmSync` has no retry
 * option, so retry rather than race it once.
 *
 * Now used for the artifacts root too, not just the workspace: that root holds
 * `run.log`, i.e. it is *more* exposed to this race than the workspace ever was.
 */
async function rmWithRetry(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

afterEach(async () => {
  env.EXECUTIONS_DIR = origExecDir;
  env.EXECUTION_ARTIFACTS_DIR = origArtifactsDir;
  await rmWithRetry(artifactsDir);
  await rmWithRetry(tmpDir);
  vi.restoreAllMocks();
});

const baseInput = {
  machineId: 'host-1',
  deviceUdid: 'd1',
  project: 'p',
  branch: 'main',
  suite: 'smoke',
  triggeredBy: 'user-1',
};

describe('dependency-install slots (EXECUTION_PREP_CONCURRENCY)', () => {
  let origLimit: number;
  beforeEach(() => {
    origLimit = env.EXECUTION_PREP_CONCURRENCY;
    env.EXECUTION_PREP_CONCURRENCY = 2;
  });
  afterEach(() => {
    while (prepSlotsInUse() > 0) releasePrepSlot();
    env.EXECUTION_PREP_CONCURRENCY = origLimit;
  });

  it('lets the limit through, holds the next until a slot frees, and says why', async () => {
    expect(await acquirePrepSlot(() => false)).toBe(true);
    expect(await acquirePrepSlot(() => false)).toBe(true);

    const lines: string[] = [];
    let third = false;
    const waiting = acquirePrepSlot(() => false, (l) => lines.push(l)).then((ok) => (third = ok));
    await new Promise((r) => setTimeout(r, 50));
    expect(third).toBe(false);
    expect(lines.join('')).toMatch(/2 of 2 in use/);

    releasePrepSlot();
    await waiting;
    expect(third).toBe(true);
    expect(prepSlotsInUse()).toBe(2);
  });

  it('gives up without taking a slot when the run is cancelled while waiting', async () => {
    await acquirePrepSlot(() => false);
    await acquirePrepSlot(() => false);
    let cancelled = false;
    const waiting = acquirePrepSlot(() => cancelled);
    cancelled = true;
    expect(await waiting).toBe(false);
    expect(prepSlotsInUse()).toBe(2);
  });
});

describe('triggerExecutionRun: project platforms and variants', () => {
  const projects = resolveProjects(
    {
      iosOnly: { platforms: ['ios'] },
      branded: { variants: ['alpha', 'beta'] },
      plain: {},
    },
    PLATFORM_DEFAULTS.automation,
  );
  const runCmd = { command: 'node', args: ['-e', 'process.exit(0)'] };

  function trigger(project: keyof typeof projects, variant?: string) {
    return triggerExecutionRun(
      { ...baseInput, project, variant, run: runCmd },
      projects[project].automation,
      undefined,
      projects[project],
    );
  }

  it('rejects a device on a platform the project does not declare, before creating a run', async () => {
    const create = vi.spyOn(ExecutionRun, 'create');
    // The shared getDevice stub returns an Android device.
    await expect(trigger('iosOnly')).rejects.toMatchObject({ code: 'PLATFORM_NOT_SUPPORTED', statusCode: 400 });
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['branded', undefined, 'VARIANT_REQUIRED'],
    ['branded', 'gamma', 'VARIANT_UNKNOWN'],
    ['plain', 'alpha', 'VARIANT_NOT_DECLARED'],
  ] as const)('%s with variant %s is a 400 %s', async (project, variant, code) => {
    const create = vi.spyOn(ExecutionRun, 'create');
    await expect(trigger(project, variant)).rejects.toMatchObject({ code, statusCode: 400 });
    expect(create).not.toHaveBeenCalled();
  });

  it('stores the declared spelling of a variant named another way', async () => {
    const create = vi.spyOn(ExecutionRun, 'create').mockResolvedValue(fakeRunDoc() as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    await trigger('branded', ' ALPHA ');
    expect((create.mock.calls[0][0] as { variant: string }).variant).toBe('alpha');
  });

  it("refuses a build made for another variant; a build for every variant runs any", async () => {
    const create = vi.spyOn(ExecutionRun, 'create').mockResolvedValue(fakeRunDoc() as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    const buildId = new Types.ObjectId().toString();
    const findBuild = vi.spyOn(Build, 'findById');
    const withBuild = (variant: string) =>
      triggerExecutionRun({ ...baseInput, project: 'branded', variant, buildId, run: runCmd, allowDuplicate: true }, projects.branded.automation, undefined, projects.branded);

    findBuild.mockResolvedValue({ version: '1.2.0', variant: 'beta' } as never);
    await expect(withBuild('alpha')).rejects.toMatchObject({ code: 'VARIANT_BUILD_MISMATCH', statusCode: 400 });
    expect(create).not.toHaveBeenCalled();
    await withBuild('Beta'); // same variant, another spelling
    findBuild.mockResolvedValue({ version: '1.2.0', variant: null } as never);
    await withBuild('alpha');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('starts one run per variant under one group id, in the declared spellings', async () => {
    const create = vi.spyOn(ExecutionRun, 'create').mockImplementation((async (doc: unknown) => fakeRunDoc(doc as never)) as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    const res = await triggerVariantGroup({ ...baseInput, project: 'branded', run: runCmd }, ['ALPHA', 'beta', 'alpha'], projects.branded.automation, undefined, projects.branded);
    const docs = create.mock.calls.map((c) => c[0] as { variant: string; groupId: string });
    expect(docs.map((d) => d.variant)).toEqual(['alpha', 'beta']);
    expect(new Set(docs.map((d) => d.groupId))).toEqual(new Set([res.groupId]));
    expect(res.runs).toHaveLength(2);
    expect(res.failed).toEqual([]);
  });

  it('starts nothing when any variant is unknown; reports a run that could not start and keeps the rest', async () => {
    const create = vi.spyOn(ExecutionRun, 'create');
    await expect(
      triggerVariantGroup({ ...baseInput, project: 'branded', run: runCmd }, ['alpha', 'gamma'], projects.branded.automation, undefined, projects.branded),
    ).rejects.toMatchObject({ code: 'VARIANT_UNKNOWN' });
    expect(create).not.toHaveBeenCalled();

    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    create
      .mockImplementationOnce((async (doc: unknown) => fakeRunDoc(doc as never)) as never)
      .mockRejectedValueOnce(Object.assign(new Error('disk full'), { code: 'BOOM' }));
    const res = await triggerVariantGroup({ ...baseInput, project: 'branded', run: runCmd }, ['alpha', 'beta'], projects.branded.automation, undefined, projects.branded);
    expect(res.runs).toHaveLength(1);
    expect(res.failed).toEqual([{ variant: 'beta', code: 'BOOM', message: 'disk full' }]);
  });

  it('records the hub as the executor', async () => {
    const create = vi.spyOn(ExecutionRun, 'create').mockResolvedValue(fakeRunDoc() as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    await trigger('plain');
    expect((create.mock.calls[0][0] as { executor: unknown }).executor).toEqual({
      kind: 'hub',
      machineId: env.HUB_MACHINE_ID,
    });
  });

  it('records where the run came from: manual by default, rerun from `rerun`, schedule with its id', async () => {
    const create = vi.spyOn(ExecutionRun, 'create').mockResolvedValue(fakeRunDoc() as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    const base = { ...baseInput, project: 'plain', run: runCmd };
    await triggerExecutionRun(base, projects.plain.automation, undefined, projects.plain);
    await triggerExecutionRun(
      { ...base, rerun: { of: new Types.ObjectId().toString(), scope: 'all', tests: [], comment: null } },
      projects.plain.automation,
      undefined,
      projects.plain,
    );
    await triggerExecutionRun({ ...base, source: 'schedule', scheduleId: 's1', allowDuplicate: true }, projects.plain.automation, undefined, projects.plain);
    const sources = create.mock.calls.map((c) => {
      const doc = c[0] as { source: string; scheduleId: string | null };
      return [doc.source, doc.scheduleId];
    });
    expect(sources).toEqual([
      ['manual', null],
      ['rerun', null],
      ['schedule', 's1'],
    ]);
  });

  it('stores a declared variant on the run', async () => {
    const create = vi.spyOn(ExecutionRun, 'create').mockResolvedValue(fakeRunDoc() as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    await trigger('branded', 'beta');
    expect((create.mock.calls[0][0] as { variant: string | null }).variant).toBe('beta');
  });
});

describe('triggerExecutionRun', () => {
  it('refuses an identical run already in flight, naming it, unless allowDuplicate', async () => {
    const findOne = vi
      .spyOn(ExecutionRun, 'findOne')
      .mockReturnValue({ select: () => Promise.resolve({ _id: 'existing-run' }) } as never);
    const create = vi.spyOn(ExecutionRun, 'create').mockResolvedValue(fakeRunDoc() as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    const input = {
      machineId: 'm1',
      deviceUdid: 'd1',
      project: 'p',
      branch: 'main',
      suite: '@smoke',
      triggeredBy: 'u1',
      run: { command: 'echo', args: [] },
    };

    await expect(triggerExecutionRun(input)).rejects.toMatchObject({ code: 'DUPLICATE_RUN', statusCode: 409 });
    await expect(triggerExecutionRun(input)).rejects.toThrow(/existing-run/);
    expect(create).not.toHaveBeenCalled();
    const query = findOne.mock.calls[0][0] as Record<string, unknown>;
    expect(query).toMatchObject({ deviceUdid: 'd1', suite: '@smoke', branch: 'main', 'rerun.scope': { $ne: 'failed' } });

    await triggerExecutionRun({ ...input, allowDuplicate: true });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('treats a failed-only rerun of other tests as a different run', async () => {
    const findOne = vi.spyOn(ExecutionRun, 'findOne').mockReturnValue({ select: () => Promise.resolve(null) } as never);
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(fakeRunDoc() as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    await triggerExecutionRun({
      machineId: 'm1',
      deviceUdid: 'd1',
      project: 'p',
      branch: 'main',
      suite: '@smoke',
      triggeredBy: 'u1',
      run: { command: 'echo', args: [] },
      rerun: { of: 'r0', scope: 'failed', tests: ['t1', 't2'], comment: null },
    });
    expect(findOne.mock.calls[0][0]).toMatchObject({
      'rerun.scope': 'failed',
      'rerun.tests': { $all: ['t1', 't2'], $size: 2 },
    });
  });

  it('leaves the run queued and never starts orchestration if the lock is unavailable', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);
    const releaseLock = vi.spyOn(devicesService, 'releaseLock');

    const run = await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(0)'] } });

    expect(run.status).toBe('queued');
    expect(releaseLock).not.toHaveBeenCalled(); // never acquired, so nothing to release
  });

  it('persists the resolved setup/run commands on the run, for dispatchQueuedRuns to use later', async () => {
    const doc = fakeRunDoc();
    const create = vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);

    await triggerExecutionRun({
      ...baseInput,
      setup: { command: 'npm', args: ['ci'] },
      run: { command: 'npx', args: ['wdio'] },
    });

    const passed = create.mock.calls[0][0] as { commands: { setup: unknown; run: unknown } };
    expect(passed.commands).toEqual({ setup: { command: 'npm', args: ['ci'] }, run: { command: 'npx', args: ['wdio'] } });
  });

  it('marks pulling/restoring_cache as not-implemented, distinct from installing being genuinely skipped', async () => {
    // installing is 'skipped' with no error when the caller simply didn't
    // supply a setup command — that's a real, intentional skip. pulling and
    // restoring_cache are 'skipped' for every run because the feature does
    // not exist yet, which is a different claim and must not read the same
    // way, or a caller could believe a repo was pulled when nothing happened.
    const doc = fakeRunDoc();
    const create = vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    const released = waitForReleaseLock();

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(0)'] } });
    await released;

    const passedStages = (create.mock.calls[0][0] as { stages: { name: string; status: string; error?: string }[] })
      .stages;
    const pulling = passedStages.find((s) => s.name === 'pulling');
    const restoringCache = passedStages.find((s) => s.name === 'restoring_cache');
    const installing = passedStages.find((s) => s.name === 'installing');

    expect(pulling?.status).toBe('skipped');
    expect(pulling?.error).toMatch(/not implemented/i);
    expect(restoringCache?.status).toBe('skipped');
    expect(restoringCache?.error).toMatch(/not implemented/i);
    // No setup command was supplied in this input, so installing's skip is
    // the genuinely-optional kind — no error attached.
    expect(installing?.status).toBe('skipped');
    expect(installing?.error).toBeUndefined();
  });

  it('releases the lock after a passing run', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    const released = waitForReleaseLock();

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(0)'] } });
    await released;

    expect(doc.status).toBe('passed');
    expect(doc.endedAt).toBeInstanceOf(Date);
  });

  it('gives cleanup its own stage, after the suite, ending done on a failed run too', async () => {
    for (const exit of [0, 1]) {
      const doc = fakeRunDoc({
        stages: [
          { name: 'pulling', status: 'skipped' },
          { name: 'restoring_cache', status: 'skipped' },
          { name: 'installing', status: 'skipped' },
          { name: 'execute', status: 'pending' },
          { name: 'collecting', status: 'pending' },
        ],
      });
      vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
      vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
      const released = waitForReleaseLock();
      await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', `process.exit(${exit})`] } });
      await released;

      const stages = doc.stages as { name: string; status: string; startedAt?: Date; endedAt?: Date }[];
      const execute = stages.find((st) => st.name === 'execute')!;
      const collecting = stages.find((st) => st.name === 'collecting')!;
      // releaseLock resolves just before the stage is marked done: wait for it, not for a fixed time.
      await vi.waitFor(() => expect(collecting.status).toBe('done'), { timeout: 5000 });
      expect(collecting.startedAt!.getTime()).toBeGreaterThanOrEqual(execute.endedAt!.getTime());
    }
  });

  it('classes a failed dependency install, and a runner that cannot start', async () => {
    const cases: [Partial<TriggerExecutionInput>, string][] = [
      [
        { setup: { command: 'node', args: ['-e', 'process.exit(3)'] }, run: { command: 'node', args: ['-e', '0'] } },
        'dependency_install_failed',
      ],
      [{ run: { command: 'mh-no-such-binary-xyz', args: [] } }, 'unknown'],
    ];
    for (const [input, expected] of cases) {
      const doc = fakeRunDoc();
      vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
      vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
      const released = waitForReleaseLock();
      await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: [] }, ...input });
      await released;
      expect(doc.status).toBe('failed');
      expect(doc.errorClass).toBe(expected);
    }
  });

  it('retries a dependency install once when npm answers ETARGET, and never for any other failure', async () => {
    const marker = path.join(tmpDir, `etarget-${Date.now()}`);
    // Fails with npm's ETARGET the first time, succeeds the second.
    const flaky = `const fs=require('fs');const f=${JSON.stringify(marker)};if(!fs.existsSync(f)){fs.writeFileSync(f,'');console.error('npm ERR! code ETARGET');process.exit(1)}`;
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    let released = waitForReleaseLock();
    await triggerExecutionRun({ ...baseInput, setup: { command: 'node', args: ['-e', flaky] }, run: { command: 'node', args: ['-e', '0'] } });
    await released;
    expect(doc.status).toBe('passed');
    expect(fs.readFileSync(doc.logPath as string, 'utf8')).toContain('retrying once');

    // A plain failure is not retried: it fails at once with the install class.
    const counter = path.join(tmpDir, `count-${Date.now()}`);
    const failing = `const fs=require('fs');fs.appendFileSync(${JSON.stringify(counter)},'x');console.error('npm ERR! code E404');process.exit(1)`;
    const doc2 = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc2 as never);
    released = waitForReleaseLock();
    await triggerExecutionRun({ ...baseInput, setup: { command: 'node', args: ['-e', failing] }, run: { command: 'node', args: ['-e', '0'] } });
    await released;
    expect(doc2.errorClass).toBe('dependency_install_failed');
    expect(fs.readFileSync(counter, 'utf8')).toBe('x');
  });

  it('recognises npm stale-registry errors only', () => {
    expect(isStaleRegistryError('npm ERR! code ETARGET\nnpm ERR! notarget No matching version found for x@1.2.3')).toBe(true);
    expect(isStaleRegistryError('npm ERR! code E404')).toBe(false);
  });

  it('classes any cancel as cancelled', async () => {
    const doc = fakeRunDoc();
    fakeDocs.set(doc._id as string, doc as never);
    expect(await setStatus(doc as never, 'cancelled')).toBe(true);
    expect(doc.errorClass).toBe('cancelled');
  });

  it('releases the lock after a failing run (nonzero exit)', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    const released = waitForReleaseLock();

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(1)'] } });
    await released;

    expect(doc.status).toBe('failed');
    expect(doc.errorClass).toBe('test_assertion');
    const execStage = (doc.stages as { name: string; status: string; error?: string }[]).find(
      (s) => s.name === 'execute',
    );
    expect(execStage?.status).toBe('error');
    expect(execStage?.error).toContain('1');
  });

  it('counts a failure as the device\'s when an Android system dialog covered the app', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    // Clear before the suite, covered after it.
    vi.spyOn(deviceJobsService, 'systemDialogOnScreen').mockResolvedValueOnce(null).mockResolvedValueOnce("system isn't responding");
    const released = waitForReleaseLock();

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(1)'] } });
    await released;

    expect(doc).toMatchObject({ status: 'failed', failureKind: 'infra', errorClass: 'device_blocked' });
  });

  it('does not run the suite when a system dialog already covers the screen', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    vi.spyOn(deviceJobsService, 'systemDialogOnScreen').mockResolvedValue('com.example has stopped');
    const marker = path.join(tmpDir, 'suite-ran');
    const released = waitForReleaseLock();

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, '')`] } });
    await released;

    expect(fs.existsSync(marker)).toBe(false);
    expect(doc).toMatchObject({ status: 'failed', failureKind: 'infra', errorClass: 'device_blocked' });
    const execStage = (doc.stages as { name: string; error?: string }[]).find((st) => st.name === 'execute');
    expect(execStage?.error).toContain('com.example has stopped');
  });

  it('releases the lock when a run is cancelled mid-flight', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue(doc as never);
    const released = waitForReleaseLock();

    await triggerExecutionRun({
      ...baseInput,
      run: { command: 'node', args: ['-e', 'setTimeout(() => process.exit(0), 5000)'] },
    });
    // Wait until the child process is actually running before killing it.
    await vi.waitFor(() => expect(hasRunningProcess('run-1')).toBe(true), { timeout: 10_000 });
    doc.status = 'running';
    await cancelExecutionRun('run-1');
    await released;

    expect(doc.status).toBe('cancelled');
    // Spawning a real process can take seconds on a loaded runner.
  }, 30_000);
});

describe('resyncExecutionRun', () => {
  function keptResults(doc: Record<string, unknown>, statuses: string[]) {
    const dir = path.join(doc.artifactsPath as string, 'allure-results');
    fs.mkdirSync(dir, { recursive: true });
    statuses.forEach((status, i) =>
      fs.writeFileSync(path.join(dir, `k${i}-result.json`), JSON.stringify({ uuid: `k${i}`, name: `t${i}`, status })),
    );
  }

  it('rebuilds the summary of a finished run from its kept results, leaving status alone', async () => {
    const doc = fakeRunDoc({ _id: 'run-1', status: 'failed', failureKind: 'test' });
    keptResults(doc, ['passed', 'broken']);
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue(doc as never);
    const update = vi.spyOn(ExecutionRun, 'updateOne').mockResolvedValue({} as never);

    const result = await resyncExecutionRun('run-1');

    expect(result.resynced).toBe(true);
    const set = (update.mock.calls[0] as unknown[])[1] as { $set: Record<string, unknown> };
    const fields = set.$set;
    expect(Object.keys(fields)).toEqual(['testSummary']);
    expect(fields.testSummary).toMatchObject({ total: 2, passed: 1, broken: 1 });
    expect(doc.status).toBe('failed');
  });

  it('refuses a run still in flight, and reports absent results without failing', async () => {
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValueOnce(fakeRunDoc({ status: 'running' }) as never);
    await expect(resyncExecutionRun('run-1')).rejects.toMatchObject({ code: 'RUN_IN_FLIGHT', statusCode: 409 });

    vi.spyOn(ExecutionRun, 'findById').mockResolvedValueOnce(fakeRunDoc({ status: 'passed' }) as never);
    const update = vi.spyOn(ExecutionRun, 'updateOne');
    expect((await resyncExecutionRun('run-1')).resynced).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('recoverOrphanedRuns', () => {
  it('marks a mid-flight run failed, its running stage errored, and releases the lock', async () => {
    const orphan = fakeRunDoc({
      status: 'running',
      stages: [
        { name: 'pulling', status: 'skipped' },
        { name: 'restoring_cache', status: 'skipped' },
        { name: 'installing', status: 'done' },
        { name: 'execute', status: 'running' },
      ],
    });
    vi.spyOn(ExecutionRun, 'find').mockResolvedValue([orphan] as never);
    const releaseLock = vi.spyOn(devicesService, 'releaseLock').mockResolvedValue(null);

    const count = await recoverOrphanedRuns();

    expect(count).toBe(1);
    expect(orphan.status).toBe('failed');
    expect(orphan.errorClass).toBe('hub_restarted');
    const execStage = (orphan.stages as { name: string; status: string; error?: string }[]).find(
      (s) => s.name === 'execute',
    );
    expect(execStage?.status).toBe('error');
    expect(execStage?.error).toBe('Backend restarted mid-run');
    // machineId is passed through: releasing by udid alone could release a
    // same-udid device on a different host (see fakeRunDoc's own note).
    expect(releaseLock).toHaveBeenCalledWith('d1', 'user-1', true, 'host-1');
  });

  /** Writes Allure result files where a runner leaves them in a cloned checkout. */
  function writeResults(workspacePath: string, statuses: string[]) {
    const dir = path.join(workspacePath, 'repo', 'allure-results');
    fs.mkdirSync(dir, { recursive: true });
    statuses.forEach((status, i) => {
      fs.writeFileSync(
        path.join(dir, `r${i}-result.json`),
        JSON.stringify({ uuid: `r${i}`, historyId: `h${i}`, name: `test ${i}`, status }),
      );
    });
  }

  const midExecute = () =>
    fakeRunDoc({
      status: 'running',
      stages: [
        { name: 'pulling', status: 'done' },
        { name: 'restoring_cache', status: 'done' },
        { name: 'installing', status: 'done' },
        { name: 'execute', status: 'running' },
      ],
    });

  it('keeps tests that had already failed as a test failure, with their results', async () => {
    const orphan = midExecute();
    writeResults(orphan.workspacePath as string, ['passed', 'failed', 'passed']);
    vi.spyOn(ExecutionRun, 'find').mockResolvedValue([orphan] as never);
    vi.spyOn(devicesService, 'releaseLock').mockResolvedValue(null);

    await recoverOrphanedRuns();

    expect(orphan).toMatchObject({ status: 'failed', failureKind: 'test', errorClass: 'test_assertion' });
    expect(orphan.testSummary).toMatchObject({ total: 3, passed: 2, failed: 1 });
    // Durable copy made before the workspace sweep can delete it.
    expect(fs.existsSync(path.join(orphan.artifactsPath as string, 'allure-results', 'r1-result.json'))).toBe(true);
    const execStage = (orphan.stages as { name: string; error?: string }[]).find((s) => s.name === 'execute');
    expect(execStage?.error).toMatch(/results recovered for 3 test\(s\), 1 failed/);
  });

  it('never calls a restarted run passed, even when every recovered test passed', async () => {
    const orphan = midExecute();
    writeResults(orphan.workspacePath as string, ['passed', 'passed']);
    vi.spyOn(ExecutionRun, 'find').mockResolvedValue([orphan] as never);
    vi.spyOn(devicesService, 'releaseLock').mockResolvedValue(null);

    await recoverOrphanedRuns();

    expect(orphan).toMatchObject({ status: 'failed', failureKind: 'infra', errorClass: 'hub_restarted' });
    expect(orphan.testSummary).toMatchObject({ total: 2, passed: 2 });
  });

  it('does nothing when no run is mid-flight', async () => {
    vi.spyOn(ExecutionRun, 'find').mockResolvedValue([] as never);
    const releaseLock = vi.spyOn(devicesService, 'releaseLock');

    expect(await recoverOrphanedRuns()).toBe(0);
    expect(releaseLock).not.toHaveBeenCalled();
  });
});

describe('pulling / restoring_cache with a real automation.repoUrl configured', () => {
  function initGitRepo(dir: string): void {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo-app' }));
    execSync('git init -q -b main', { cwd: dir });
    execSync('git config user.email test@example.com', { cwd: dir });
    execSync('git config user.name Test', { cwd: dir });
    execSync('git add -A', { cwd: dir });
    execSync('git commit -q -m init', { cwd: dir });
  }

  it('clones a real repo, then reuses the node_modules cache on a second run with the same lockfile hash', async () => {
    const repoSource = path.join(tmpDir, 'source-repo');
    initGitRepo(repoSource);
    const automation = { ...PLATFORM_DEFAULTS.automation, repoUrl: repoSource };

    // --- Run 1: no cache exists yet ---
    const doc1 = fakeRunDoc({ id: 'run-1', workspacePath: path.join(tmpDir, 'run-1'), artifactsPath: path.join(artifactsDir, 'run-1'), logPath: path.join(artifactsDir, 'run-1', 'run.log') });
    vi.spyOn(ExecutionRun, 'create').mockResolvedValueOnce(doc1 as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    let released = waitForReleaseLock();

    await triggerExecutionRun(
      {
        ...baseInput,
        // 'installing' stands in for a real `npm ci` here — it just drops a
        // marker file into node_modules so the cache-save path has something
        // real to persist, without this test depending on network access.
        setup: { command: 'node', args: ['-e', "const fs = require('fs'); fs.mkdirSync('node_modules/@wdio/cli', { recursive: true }); fs.writeFileSync('node_modules/@wdio/cli/index.js', ''); fs.writeFileSync('node_modules/marker.txt', 'hit')"] },
        run: { command: 'node', args: ['-e', 'process.exit(0)'] },
      },
      automation,
    );
    await released;

    expect(doc1.status).toBe('passed');
    const pulling1 = (doc1.stages as { name: string; status: string }[]).find((s) => s.name === 'pulling');
    const cache1 = (doc1.stages as { name: string; status: string }[]).find((s) => s.name === 'restoring_cache');
    expect(pulling1?.status).toBe('done');
    expect(cache1?.status).toBe('done');
    expect(doc1.cacheKey).toMatch(/^[a-f0-9]{64}$/); // sha256 of package.json — a real hash was computed
    // The workspace is deleted when a run ends (it holds a full clone plus a
    // copied node_modules), so the clone is gone by now — but the *log* must
    // survive, because it lives under artifactsPath outside that tree. This
    // pair is the whole point of separating the two directories: before the
    // split, "clean up the workspace" and "serve a finished run's log" could
    // not both be true.
    expect(fs.existsSync(path.join(tmpDir, 'run-1', 'repo', 'package.json'))).toBe(false);
    expect(fs.existsSync(doc1.logPath as string)).toBe(true);
    // The clone really did happen — the cache it populated proves it, since a
    // cache entry can only exist if a real repo was checked out and installed.
    expect(fs.existsSync(path.join(tmpDir, '.cache', doc1.cacheKey as string, 'marker.txt'))).toBe(true);

    // --- Run 2: same repoUrl/branch => same lockfile hash => should hit the cache run 1 saved ---
    const doc2 = fakeRunDoc({ id: 'run-2', workspacePath: path.join(tmpDir, 'run-2'), artifactsPath: path.join(artifactsDir, 'run-2'), logPath: path.join(artifactsDir, 'run-2', 'run.log') });
    vi.spyOn(ExecutionRun, 'create').mockResolvedValueOnce(doc2 as never);
    released = waitForReleaseLock();

    await triggerExecutionRun(
      { ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(0)'] } }, // no setup this time
      automation,
    );
    await released;

    expect(doc2.status).toBe('passed');
    // Restored from run 1's cache, not created by a setup step (none was
    // given). Asserted from the run's own durable log rather than the
    // workspace, which no longer exists by the time the run ends — and this
    // doubles as proof that the log genuinely survives workspace cleanup,
    // which is what makes serving a finished run's output possible at all.
    const run2Log = fs.readFileSync(doc2.logPath as string, 'utf8');
    expect(run2Log).toContain(`cache hit (${doc1.cacheKey as string})`);
    // Moved back when run 2 ended, not lost with its workspace.
    expect(fs.existsSync(path.join(tmpDir, '.cache', doc1.cacheKey as string, 'marker.txt'))).toBe(true);

    // --- Run 3: `npm ci` on an exact hit is skipped (it would fail here: no lockfile, no network) ---
    const doc3 = fakeRunDoc({ id: 'run-3', workspacePath: path.join(tmpDir, 'run-3'), artifactsPath: path.join(artifactsDir, 'run-3'), logPath: path.join(artifactsDir, 'run-3', 'run.log') });
    vi.spyOn(ExecutionRun, 'create').mockResolvedValueOnce(doc3 as never);
    released = waitForReleaseLock();
    await triggerExecutionRun(
      {
        ...baseInput,
        setup: { command: 'npm', args: ['ci'] },
        run: { command: 'node', args: ['-e', "process.exit(require('fs').existsSync('node_modules/marker.txt') ? 0 : 1)"] },
      },
      automation,
    );
    await released;
    expect(doc3.status).toBe('passed');
    expect((doc3.stages as { name: string; status: string }[]).find((s) => s.name === 'installing')?.status).toBe('skipped');
    expect(fs.existsSync(path.join(tmpDir, '.cache', doc1.cacheKey as string, 'marker.txt'))).toBe(true);
  }, 30_000); // three real runs, each cloning and spawning node

  it('leaves the not-implemented stub in place when automation.repoUrl is unset', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    const released = waitForReleaseLock();

    // No second argument — matches every real call site before this feature existed.
    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(0)'] } });
    await released;

    expect(doc.status).toBe('passed');
    expect(fs.existsSync(path.join(tmpDir, 'run-1', 'repo'))).toBe(false);
  });
});

/**
 * Direct unit tests for the formula itself — the integration test above only
 * ever asserts "a sha256-shaped string came out", never that the *inputs*
 * that are supposed to matter actually change it. That gap is exactly how
 * the previous lockfile-only formula (a confirmed collision source per
 * `docs/modules/execution.md`) went unnoticed: a lockfile regenerated with
 * identical content after a meaningful `package.json` change produced the
 * same key both before and after, and nothing here would have caught it.
 */
describe('computeCacheKey', () => {
  let repoDir: string;

  beforeEach(() => {
    repoDir = path.join(tmpDir, 'repo');
    fs.mkdirSync(repoDir, { recursive: true });
  });

  function writeManifest(content: string) {
    fs.writeFileSync(path.join(repoDir, 'package.json'), content);
  }

  it('returns null when the repo has no package.json', () => {
    expect(computeCacheKey(repoDir)).toBeNull();
  });

  it('returns a stable sha256 hex digest for the same inputs', () => {
    writeManifest('{"name":"demo"}');
    const key1 = computeCacheKey(repoDir, 'linux', 'v20.0.0');
    const key2 = computeCacheKey(repoDir, 'linux', 'v20.0.0');
    expect(key1).toMatch(/^[a-f0-9]{64}$/);
    expect(key1).toBe(key2);
  });

  it('changes when package.json changes, even with an identical lockfile — the exact regression this formula exists to fix', () => {
    writeManifest('{"name":"demo","scripts":{"build":"a"}}');
    fs.writeFileSync(path.join(repoDir, 'package-lock.json'), '{"lockfileVersion":3}');
    const before = computeCacheKey(repoDir, 'linux', 'v20.0.0');

    // Lockfile untouched, only package.json changes (a moved dependency, a
    // changed script) — the old lockfile-only formula would have kept
    // serving the stale cache here.
    writeManifest('{"name":"demo","scripts":{"build":"b"}}');
    const after = computeCacheKey(repoDir, 'linux', 'v20.0.0');

    expect(after).not.toBe(before);
  });

  it('changes when the platform changes', () => {
    writeManifest('{"name":"demo"}');
    const linux = computeCacheKey(repoDir, 'linux', 'v20.0.0');
    const win32 = computeCacheKey(repoDir, 'win32', 'v20.0.0');
    expect(linux).not.toBe(win32);
  });

  it('changes when the Node version changes — a native addon compiled for one Node ABI is not safe to restore under another', () => {
    writeManifest('{"name":"demo"}');
    const v20 = computeCacheKey(repoDir, 'linux', 'v20.0.0');
    const v22 = computeCacheKey(repoDir, 'linux', 'v22.0.0');
    expect(v20).not.toBe(v22);
  });

  it('changes when a lockfile is added, and again if the lockfile name changes for identical content', () => {
    writeManifest('{"name":"demo"}');
    const noLockfile = computeCacheKey(repoDir, 'linux', 'v20.0.0');

    fs.writeFileSync(path.join(repoDir, 'package-lock.json'), 'SAME CONTENT');
    const npmLock = computeCacheKey(repoDir, 'linux', 'v20.0.0');
    expect(npmLock).not.toBe(noLockfile);

    // Same content, different package manager's lockfile name — must not
    // collide, per the doc comment's explicit "switching package managers"
    // guard.
    fs.rmSync(path.join(repoDir, 'package-lock.json'));
    fs.writeFileSync(path.join(repoDir, 'yarn.lock'), 'SAME CONTENT');
    const yarnLock = computeCacheKey(repoDir, 'linux', 'v20.0.0');
    expect(yarnLock).not.toBe(npmLock);
  });
});

describe('cancelExecutionRun', () => {
  it('rejects cancelling a run that is already terminal', async () => {
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue(fakeRunDoc({ status: 'passed' }) as never);

    await expect(cancelExecutionRun('run-1')).rejects.toThrow(/already passed/);
  });

  it('returns null for an unknown run id', async () => {
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue(null as never);

    expect(await cancelExecutionRun('nope')).toBeNull();
  });

  it('cancels a queued run directly — no process to kill, no lock ever held', async () => {
    const doc = fakeRunDoc({ status: 'queued' });
    const updateOne = stubConditionalUpdates();
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue(doc as never);

    const run = await cancelExecutionRun('run-1');

    expect(run?.status).toBe('cancelled');
    expect(doc.endedAt).toBeInstanceOf(Date);
    // Written atomically, conditional on the run still being queued.
    expect(updateOne).toHaveBeenCalledWith(
      { _id: 'run-1', status: 'queued' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'cancelled' }) as object }),
    );
  });

  /**
   * The race the atomic writes close. The cancel request read the run while
   * it was queued, but the dispatcher claimed it (queued → preparing) before
   * the cancel's write landed. A read-then-save cancel used to write
   * `cancelled` anyway while the run went on executing; now the conditional
   * write matches nothing and the cancel takes the in-flight path instead.
   */
  it('cancels a run that was claimed between the read and the write by killing it, not by overwriting its status', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    const released = waitForReleaseLock();
    // A real, long-running command, so the run is genuinely executing here.
    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'setTimeout(()=>{},30000)'] } });
    await vi.waitFor(() => expect(hasRunningProcess('run-1')).toBe(true), { timeout: 10_000 });
    // The cancel request read the run back when it was still queued.
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue({ ...doc, status: 'queued' } as never);

    await cancelExecutionRun('run-1');
    await released;

    expect(doc.status).toBe('cancelled'); // reached through the kill + orchestration, not a blind write
    // Spawning a real process can take seconds on a loaded runner.
  }, 30_000);

  it('cancels an orphan no process here is executing — previously this silently did nothing', async () => {
    const orphan = fakeRunDoc({ status: 'running' });
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue(orphan as never);

    await cancelExecutionRun('run-1');

    expect(orphan.status).toBe('cancelled');
  });
});

describe('status writes', () => {
  /**
   * A late or duplicate failure must never overwrite a recorded outcome — the
   * exact bug a production farm in this domain shipped (a duplicate worker's
   * failure turned a real pass into a fail).
   */
  it('refuses to move a run out of a terminal status', async () => {
    const doc = fakeRunDoc({ status: 'passed' });

    const written = await setStatus(doc as never, 'failed', { failureKind: 'infra' });

    expect(written).toBe(false);
    expect(doc.status).toBe('passed');
    expect(doc.failureKind).toBeUndefined();
  });

  it('writes a normal forward transition, and unmarks it so a later save() cannot replay a stale copy', async () => {
    const doc = fakeRunDoc({ status: 'running' });

    expect(await setStatus(doc as never, 'failed', { failureKind: 'test' })).toBe(true);
    expect(doc.status).toBe('failed');
    expect(doc.failureKind).toBe('test');
    expect(doc.unmarkModified).toHaveBeenCalledWith('status');
  });

  it('records one activity event when a run reaches a final status, and none for a step in between or a refused write', async () => {
    const record = vi.spyOn(activityService, 'recordActivity').mockResolvedValue();
    const running = fakeRunDoc({ status: 'preparing' });
    await setStatus(running as never, 'running');
    expect(record).not.toHaveBeenCalled();

    await setStatus(running as never, 'failed', { errorClass: 'test_assertion' });
    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0][0]).toMatchObject({
      kind: 'run_failed',
      dedupeKey: `run:${String(running.id)}:final`,
      link: `/execution/${String(running.id)}`,
    });
    expect(record.mock.calls[0][0].title).toContain('test_assertion');

    await setStatus(fakeRunDoc({ status: 'passed' }) as never, 'failed');
    expect(record).toHaveBeenCalledTimes(1);
  });
});

describe('getQueuePosition', () => {
  it('returns null for a run that is not queued', async () => {
    expect(await getQueuePosition(fakeRunDoc({ status: 'running' }) as never)).toBeNull();
  });

  it('returns 1-based position among runs queued for the same device, oldest first', async () => {
    const countDocuments = vi.spyOn(ExecutionRun, 'countDocuments').mockResolvedValue(2 as never);
    const createdAt = new Date('2026-01-01T00:00:00Z');

    const position = await getQueuePosition(fakeRunDoc({ status: 'queued', deviceUdid: 'd1', createdAt }) as never);

    expect(position).toBe(3); // 2 ahead + this one
    expect(countDocuments).toHaveBeenCalledWith({ deviceUdid: 'd1', status: 'queued', createdAt: { $lt: createdAt } });
  });
});

describe('dispatchQueuedRuns', () => {
  const config = { projects: {}, automation: PLATFORM_DEFAULTS.automation, appium: PLATFORM_DEFAULTS.appium } as never;

  it('starts the oldest queued run for a device once its lock is available', async () => {
    const queued = fakeRunDoc({ status: 'queued', deviceUdid: 'd1', commands: { setup: null, run: { command: 'node', args: ['-e', 'process.exit(0)'] } } });
    vi.spyOn(ExecutionRun, 'find').mockReturnValue({ sort: () => Promise.resolve([queued]) } as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue(queued as never);
    const released = waitForReleaseLock();

    const started = await dispatchQueuedRuns(config);
    await released;

    expect(started).toBe(1);
  });

  it('does not attempt a second queued run for a device already attempted this pass', async () => {
    const first = fakeRunDoc({ id: 'run-1', status: 'queued', deviceUdid: 'd1' });
    const second = fakeRunDoc({ id: 'run-2', status: 'queued', deviceUdid: 'd1' });
    vi.spyOn(ExecutionRun, 'find').mockReturnValue({ sort: () => Promise.resolve([first, second]) } as never);
    const acquireLock = vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null); // device still busy

    await dispatchQueuedRuns(config);

    expect(acquireLock).toHaveBeenCalledTimes(1); // never tried `second` — same device, already attempted
  });

  it('releases the lock and skips a run that was cancelled between listing and winning the lock', async () => {
    const queued = fakeRunDoc({ status: 'queued', deviceUdid: 'd1' });
    vi.spyOn(ExecutionRun, 'find').mockReturnValue({ sort: () => Promise.resolve([queued]) } as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    // Re-read (inside dispatchQueuedRuns, after winning the lock) sees it was cancelled in the meantime.
    vi.spyOn(ExecutionRun, 'findById').mockResolvedValue(fakeRunDoc({ status: 'cancelled' }) as never);
    const releaseLock = vi.spyOn(devicesService, 'releaseLock').mockResolvedValue(null);

    const started = await dispatchQueuedRuns(config);

    expect(started).toBe(0);
    expect(releaseLock).toHaveBeenCalled();
  });
});

describe('listExecutionRuns', () => {
  function spyFind() {
    const sort = vi.fn().mockResolvedValue([]);
    const find = vi.spyOn(ExecutionRun, 'find').mockReturnValue({ sort } as never);
    return find;
  }

  it('scopes a device filter to its host when machineId is given', async () => {
    const find = spyFind();

    await listExecutionRuns({ deviceUdid: 'emulator-5554', machineId: 'host-2' });

    expect(find).toHaveBeenCalledWith({ deviceUdid: 'emulator-5554', machineId: 'host-2' });
  });

  it('treats empty filters as absent rather than matching the empty string', async () => {
    const find = spyFind();

    await listExecutionRuns({ project: '', deviceUdid: '', machineId: '' });

    expect(find).toHaveBeenCalledWith({});
  });
});

describe('getActiveRunCountForMachine', () => {
  it('counts queued/preparing/running runs scoped to the requested machine', async () => {
    const countDocuments = vi.spyOn(ExecutionRun, 'countDocuments').mockResolvedValue(4 as never);

    const count = await getActiveRunCountForMachine('host-1');

    expect(count).toBe(4);
    expect(countDocuments).toHaveBeenCalledWith({
      machineId: 'host-1',
      status: { $in: ['queued', 'preparing', 'running'] },
    });
  });
});

describe('sweepFinishedWorkspaces', () => {
  const HOUR = 60 * 60 * 1000;

  function makeWorkspace(id: string, ageMs = 0) {
    const dir = path.join(tmpDir, id);
    fs.mkdirSync(path.join(dir, 'repo'), { recursive: true });
    if (ageMs > 0) {
      const when = new Date(Date.now() - ageMs);
      fs.utimesSync(dir, when, when);
    }
    return dir;
  }

  it('removes finished runs, keeps in-flight ones, and never touches the shared cache', async () => {
    const finished = new Types.ObjectId().toString();
    const running = new Types.ObjectId().toString();
    makeWorkspace(finished);
    makeWorkspace(running);
    // The node_modules cache lives alongside workspaces and must survive —
    // it is the thing that makes a second run fast.
    const cache = path.join(tmpDir, '.cache');
    fs.mkdirSync(cache, { recursive: true });

    vi.spyOn(ExecutionRun, 'find').mockReturnValue({
      select: vi.fn().mockResolvedValue([
        { id: finished, status: 'passed' },
        { id: running, status: 'running' },
      ]),
    } as never);

    const removed = await sweepFinishedWorkspaces();

    expect(removed).toBe(1);
    expect(fs.existsSync(path.join(tmpDir, finished))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, running))).toBe(true);
    expect(fs.existsSync(cache)).toBe(true);
  });

  it('reclaims workspaces whose run record no longer exists, but only once they are old', async () => {
    // The real cause of the backlog on this machine: the database was reset
    // while the disk was not, leaving workspaces nothing will ever claim.
    const oldOrphan = new Types.ObjectId().toString();
    const freshOrphan = new Types.ObjectId().toString();
    makeWorkspace(oldOrphan, 2 * HOUR);
    makeWorkspace(freshOrphan);

    vi.spyOn(ExecutionRun, 'find').mockReturnValue({ select: vi.fn().mockResolvedValue([]) } as never);

    const removed = await sweepFinishedWorkspaces();

    expect(removed).toBe(1);
    expect(fs.existsSync(path.join(tmpDir, oldOrphan))).toBe(false);
    // A run creates its directory around the same moment as its record, so a
    // recent recordless workspace may be one starting right now.
    expect(fs.existsSync(path.join(tmpDir, freshOrphan))).toBe(true);
  });
});

/**
 * Regressions for findings from a production device farm's failure ledger
 * (2026-11-21) — each of these was a real "wrong result" or "stuck forever"
 * incident there, and present here too.
 */
describe('zero-test detection', () => {
  it('reports zero tests when the runner wrote a results directory with no test results', () => {
    const ws = path.join(tmpDir, 'zero');
    fs.mkdirSync(path.join(ws, 'repo', 'allure-results'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'repo', 'allure-results', 'x-container.json'), '{}');
    expect(ranZeroTests(ws)).toBe(true);
  });

  it('does not claim zero tests when there is no results directory — the project may not use Allure', () => {
    expect(ranZeroTests(path.join(tmpDir, 'no-allure'))).toBe(false);
  });

  it('does not claim zero tests when at least one result exists', () => {
    const ws = path.join(tmpDir, 'some');
    fs.mkdirSync(path.join(ws, 'allure-results'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'allure-results', 'a-result.json'), '{}');
    expect(ranZeroTests(ws)).toBe(false);
  });

  it('fails a run whose runner exits 0 but executes nothing, instead of reporting it passed', async () => {
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    const released = waitForReleaseLock();
    // The runner writes an empty results dir (a filter that matched nothing) and exits 0.
    const script = "require('fs').mkdirSync('allure-results',{recursive:true});process.exit(0)";

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', script] } });
    await released;

    expect(doc.status).toBe('failed');
    expect(doc.failureKind).toBe('precondition');
    expect(doc.errorClass).toBe('no_tests_matched');
  });

  it('ignores results left in the workspace before the run — only what this run writes counts', async () => {
    const doc = fakeRunDoc();
    // Stale results from a previous tool run / a committed folder.
    fs.mkdirSync(path.join(doc.workspacePath as string, 'allure-results'), { recursive: true });
    fs.writeFileSync(
      path.join(doc.workspacePath as string, 'allure-results', 'old-result.json'),
      JSON.stringify({ name: 'stale', status: 'failed', historyId: 'h1' }),
    );
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue({} as never);
    const released = waitForReleaseLock();

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(0)'] } });
    await released;

    // The stale failure must not appear as this run's result.
    expect(doc.status).toBe('passed');
    expect(doc.testSummary).toBeUndefined();
  });
});

describe('npm cache snapshot', () => {
  it('only counts a snapshot that finished — a bare directory is not a hit', () => {
    const dir = path.join(tmpDir, 'cache-half');
    fs.mkdirSync(dir, { recursive: true });
    expect(isCompleteCache(dir)).toBe(false);
    fs.writeFileSync(path.join(dir, CACHE_COMPLETE_MARKER), 'x');
    expect(isCompleteCache(dir)).toBe(true);
  });

  it('moves the tree in already marked complete, leaving nothing behind', async () => {
    const repo = path.join(tmpDir, 'repo');
    fs.mkdirSync(path.join(repo, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1');
    const cacheDir = path.join(tmpDir, '.cache', 'key1');

    await moveIntoCache(repo, cacheDir);

    expect(isCompleteCache(cacheDir)).toBe(true);
    expect(fs.existsSync(path.join(cacheDir, 'pkg', 'index.js'))).toBe(true);
    expect(fs.readdirSync(path.join(tmpDir, '.cache')).filter((n) => n.includes('.tmp-'))).toEqual([]);
  });

  it('replaces a half-written entry left by a crash rather than trusting it', async () => {
    const repo = path.join(tmpDir, 'repo2');
    fs.mkdirSync(path.join(repo, 'node_modules', 'good'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'node_modules', 'good', 'index.js'), '1');
    const cacheDir = path.join(tmpDir, '.cache', 'key2');
    fs.mkdirSync(path.join(cacheDir, 'partial'), { recursive: true }); // no marker: interrupted copy

    await moveIntoCache(repo, cacheDir);

    expect(isCompleteCache(cacheDir)).toBe(true);
    expect(fs.existsSync(path.join(cacheDir, 'partial'))).toBe(false);
    expect(fs.existsSync(path.join(cacheDir, 'good', 'index.js'))).toBe(true);
  });
});

describe('offline device fail-fast', () => {
  const offlineFor = (ms: number) =>
    vi.spyOn(devicesService, 'getDevice').mockResolvedValue({
      udid: 'd1',
      platform: 'android',
      status: 'offline',
      lastSeenAt: new Date(Date.now() - ms),
    } as never);

  it('fails a new run straight away when its device has been gone past the grace period', async () => {
    offlineFor(OFFLINE_FAIL_FAST_MS + 60_000);
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    const acquire = vi.spyOn(devicesService, 'acquireLock');

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(0)'] } });

    expect(doc.status).toBe('failed');
    expect(doc.failureKind).toBe('precondition');
    expect(doc.errorClass).toBe('device_offline');
    expect(acquire).not.toHaveBeenCalled();
  });

  it('does not fail on a short blip — the run waits in the queue as normal', async () => {
    offlineFor(10_000);
    const doc = fakeRunDoc();
    vi.spyOn(ExecutionRun, 'create').mockResolvedValue(doc as never);
    vi.spyOn(devicesService, 'acquireLock').mockResolvedValue(null);

    await triggerExecutionRun({ ...baseInput, run: { command: 'node', args: ['-e', 'process.exit(0)'] } });

    expect(doc.status).toBe('queued');
  });

  it('fails a queued run whose device went away while it waited, instead of leaving it queued forever', async () => {
    offlineFor(OFFLINE_FAIL_FAST_MS + 60_000);
    const doc = fakeRunDoc({ status: 'queued', commands: { setup: null, run: { command: 'node', args: [] } } });
    vi.spyOn(ExecutionRun, 'find').mockReturnValue({ sort: () => Promise.resolve([doc]) } as never);
    const acquire = vi.spyOn(devicesService, 'acquireLock');

    await dispatchQueuedRuns(PLATFORM_DEFAULTS);

    expect(doc.status).toBe('failed');
    expect(acquire).not.toHaveBeenCalled();
  });
});

describe('sweepStaleCacheSnapshots', () => {
  it('removes snapshot temp dirs a crash left behind, and nothing else', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-cache-'));
    fs.mkdirSync(path.join(root, 'abc123.tmp-4242-deadbeef'));
    fs.mkdirSync(path.join(root, 'abc123'));
    fs.writeFileSync(path.join(root, 'abc123', CACHE_COMPLETE_MARKER), 'x');

    expect(await sweepStaleCacheSnapshots(root)).toBe(1);
    expect(fs.readdirSync(root)).toEqual(['abc123']);
  });

  it('is a no-op when there is no cache directory yet', async () => {
    expect(await sweepStaleCacheSnapshots(path.join(os.tmpdir(), 'mh-does-not-exist-xyz'))).toBe(0);
  });
});

describe('copyDirCancellable', () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-copy-'));
    for (const pkg of ['a', 'b', 'c']) {
      fs.mkdirSync(path.join(root, 'src', pkg), { recursive: true });
      fs.writeFileSync(path.join(root, 'src', pkg, 'index.js'), pkg);
    }
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('copies every entry when never cancelled', async () => {
    expect(await copyDirCancellable(path.join(root, 'src'), path.join(root, 'dest'), () => false)).toBe(true);
    expect(fs.readdirSync(path.join(root, 'dest')).sort()).toEqual(['a', 'b', 'c']);
  });

  // A cancel during restoring_cache used to wait out a 34 s copy.
  it('stops between entries once cancelled, and reports it', async () => {
    let checks = 0;
    const done = await copyDirCancellable(path.join(root, 'src'), path.join(root, 'dest'), () => ++checks > 1);
    expect(done).toBe(false);
    expect(fs.readdirSync(path.join(root, 'dest'))).toHaveLength(1);
  });
});
