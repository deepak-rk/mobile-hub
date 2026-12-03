import * as fs from 'fs';
import { recordActivity } from '../activity/activity.service';
import { applyRunDeviceState, queueRunFrame, systemDialogOnScreen } from '../device-jobs/device-jobs.service';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { Types } from 'mongoose';
import * as supervisor from '../../common/process-supervisor';
import {
  RunOutcome,
  describeOutcome,
  isSuccess,
  ManagedProcess,
} from '../../common/process-supervisor';
import { env } from '../../config/env';
import { EffectiveConfig, PLATFORM_DEFAULTS, ProjectConfig, type DeviceState } from '../../config/org-config.schema';
import { acquireLock, getDevice, releaseLock } from '../devices/devices.service';
import { Device } from '../devices/device.model';
import { getBuild } from '../builds/builds.service';
import { assertDriverInstalled, ensureAppiumServer, closeActiveSessions } from './appium.service';
import { buildRunEnvironment, createRedactor } from './run-environment';
import { classifySuite, runnerModule } from './automation-commands';
import { checkoutWorktree, cleanupSharedRepos } from './repo-checkout';
import { ensureAppOnDevice } from './app-preflight';
import { applyLiveResults, markRunScenarios, settleRunScenarios } from './scenario-status/scenario-status.service';
import { createLiveResultsReader } from './scenario-status/live-results';

/**
 * The status board is a view of runs, never a reason for one to fail: a
 * write that throws is logged and dropped. The next run, a resync or
 * "clear stuck" repairs the board.
 */
/** How often a running run's results folder is read for the status board. */
const LIVE_RESULTS_POLL_MS = 5_000;

function boardWrite(what: string, work: Promise<unknown>): Promise<void> {
  return work.then(
    () => undefined,
    (err: unknown) => console.error(`status board: ${what} failed:`, err),
  );
}
import {
  summarizeRunResults,
  summarizeAllureResults,
  ALLURE_RESULTS_DIRNAME,
} from './allure-summary';
import {
  ExecutionRun,
  IExecutionRun,
  RunStatus,
  StageName,
  FailureKind,
  ErrorClass,
} from './execution-run.model';
import { publishExecutionEvent } from './execution.events';
import { matchDeclaredVariant } from '../../config/variants';
import { generateRunReport } from './run-archives';
import { mergedOutlineTitles, readScenarioDetails } from './scenario-details';
import { ConflictError, NotFoundError, ValidationError } from '../../common/errors/app-error';

export class RunNotCancellableError extends ConflictError {
  constructor(status: string) {
    super(`Run is already ${status}`);
  }
}

export interface RunCommand {
  command: string;
  args: string[];
}

export interface TriggerExecutionInput {
  machineId: string;
  deviceUdid: string;
  buildId?: string;
  project: string;
  branch: string;
  /** Required when the project declares variants; rejected when it does not. */
  variant?: string;
  suite: string;
  triggeredBy: string;
  /** Runs before the test command (e.g. dependency install). Skipped if omitted. */
  setup?: RunCommand;
  run: RunCommand;
  /** Set by the rerun route: which run this repeats, and how much of it. */
  rerun?: { of: string; scope: 'all' | 'failed'; tests: string[]; comment: string | null };
  /** Queue it even when an identical run is already queued or running. */
  allowDuplicate?: boolean;
  /** Set by the scheduler; a rerun is recognised from `rerun`, anything else is manual. */
  source?: 'schedule';
  scheduleId?: string;
  /** Shared by the runs of one multi-variant trigger (`triggerVariantGroup`). */
  groupId?: string;
}

export class DuplicateRunError extends ConflictError {
  constructor(existingId: string) {
    super(
      `An identical run (${existingId}) is already queued or running. Pass allowDuplicate to queue another anyway.`,
      'DUPLICATE_RUN',
    );
  }
}

/**
 * An in-flight run with the same inputs: same device, project, branch,
 * suite, variant and build, and the same selection of tests. A double
 * click, a retried request or two people pressing Rerun on one failure
 * would otherwise queue the same work twice and hold the device for it.
 */
async function findDuplicateRun(input: TriggerExecutionInput): Promise<string | null> {
  const query: Record<string, unknown> = {
    status: { $in: ['queued', 'preparing', 'running'] },
    machineId: input.machineId,
    deviceUdid: input.deviceUdid,
    project: input.project,
    branch: input.branch,
    suite: input.suite,
    variant: input.variant ?? null,
    buildId: input.buildId ? new Types.ObjectId(input.buildId) : null,
  };
  if (input.rerun?.scope === 'failed') {
    query['rerun.scope'] = 'failed';
    query['rerun.tests'] = { $all: input.rerun.tests, $size: input.rerun.tests.length };
  } else {
    query['rerun.scope'] = { $ne: 'failed' };
  }
  const existing = await ExecutionRun.findOne(query).select('_id');
  return existing ? String(existing._id) : null;
}

// Keyed by run id — lets cancel() find the live process, and lets a run's
// own orchestration always target "whatever's running right now" across its
// (up to) two spawned commands (setup, then execute).
const runningProcesses = new Map<string, ManagedProcess>();
const cancelledRuns = new Set<string>();
// Runs whose orchestration is executing in *this* process, from claim to the
// end of `runExecution`. Distinct from `runningProcesses`, which only holds a
// run while one of its commands is alive — between commands a run is still
// owned here and must still see a cancel.
const ownedRuns = new Set<string>();

/**
 * How long a workspace with no run record must sit untouched before the sweep
 * treats it as abandoned. Far longer than the gap between a run creating its
 * directory and its record, so a starting run is never mistaken for junk.
 */
const ORPHAN_WORKSPACE_GRACE_MS = 60 * 60 * 1000;

/**
 * "pulling"/"restoring_cache" stay the honest not-implemented stub
 * (root CLAUDE.md / docs/architecture-blueprint.md) for any project whose
 * `automation.repoUrl` isn't configured — building a real clone/cache step
 * with nowhere to point it would mean guessing. Once an org sets
 * `automation.repoUrl` (org-config.schema.ts), both stages run for real —
 * see the `automation.repoUrl` branch in `runExecution` below.
 *
 * The stub carries `status: 'skipped'` *and* an explicit `error` message —
 * not `status: 'skipped'` alone, the way `installing` legitimately is when a
 * caller simply didn't supply a `setup` command. Those are different claims:
 * "this step wasn't needed" versus "this step doesn't exist yet." Collapsing
 * them into the same bare 'skipped' would let a caller believe a repo was
 * pulled when nothing happened — the exact trap the build providers below
 * already avoid by rejecting with a clear message instead of a silent no-op.
 */
const NOT_IMPLEMENTED_STAGE_ERROR =
  'Not implemented: no automation.repoUrl is configured for this project (org-config.schema.ts). ' +
  'This did not run — it is not that nothing was needed.';
export async function triggerExecutionRun(
  input: TriggerExecutionInput,
  automation: EffectiveConfig['automation'] = PLATFORM_DEFAULTS.automation,
  appiumConfig?: EffectiveConfig['appium'],
  project?: ProjectConfig,
): Promise<IExecutionRun> {
  input = { ...input, variant: resolveRunVariant(project, input.variant) };
  // A build made for one variant must not run as another: the suite would
  // test brand A's app with brand B's data and fail for no reason in the app.
  if (input.buildId && input.variant) {
    const build = await getBuild(input.buildId).catch(() => null);
    if (build?.variant && build.variant !== input.variant) {
      throw new ValidationError(
        `Build ${build.version} is the '${build.variant}' variant; this run is '${input.variant}'. Pick a build for '${input.variant}', or one built for every variant.`,
        'VARIANT_BUILD_MISMATCH',
      );
    }
  }
  if (!input.allowDuplicate) {
    const duplicate = await findDuplicateRun(input);
    if (duplicate) throw new DuplicateRunError(duplicate);
  }
  const runId = new Types.ObjectId();
  const workspacePath = path.join(env.EXECUTIONS_DIR, runId.toString());
  // The log lives outside the workspace so cleaning the workspace up doesn't
  // destroy the run's own history.
  const artifactsPath = path.join(env.EXECUTION_ARTIFACTS_DIR, runId.toString());
  const logPath = path.join(artifactsPath, 'run.log');
  const pullsRealRepo = Boolean(automation.repoUrl);

  // Frozen now, not joined at aggregation time. Analytics used to read a
  // run's platform from the current Device record, so removing a device
  // rewrote history — an old Android run silently became unattributed.
  // A best-effort read: a device that cannot be resolved leaves the fields
  // null rather than blocking the trigger, since the lock acquisition below
  // is what actually decides whether this run may proceed.
  const device = await getDevice(input.deviceUdid, input.machineId).catch(() => null);
  if (
    device &&
    project &&
    project.platforms.length > 0 &&
    !project.platforms.includes(device.platform)
  ) {
    throw new ValidationError(
      `${project.displayName} is not declared for ${device.platform} (platforms: ${project.platforms.join(', ')}). Pick a device on a declared platform.`,
      'PLATFORM_NOT_SUPPORTED',
    );
  }

  const run = await ExecutionRun.create({
    _id: runId,
    machineId: input.machineId,
    deviceUdid: input.deviceUdid,
    buildId: input.buildId ?? null,
    project: input.project,
    branch: input.branch,
    variant: input.variant ?? null,
    suite: input.suite,
    triggeredBy: input.triggeredBy,
    executor: { kind: 'hub', machineId: env.HUB_MACHINE_ID },
    source: input.source ?? (input.rerun ? 'rerun' : 'manual'),
    scheduleId: input.scheduleId ?? null,
    groupId: input.groupId ?? null,
    deviceState: project?.deviceState ?? null,
    rerun: input.rerun ?? null,
    status: 'queued',
    stages: [
      pullsRealRepo
        ? { name: 'pulling', status: 'pending' }
        : { name: 'pulling', status: 'skipped', error: NOT_IMPLEMENTED_STAGE_ERROR },
      pullsRealRepo
        ? { name: 'restoring_cache', status: 'pending' }
        : { name: 'restoring_cache', status: 'skipped', error: NOT_IMPLEMENTED_STAGE_ERROR },
      { name: 'installing', status: input.setup ? 'pending' : 'skipped' },
      // Only a run that names a build has an app to put on the device.
      { name: 'app_preflight', status: input.buildId ? 'pending' : 'skipped' },
      { name: 'execute', status: 'pending' },
      // Everything after the suite: keeping results, the report, closing the
      // Appium session, releasing the device, removing the workspace. Its own
      // stage so a slow cleanup is not mistaken for a suite still running.
      { name: 'collecting', status: 'pending' },
    ],
    snapshot: {
      platform: device?.platform ?? null,
      deviceModel: device?.model ?? null,
      deviceName: device?.name ?? null,
      framework: automation.framework ?? null,
      // How the operator addressed the suite. A tag and a feature path select
      // different sets, so recording which one it was is what stops analytics
      // comparing them as though they were the same suite.
      suiteKind: classifySuite(input.suite),
      // Filled in after `pulling`; there is nothing to resolve yet.
      commit: null,
    },
    // Frozen for the same reason `snapshot` is: `dispatchQueuedRuns` may start
    // this run long after the request that resolved these commands (a config
    // override, or the config-derived default) has ended.
    commands: { setup: input.setup ?? null, run: input.run },
    workspacePath,
    artifactsPath,
    logPath,
  });

  // A device whose host stopped reporting it is not "busy" — queueing behind
  // it would wait forever. Fail now, with the reason, instead of letting the
  // run start and die minutes later at Appium startup.
  if (isGoneOffline(device)) {
    await failForOfflineDevice(run);
    return run;
  }
  await boardWrite('schedule', markRunScenarios(run, 'scheduled'));

  const locked = await acquireLock(
    input.deviceUdid,
    input.triggeredBy,
    runId.toString(),
    `execution:${runId.toString()}`,
    input.machineId,
  );
  if (locked && !(await claimQueuedRun(run))) {
    // Cancelled in the instant between create and claim — nothing to run.
    await releaseLock(input.deviceUdid, input.triggeredBy, true, input.machineId);
    return run;
  }
  if (!locked) {
    // The device is busy, not broken: leave the run `queued` (its create
    // default) rather than failing it. `dispatchQueuedRuns` — run on a timer
    // from server.ts, same shape as `markStaleHostsOffline`/
    // `releaseExpiredLocks` — starts it once the device frees up. Returning
    // it as-is rather than throwing is what makes this a queue instead of a
    // 409: the caller sees a normal 201 with `status: 'queued'`.
    return run;
  }

  // Orchestration runs in the background — a real run can take minutes, so
  // the trigger endpoint returns immediately (backend/CLAUDE.md: prefer
  // WS-pushed transitions over blocking for this pipeline). The caller
  // polls GET /:id or watches GET /:id/stream.
  void runExecution(run, input, automation, appiumConfig).catch((err: unknown) => {
    // runExecution handles its own errors internally (see its try/catch) —
    // this is a last-resort net so a bug there can't become an unhandled rejection.
    console.error(`Unhandled error running execution ${runId.toString()}:`, err);
  });

  return run;
}

/**
 * 1-based position of a queued run among others queued for the *same
 * device*, oldest first — locking is per-device, so that's the only queue
 * that actually exists. Null when the run isn't queued at all.
 */
export async function getQueuePosition(run: IExecutionRun): Promise<number | null> {
  if (run.status !== 'queued') return null;
  const ahead = await ExecutionRun.countDocuments({
    deviceUdid: run.deviceUdid,
    status: 'queued',
    createdAt: { $lt: run.createdAt },
  });
  return ahead + 1;
}

/**
 * How often `dispatchQueuedRuns` is polled from `server.ts`. Snappier than
 * the lock-expiry/stale-host sweeps (60s/10s) because a queued run starting
 * promptly once a device frees up is the entire point of building a real
 * queue instead of a 409 — but not so tight it hammers Mongo on an idle farm.
 */
export const QUEUE_DISPATCH_INTERVAL_MS = 5_000;

/**
 * Starts whichever queued runs can now proceed, one per device per pass.
 *
 * Only the *oldest* queued run for a given device is ever attempted on one
 * pass — a later run for the same device must not start ahead of an earlier
 * one still waiting, which is what actually makes this FIFO rather than
 * whichever run happens to win the lock race.
 */
export async function dispatchQueuedRuns(config: EffectiveConfig): Promise<number> {
  const queued = await ExecutionRun.find({ status: 'queued' }).sort({ createdAt: 1 });
  const attemptedDevices = new Set<string>();
  let started = 0;

  for (const candidate of queued) {
    if (attemptedDevices.has(candidate.deviceUdid)) continue;
    attemptedDevices.add(candidate.deviceUdid);

    // A queued run waiting on a device whose host has gone away would
    // otherwise wait forever — the lock it is waiting for is never contended,
    // the device is simply not there.
    const device = await getDevice(candidate.deviceUdid, candidate.machineId).catch(() => null);
    if (isGoneOffline(device)) {
      await failForOfflineDevice(candidate);
      continue;
    }

    const locked = await acquireLock(
      candidate.deviceUdid,
      candidate.triggeredBy,
      candidate.id as string,
      `execution:${candidate.id as string}`,
      candidate.machineId,
    );
    if (!locked) continue; // still busy — leave it queued, try again next tick

    // Atomic claim rather than "re-read and check": a cancel, or a second
    // dispatch tick, landing between the list above and this point loses the
    // write instead of being overwritten by it.
    const run = candidate;
    if (!run.commands || !(await claimQueuedRun(run))) {
      await releaseLock(candidate.deviceUdid, candidate.triggeredBy, true, candidate.machineId);
      continue;
    }

    const automation = config.projects[run.project]?.automation ?? config.automation;
    void runExecution(
      run,
      {
        machineId: run.machineId,
        deviceUdid: run.deviceUdid,
        buildId: run.buildId?.toString(),
        project: run.project,
        branch: run.branch,
        suite: run.suite,
        triggeredBy: run.triggeredBy,
        setup: run.commands.setup ?? undefined,
        run: run.commands.run,
      },
      automation,
      config.appium,
    ).catch((err: unknown) => {
      console.error(`Unhandled error running dequeued execution ${run.id as string}:`, err);
    });
    started += 1;
  }

  return started;
}

/**
 * Marks a run failed *and* records why it failed, which are different facts.
 *
 * Without this split every failure looked identical to analytics, so a device
 * that happened to be locked — a run that never started, never touched the
 * app, and says nothing about its quality — dragged the suite's pass rate down
 * exactly as hard as a genuine test failure. See analytics.service.ts, which
 * now computes pass rate over test-attributable runs only.
 */
async function failRun(run: IExecutionRun, kind: FailureKind, errorClass: ErrorClass): Promise<void> {
  await setStatus(run, 'failed', { failureKind: kind, errorClass });
}

/** A run in one of these has a recorded outcome that nothing may overwrite. */
const TERMINAL_STATUSES: RunStatus[] = ['passed', 'failed', 'cancelled'];

/**
 * Releases device locks held for a run that has already ended (or no longer
 * exists): the run's own release never happened, because the hub stopped
 * between the run ending and that step. Without this the device waits out
 * the full lock TTL, and every run queued for it waits too. Each release is
 * conditional on the lock still naming that run, so a new run that just took
 * the device is never touched. Returns the number released.
 */
export async function releaseLocksOfEndedRuns(): Promise<number> {
  const locked = await Device.find({ 'lock.reason': /^execution:/ }, { lock: 1 }).lean();
  let released = 0;
  for (const device of locked) {
    const reason = device.lock?.reason;
    if (!reason) continue;
    const runId = reason.slice('execution:'.length);
    if (!Types.ObjectId.isValid(runId)) continue;
    const run = await ExecutionRun.findById(runId, { status: 1 }).lean();
    if (run && !TERMINAL_STATUSES.includes(run.status)) continue;
    const result = await Device.updateOne({ _id: device._id, 'lock.reason': reason }, { lock: null, status: 'idle' });
    released += result.modifiedCount;
  }
  return released;
}

/**
 * Writes a status transition atomically, and refuses to move a run out of a
 * terminal status.
 *
 * Was `run.status = x; run.save()`. That is a read-modify-write on an
 * in-memory copy, so two writers raced: a cancel landing while the dispatcher
 * started the same run could be silently undone (the run executed anyway
 * while the UI said cancelled), and a late or duplicate failure could
 * overwrite a recorded pass. A production device farm in this same domain
 * shipped exactly that second bug — a duplicate worker's failure overwrote a
 * real pass — and its fix is the rule applied here: a late or duplicate
 * failure must never overwrite a recorded outcome (`docs/LESSONS.md`
 * 2026-11-21).
 *
 * The in-memory copy is updated to match but its paths are *unmarked*, so a
 * later `run.save()` (stages, report path, timings) never re-writes status
 * from a stale copy. Returns false when the write was refused.
 */
export async function setStatus(
  run: IExecutionRun,
  status: RunStatus,
  extra: { failureKind?: FailureKind; errorClass?: ErrorClass } = {},
): Promise<boolean> {
  // A cancel is always classed as one, whichever path wrote it.
  if (status === 'cancelled' && extra.errorClass === undefined) extra = { ...extra, errorClass: 'cancelled' };
  const result = await ExecutionRun.updateOne(
    { _id: run._id, status: { $nin: TERMINAL_STATUSES } },
    { $set: { status, ...extra } },
  );
  if (result.matchedCount === 0) return false;
  run.status = status;
  run.unmarkModified('status');
  if (extra.failureKind !== undefined) {
    run.failureKind = extra.failureKind;
    run.unmarkModified('failureKind');
  }
  if (extra.errorClass !== undefined) {
    run.errorClass = extra.errorClass;
    run.unmarkModified('errorClass');
  }
  publishExecutionEvent(run.id as string, { type: 'status', status });
  if (TERMINAL_STATUSES.includes(status)) {
    const kind = status === 'passed' ? 'run_passed' : status === 'failed' ? 'run_failed' : 'run_cancelled';
    const why = status === 'failed' && run.errorClass ? ` (${run.errorClass})` : '';
    await recordActivity({
      kind,
      title: `Run ${status}: ${run.project} · ${run.suite}${why}`,
      detail: `${run.branch} on ${run.deviceUdid}`,
      link: `/execution/${run.id as string}`,
      machineId: run.machineId,
      deviceUdid: run.deviceUdid,
      actor: run.triggeredBy,
      // setStatus already refuses a second terminal write; the key also covers a retried insert.
      dedupeKey: `run:${run.id as string}:final`,
    });
  }
  return true;
}

/**
 * The one place a run leaves `queued`: an atomic `queued → preparing`.
 *
 * Whoever wins this write owns the run; a loser (a second dispatch tick, a
 * cancel that landed first) touches nothing. Before this, the trigger path
 * and the dispatcher each read a run, saw `queued`, and later wrote
 * `preparing` from that read — so a cancel in between was overwritten.
 */
async function claimQueuedRun(run: IExecutionRun): Promise<boolean> {
  const startedAt = new Date();
  const result = await ExecutionRun.updateOne(
    { _id: run._id, status: 'queued' },
    { $set: { status: 'preparing', startedAt } },
  );
  if (result.modifiedCount === 0) return false;
  run.status = 'preparing';
  run.startedAt = startedAt;
  run.unmarkModified('status');
  run.unmarkModified('startedAt');
  publishExecutionEvent(run.id as string, { type: 'status', status: 'preparing' });
  return true;
}

/**
 * How long a device may sit offline before runs waiting on it are failed
 * instead of left queued. Long enough to ride out a transient blip (the
 * stale-host sweep marks a host offline after 30 s); short enough that
 * someone waiting on a run learns the device is gone in minutes, not never.
 */
export const OFFLINE_FAIL_FAST_MS = 2 * 60_000;

function isGoneOffline(device: { status: string; lastSeenAt?: Date | null } | null): boolean {
  if (!device || (device.status !== 'offline' && device.status !== 'unreachable')) return false;
  const lastSeen = device.lastSeenAt ? new Date(device.lastSeenAt).getTime() : 0;
  return Date.now() - lastSeen > OFFLINE_FAIL_FAST_MS;
}

/**
 * Fails a run whose device has been offline past the grace period, with the
 * reason on the record. A precondition failure — the run never touched the
 * app, so it must not count against the suite's pass rate.
 */
async function failForOfflineDevice(run: IExecutionRun): Promise<void> {
  const stage = run.stages.find((s) => s.name === 'execute');
  if (stage) {
    stage.status = 'error';
    stage.error = 'Device offline — its host has not reported it for over 2 minutes.';
  }
  run.endedAt = new Date();
  await run.save();
  await setStatus(run, 'failed', { failureKind: 'precondition', errorClass: 'device_offline' });
}

async function setStage(
  run: IExecutionRun,
  name: StageName,
  status: 'running' | 'done' | 'error' | 'skipped',
  error?: string,
): Promise<void> {
  const stage = run.stages.find((s) => s.name === name);
  if (!stage) return;
  if (status === 'running') stage.startedAt = new Date();
  if (status === 'done' || status === 'error') stage.endedAt = new Date();
  stage.status = status;
  if (error) stage.error = error;
  await run.save();
  publishExecutionEvent(run.id as string, { type: 'stage', stage: name, status, error });
}

/**
 * Runs one command through the shared supervisor and returns a normalized
 * outcome — never throws for a process-level failure, so every caller can
 * always record a stage result. See common/process-supervisor.ts for why.
 */
/**
 * Asks for a device screenshot every EXECUTION_RECORD_FRAMES_SECONDS while a
 * run executes, up to EXECUTION_RECORD_FRAMES_MAX, Android only (the
 * screenshot action is). Best effort: a failed request is skipped, never
 * the run's problem.
 */
export function startFrameRecorder(run: Pick<IExecutionRun, 'id' | 'machineId' | 'deviceUdid'> & { platform?: string | null }): { stop: () => void } {
  const seconds = env.EXECUTION_RECORD_FRAMES_SECONDS;
  if (seconds <= 0 || (run.platform && run.platform !== 'android')) return { stop: () => {} };
  let taken = 0;
  const tick = (): void => {
    if (taken >= env.EXECUTION_RECORD_FRAMES_MAX) return;
    taken++;
    queueRunFrame(run.machineId, run.deviceUdid, run.id as string).catch((err: unknown) =>
      console.error(`cinema: could not queue a frame for ${run.id as string}:`, err),
    );
  };
  tick();
  const timer = setInterval(tick, seconds * 1000);
  return { stop: () => clearInterval(timer) };
}

/**
 * The install step's environment: npm gives up on a stalled fetch after a
 * minute and retries it 3 times, instead of its defaults (5 min per fetch,
 * which with the step timeout means one dead connection fails the run).
 * A value the project or host already sets wins.
 */
export function installEnvironment(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...base };
  const defaults: Record<string, string> = {
    npm_config_fetch_timeout: '60000',
    npm_config_fetch_retries: '3',
    npm_config_fetch_retry_maxtimeout: '60000',
  };
  for (const [key, value] of Object.entries(defaults)) {
    if (out[key] === undefined && out[key.toUpperCase()] === undefined) out[key] = value;
  }
  return out;
}

/** npm's answer when the registry's metadata lags what it publishes (`ETARGET`, "No matching version found"). */
export function isStaleRegistryError(output: string): boolean {
  return /\bETARGET\b|No matching version found for/i.test(output);
}

async function runCommand(
  cmd: RunCommand,
  cwd: string,
  logStream: fs.WriteStream,
  runId: string,
  context: {
    env?: NodeJS.ProcessEnv;
    redact?: (text: string) => string;
    timeoutMs?: number;
    /** Sees each (redacted) chunk too, for a caller that must read the output. */
    onOutput?: (text: string) => void;
  } = {},
): Promise<RunOutcome> {
  const redact = context.redact ?? ((text: string) => text);
  const onChunk = (chunk: Buffer): void => {
    // Redacted before it reaches either sink: the log file is served over an
    // API and the WS stream goes to any viewer, so a secret written to either
    // has already escaped.
    const line = redact(chunk.toString());
    logStream.write(line);
    publishExecutionEvent(runId, { type: 'log', line });
    context.onOutput?.(line);
  };

  const managed = supervisor.run({
    command: cmd.command,
    args: cmd.args,
    cwd,
    env: context.env,
    timeoutMs: context.timeoutMs,
    onStdout: onChunk,
    onStderr: onChunk,
  });
  runningProcesses.set(runId, managed);

  return managed.result;
}

/**
 * Lockfiles worth hashing, in a fixed order so the key is deterministic
 * regardless of directory-listing order. All present ones contribute — a repo
 * that carries two is unusual, but silently picking one would make the key
 * depend on which name happened to sort first.
 */
const LOCKFILE_NAMES = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'] as const;

/**
 * All four inputs `docs/modules/execution.md` requires: package.json, every
 * lockfile present, the platform, and the Node version.
 *
 * Hashing the lockfile alone — what this did before — is called out in that
 * spec as a *confirmed* collision source in the prior reference
 * implementation, not a theoretical one: a lockfile can be regenerated with
 * identical content after a meaningful `package.json` change (a moved
 * dependency, a changed script, a bumped engines range), and it may not be
 * committed at all. Platform and Node version matter because `node_modules`
 * contains compiled native addons — restoring a linux/Node-20 tree onto
 * win32/Node-22 produces a cache "hit" that fails at require time, which is
 * far worse than a miss.
 *
 * Lockfile *names* are hashed alongside their contents so switching package
 * managers can't collide on identical content.
 *
 * Changing this formula orphans every existing cache directory: old keys
 * simply stop matching, the next run reports a miss and repopulates under the
 * new key. That is correct and safe — a stale entry is never served — but the
 * orphaned directories are not reclaimed, since nothing purges the cache yet
 * (the spec defers that to a maintenance task).
 *
 * Exported for testing: this is the part that actually breaks, and its failure
 * mode is a silently wrong cache hit rather than a visible error.
 */
export function computeCacheKey(
  repoDir: string,
  platform: string = process.platform,
  nodeVersion: string = process.version,
): string | null {
  const manifestPath = path.join(repoDir, 'package.json');
  // No package.json means this isn't a Node project we know how to cache.
  // Returning null is honest; guessing a key would cache an unknown tree.
  if (!fs.existsSync(manifestPath)) return null;

  const parts: string[] = [fs.readFileSync(manifestPath, 'utf8')];
  for (const name of LOCKFILE_NAMES) {
    const lockPath = path.join(repoDir, name);
    if (fs.existsSync(lockPath)) parts.push(name, fs.readFileSync(lockPath, 'utf8'));
  }
  parts.push(platform, nodeVersion);

  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
}

/**
 * Thin, honest node_modules cache keyed by `computeCacheKey` above. A hit
 * copies straight into `repoDir/node_modules`; a miss is NOT an error — it is
 * the legitimate first-run state, logged plainly rather than silently claimed
 * as a hit. `moveIntoCache` stores the tree when the run ends, so the
 * *next* run with the same key gets a real hit.
 */
/**
 * Copies `src` into `dest` one top-level entry at a time, checking
 * `isCancelled` between entries. Returns false when it stopped early.
 *
 * A single recursive `fs.cp` of a node_modules tree took 34 s live and could
 * not be interrupted, so a cancel landing during `restoring_cache` waited for
 * the whole copy. Per-package granularity bounds that wait to one package.
 */
export async function copyDirCancellable(
  src: string,
  dest: string,
  isCancelled: () => boolean,
): Promise<boolean> {
  await fs.promises.mkdir(dest, { recursive: true });
  for (const entry of await fs.promises.readdir(src)) {
    if (isCancelled()) return false;
    await fs.promises.cp(path.join(src, entry), path.join(dest, entry), { recursive: true });
  }
  return !isCancelled();
}

/** Stored with each cache entry, so a miss can find a close one to start from. */
export const CACHE_META_FILE = '.mobilehub-cache-meta.json';

interface CacheMeta {
  name: string | null;
  platform: string;
  node: string;
  savedAt: string;
}

function packageName(repoDir: string): string | null {
  try {
    return (JSON.parse(fs.readFileSync(path.join(repoDir, 'package.json'), 'utf8')) as { name?: string }).name ?? null;
  } catch {
    return null;
  }
}

/**
 * On a miss, the newest complete entry for the same project (package name)
 * on the same platform and Node: most of its packages are the ones the
 * install needs, so starting from it turns a cold install into a short one.
 * Never one for another platform or Node, whose native addons would not load.
 * Exported for testing.
 */
export function nearestCacheEntry(
  cacheRoot: string,
  name: string | null,
  platform: string = process.platform,
  node: string = process.version,
): string | null {
  if (!name || !fs.existsSync(cacheRoot)) return null;
  let best: { dir: string; at: string } | null = null;
  for (const entry of fs.readdirSync(cacheRoot)) {
    const dir = path.join(cacheRoot, entry);
    if (!isCompleteCache(dir)) continue;
    let meta: CacheMeta;
    try {
      meta = JSON.parse(fs.readFileSync(path.join(dir, CACHE_META_FILE), 'utf8')) as CacheMeta;
    } catch {
      continue;
    }
    if (meta.name !== name || meta.platform !== platform || meta.node !== node) continue;
    if (!best || meta.savedAt > best.at) best = { dir, at: meta.savedAt };
  }
  return best?.dir ?? null;
}

/**
 * Restores node_modules for this checkout. An exact hit is *moved* into the
 * checkout (one rename) and moved back when the run ends (`moveIntoCache`):
 * copying it file by file took 37 to 50 s live on Windows, longer than the
 * install it was meant to save, and deleting the copy afterwards took as long
 * again. While a run holds the entry, a second run with the same key misses
 * and installs; the cache is never shared by two live runs.
 *
 * The entry is load-checked (`loadCheck`, importing the runner): a tree that
 * does not load (a native addon built elsewhere, a truncated package) is
 * dropped and the run continues as a miss. `taken` says the checkout now
 * holds exactly what the lockfile describes, so `npm ci` can be skipped.
 * On a miss, `seed` allows starting from a copy of the nearest entry
 * (pointless before `npm ci`, which deletes node_modules first).
 */
async function restoreCache(
  run: IExecutionRun,
  repoDir: string,
  logStream: fs.WriteStream,
  isCancelled: () => boolean,
  options: { seed: boolean; loadCheck: (() => Promise<boolean>) | null } = { seed: false, loadCheck: null },
): Promise<{ cacheDir: string | null; completed: boolean; taken: boolean }> {
  const cacheKey = computeCacheKey(repoDir);
  run.cacheKey = cacheKey;

  if (!cacheKey) {
    const line = 'restoring_cache: no package.json found — nothing to key a cache on\n';
    logStream.write(line);
    publishExecutionEvent(run.id as string, { type: 'log', line });
    return { cacheDir: null, completed: true, taken: false };
  }

  const cacheDir = path.join(env.EXECUTIONS_DIR, '.cache', cacheKey);
  // Complete snapshots only — a directory still being written, or one a crash
  // cut short, is a miss, not a poisoned hit.
  const hit = isCompleteCache(cacheDir);
  const line = hit
    ? `restoring_cache: cache hit (${cacheKey})\n`
    : `restoring_cache: no cache yet for ${cacheKey} — will populate after install\n`;
  logStream.write(line);
  publishExecutionEvent(run.id as string, { type: 'log', line });

  const say = (text: string): void => {
    logStream.write(text);
    publishExecutionEvent(run.id as string, { type: 'log', line: text });
  };
  const nodeModules = path.join(repoDir, 'node_modules');

  if (hit) {
    try {
      // Fails when another run took the entry a moment ago: then this is a miss.
      await fs.promises.rename(cacheDir, nodeModules);
    } catch {
      say(`restoring_cache: cache ${cacheKey} is in use by another run; installing instead\n`);
      return { cacheDir, completed: true, taken: false };
    }
    if (options.loadCheck && !(await options.loadCheck())) {
      say(`restoring_cache: the cached dependencies do not load here; dropping cache ${cacheKey} and installing fresh\n`);
      fs.rmSync(nodeModules, { recursive: true, force: true });
      return { cacheDir, completed: true, taken: false };
    }
    return { cacheDir, completed: true, taken: true };
  }

  if (options.seed) {
    const near = nearestCacheEntry(path.dirname(cacheDir), packageName(repoDir));
    if (near) {
      say(`restoring_cache: starting from the nearest cache (${path.basename(near)}); the install brings it up to date\n`);
      if (!(await copyDirCancellable(near, nodeModules, isCancelled))) return { cacheDir, completed: false, taken: false };
      // The seed's own bookkeeping files must not end up in the new entry.
      fs.rmSync(path.join(nodeModules, CACHE_COMPLETE_MARKER), { force: true });
      fs.rmSync(path.join(nodeModules, CACHE_META_FILE), { force: true });
    }
  }
  return { cacheDir, completed: true, taken: false };
}

/** The directory name a runner's Allure reporter writes, per docs/modules/execution.md. */
const ALLURE_REPORT_DIRNAME = 'allure-report';

/**
 * Where a runner may write its raw results: the checkout when a repo was
 * cloned, the workspace root otherwise. Same two places the summary and
 * report collectors already searched.
 */
function resultsDirCandidates(workspacePath: string): string[] {
  return [
    path.join(workspacePath, 'repo', ALLURE_RESULTS_DIRNAME),
    path.join(workspacePath, ALLURE_RESULTS_DIRNAME),
  ];
}

function reportDirCandidates(workspacePath: string): string[] {
  return [
    path.join(workspacePath, 'repo', ALLURE_REPORT_DIRNAME),
    path.join(workspacePath, ALLURE_REPORT_DIRNAME),
  ];
}

/**
 * True only when the runner demonstrably wrote results and none of them were
 * tests: a results directory exists, and holds no `*-result.json`. No
 * directory at all says nothing (the project may not use Allure) and returns
 * false — the distinction `summarizeAllureResults`' own doc comment draws.
 */
export function ranZeroTests(workspacePath: string): boolean {
  const dir = resultsDirCandidates(workspacePath).find((d) => fs.existsSync(d));
  if (!dir) return false;
  return !fs.readdirSync(dir).some((f) => f.endsWith('-result.json'));
}

/**
 * Copies the runner's raw Allure results — every file, not only
 * `*-result.json` — into the run's durable artifacts directory.
 *
 * Every file because the narrower copy is a known trap: copying only the
 * result JSON keeps the counts and silently drops the step attachments and
 * screenshots those results reference. And kept at all because the workspace
 * is deleted at the end of every run: until now the summary was read in place
 * and the raw results were lost, so nothing could ever be re-derived from
 * them (after a fix to the summarizer, or to repair a run interrupted by a
 * restart).
 */
async function persistAllureResults(run: IExecutionRun, logStream: fs.WriteStream): Promise<void> {
  if (!run.artifactsPath) return;
  const source = resultsDirCandidates(run.workspacePath).find((d) => fs.existsSync(d));
  if (!source) return;
  try {
    await fs.promises.cp(source, path.join(run.artifactsPath, ALLURE_RESULTS_DIRNAME), {
      recursive: true,
    });
  } catch (err) {
    const line = `results: could not keep raw Allure results: ${err instanceof Error ? err.message : String(err)}\n`;
    logStream.write(line);
    publishExecutionEvent(run.id as string, { type: 'log', line });
  }
}

/**
 * Records test-case-level counts from the runner's Allure results.
 *
 * Same `finally`-before-cleanup ordering as the report collector, and for the
 * same reason: the results live inside the workspace, which the run deletes.
 * Unlike the report, only the numbers are kept — the raw result files are a
 * few hundred KB per run and the report already renders them.
 *
 * Runs on every terminal path including failures, which is when the
 * distinction matters most: `status: 'failed'` says the run failed, and this
 * says whether that was one flaky test or the whole suite.
 */
function collectTestSummary(run: IExecutionRun, logStream: fs.WriteStream): void {
  let summary;
  try {
    // The persisted copy first — it is what survives the workspace — falling
    // back to the workspace for a run with nowhere durable to have copied to.
    summary =
      (run.artifactsPath
        ? summarizeAllureResults(path.join(run.artifactsPath, ALLURE_RESULTS_DIRNAME))
        : null) ?? summarizeRunResults(run.workspacePath, ALLURE_RESULTS_DIRNAME);
  } catch (err) {
    // Best-effort, same as the report: failing to count tests must not turn a
    // passing run into a failed one.
    const line = `results: could not read Allure results: ${err instanceof Error ? err.message : String(err)}\n`;
    logStream.write(line);
    publishExecutionEvent(run.id as string, { type: 'log', line });
    return;
  }
  if (!summary) return;

  run.testSummary = summary;
  const line =
    `results: ${summary.passed}/${summary.total} tests passed` +
    (summary.failed > 0 ? `, ${summary.failed} failed` : '') +
    (summary.broken > 0 ? `, ${summary.broken} broken` : '') +
    (summary.skipped > 0 ? `, ${summary.skipped} skipped` : '') +
    '\n' +
    // The reasons go in the log too, not only onto the record. Someone reading
    // a failed run's tail should not have to open another view to learn
    // whether this was one problem hitting twenty tests or twenty problems.
    summary.failures.map((f) => `  ${f.count}x ${f.message}\n`).join('');
  logStream.write(line);
  publishExecutionEvent(run.id as string, { type: 'log', line });
}

/**
 * Adopts an Allure report the *runner* produced, if there is one.
 *
 * Mobile Hub deliberately does not generate reports — that needs a real
 * automation runner, which doesn't exist here yet. What it can honestly do is
 * notice a report a command already wrote and keep it. Until now `reportPath`
 * was declared on the model and written by nothing, so even a run that emitted
 * a perfectly good report had nowhere to show it.
 *
 * **Ordering matters and is the whole reason this is called from `finally`
 * before the workspace is removed.** The runner writes the report inside the
 * workspace, and the workspace is deleted at the end of every run — so a
 * report left where the runner put it is destroyed by the same cleanup that
 * keeps the disk bounded. Copying it under `artifactsPath` first is what makes
 * the two compatible, exactly as `run.log` already is.
 *
 * Runs on every terminal path, including failures: a failed run is precisely
 * when a report is most useful.
 */
async function collectAllureReport(run: IExecutionRun, logStream: fs.WriteStream): Promise<void> {
  // Runs predating durable artifacts have no artifactsPath, and there is
  // nowhere safe to put a report for them.
  if (!run.artifactsPath) return;

  // The runner's cwd is the checkout when a repo was cloned and the workspace
  // root otherwise, so the report lands in one of two places.
  const candidates = [
    path.join(run.workspacePath, 'repo', ALLURE_REPORT_DIRNAME),
    path.join(run.workspacePath, ALLURE_REPORT_DIRNAME),
  ];
  // index.html, not just the directory: an empty or half-written folder is not
  // a report, and linking to one would be the dead-button case the UI avoids.
  const source = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html')));
  if (!source) return;

  const dest = path.join(run.artifactsPath, ALLURE_REPORT_DIRNAME);
  try {
    await fs.promises.cp(source, dest, { recursive: true });
    run.reportPath = dest;
    const line = `report: kept the Allure report the runner produced (${dest})\n`;
    logStream.write(line);
    publishExecutionEvent(run.id as string, { type: 'log', line });
  } catch (err) {
    // Best-effort, same reasoning as workspace cleanup below: failing to keep
    // a report must not turn a passing run into a failed one. reportPath stays
    // null, so the UI simply hides the link rather than offering a 404.
    const line = `report: found an Allure report but could not keep it: ${
      err instanceof Error ? err.message : String(err)
    }\n`;
    logStream.write(line);
    publishExecutionEvent(run.id as string, { type: 'log', line });
  }
}

/**
 * Builds the run's HTML report from its kept raw results when the runner did
 * not write one (the usual WebdriverIO setup writes raw results only, so no
 * run had a report). Uses the project's own Allure while the checkout's
 * node_modules is still in place. Best-effort: a missing report never
 * changes a run's result.
 */
async function buildRunReport(run: IExecutionRun, logStream: fs.WriteStream, projectDir: string): Promise<void> {
  if (!run.artifactsPath || run.reportPath) return;
  const results = path.join(run.artifactsPath, ALLURE_RESULTS_DIRNAME);
  let any = false;
  try {
    any = fs.readdirSync(results).some((f) => f.endsWith('-result.json'));
  } catch {
    return; // no raw results kept: nothing to build from
  }
  if (!any) return;
  const say = (line: string): void => {
    logStream.write(line);
    publishExecutionEvent(run.id as string, { type: 'log', line });
  };
  const dest = path.join(run.artifactsPath, ALLURE_REPORT_DIRNAME);
  const started = Date.now();
  const built = await generateRunReport(results, dest, [path.join(projectDir, 'node_modules')]);
  if (built.ok) {
    run.reportPath = dest;
    say(`report: built the Allure report from this run's results in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
  } else {
    say(`report: no Allure report: ${built.reason}\n`);
  }
}

/**
 * Says so in the run log when a Scenario Outline's example rows were merged
 * into one test (see `ScenarioDetail.mergedExamples`): the counts then
 * under-report, and the fix is in the feature file, not here.
 */
function warnMergedOutlines(run: IExecutionRun, logStream: fs.WriteStream): void {
  if (!run.artifactsPath) return;
  const merged = mergedOutlineTitles(readScenarioDetails(path.join(run.artifactsPath, ALLURE_RESULTS_DIRNAME)));
  if (merged.length === 0) return;
  const line =
    `results: ${merged.length} Scenario Outline(s) report every example row under one name, so they count as one test: ` +
    `${merged.slice(0, 5).join('; ')}. Put a <placeholder> from the Examples table in the scenario name to report each row separately.\n`;
  logStream.write(line);
  publishExecutionEvent(run.id as string, { type: 'log', line });
}

/**
 * Records the commit the run actually executed against.
 *
 * `branch` alone does not identify what ran: a branch moves, so two runs of
 * `main` a week apart are different code, and a re-run of an old run against
 * "the same branch" is a different thing entirely. The commit is what makes a
 * result reproducible.
 *
 * Best-effort and silent on failure — a run that tested the app successfully
 * must not be failed because a metadata read did not work.
 */
async function recordCommit(run: IExecutionRun, repoDir: string): Promise<void> {
  let out = '';
  const managed = supervisor.run({
    command: 'git',
    args: ['rev-parse', 'HEAD'],
    cwd: repoDir,
    timeoutMs: 10_000,
    onStdout: (chunk) => {
      out += chunk.toString();
    },
  });
  const outcome = await managed.result;
  const sha = out.trim();
  if (!isSuccess(outcome) || !/^[0-9a-f]{40}$/.test(sha)) return;
  if (run.snapshot) run.snapshot.commit = sha;
  await run.save();
}

/**
 * Written as the very last step of a cache snapshot. A cache directory only
 * counts as a hit when it carries this marker — see `isCompleteCache`.
 */
export const CACHE_COMPLETE_MARKER = '.mobilehub-cache-complete';

/** A cache entry is usable only if its snapshot finished. Existence alone is not enough. */
export function isCompleteCache(cacheDir: string): boolean {
  return fs.existsSync(path.join(cacheDir, CACHE_COMPLETE_MARKER));
}

/** True for an install command that empties node_modules before it runs (`npm ci`). Exported for testing. */
export function deletesNodeModules(setup: RunCommand | null | undefined): boolean {
  return setup?.command === 'npm' && setup.args[0] === 'ci';
}

/**
 * Moves a finished run's `node_modules` into the shared cache with one
 * rename, already marked complete, so an entry is whole the instant it
 * appears. Called when the run ends, never before the tests: the checkout
 * still needs the tree until then.
 *
 * Was a copy into a temp directory then a rename (and before that a direct
 * copy, whose half-written trees passed as hits: a production device farm in
 * this domain had every run with one key fail with `Cannot find module`
 * until the entry was deleted by hand). The marker-before-rename keeps that
 * guarantee; moving instead of copying removes a 37 to 50 s copy per run.
 * Returns whether the entry was stored. Exported for testing.
 */
export async function moveIntoCache(repoDir: string, cacheDir: string | null): Promise<boolean> {
  if (!cacheDir || isCompleteCache(cacheDir)) return false;
  const nodeModules = path.join(repoDir, 'node_modules');
  if (!fs.existsSync(nodeModules)) return false;
  try {
    await fs.promises.mkdir(path.dirname(cacheDir), { recursive: true });
    const meta: CacheMeta = { name: packageName(repoDir), platform: process.platform, node: process.version, savedAt: new Date().toISOString() };
    fs.writeFileSync(path.join(nodeModules, CACHE_META_FILE), JSON.stringify(meta));
    fs.writeFileSync(path.join(nodeModules, CACHE_COMPLETE_MARKER), new Date().toISOString());
    // A directory without the marker (a crash from before this design) is
    // debris in the way, not a cache.
    if (fs.existsSync(cacheDir) && !isCompleteCache(cacheDir)) fs.rmSync(cacheDir, { recursive: true, force: true });
    await fs.promises.rename(nodeModules, cacheDir);
    return true;
  } catch {
    // Another run with the same key stored its tree first, or the rename was
    // refused (a file held open). The cache is no worse than before; never
    // fail a run over a cache write.
    return false;
  }
}

async function runExecution(
  run: IExecutionRun,
  input: TriggerExecutionInput,
  automation: EffectiveConfig['automation'],
  appiumConfig?: EffectiveConfig['appium'],
): Promise<void> {
  const runId = run.id as string;
  // Synchronous, before the first await: the claim that preceded this call
  // and ownership must not be separated by a tick a cancel could land in.
  ownedRuns.add(runId);
  fs.mkdirSync(run.workspacePath, { recursive: true });
  fs.mkdirSync(path.dirname(run.logPath), { recursive: true });
  const logStream = fs.createWriteStream(run.logPath, { flags: 'a' });
  // Commands run in the workspace root unless a real repo gets cloned into
  // it below, in which case they move to run inside the checkout instead.
  let cwd = run.workspacePath;
  let cacheDir: string | null = null;
  // Set once the checkout's node_modules is exactly what its cache key
  // describes (taken from the cache, or installed by a successful setup), so
  // the end of the run may move it into the cache.
  let cacheable = false;
  // Built once the Appium endpoint is known, so the runner and the install
  // step share one environment and one redactor.
  let runEnv = buildRunEnvironment({ configured: automation.env, variant: run.variant, suite: run.suite });
  const redact = createRedactor(automation.env);

  try {
    // `queued → preparing` (and startedAt) was already written atomically by
    // `claimQueuedRun` — whoever reached this point owns the run.

    // Every stage funnels through this so a cancel, a spawn failure, a
    // timeout and a nonzero exit all reach *both* the stage record and the run
    // status. The previous code updated the stage only on the nonzero-exit
    // path, which is how a run could read "failed" with a stage stuck on
    // "running" forever (docs/LESSONS.md).
    const settleStage = async (
      stage: StageName,
      outcome: RunOutcome,
      kindOnFailure: FailureKind,
      classOnFailure: ErrorClass,
    ): Promise<boolean> => {
      if (isSuccess(outcome)) {
        await setStage(run, stage, 'done');
        return true;
      }
      if (outcome.kind === 'cancelled' || cancelledRuns.has(runId)) {
        await setStage(run, stage, 'error', 'cancelled');
        await setStatus(run, 'cancelled');
        return false;
      }
      // A spawn failure or timeout is never the application's fault, whichever
      // stage it happened in — it is infrastructure, and must not be counted
      // against a suite's pass rate.
      const kind =
        outcome.kind === 'spawn-failed' || outcome.kind === 'timeout' ? 'infra' : kindOnFailure;
      // A timeout in the test command is the run-length cap; earlier stages
      // time out on the network (clone, package fetch).
      const errorClass: ErrorClass =
        outcome.kind === 'timeout'
          ? stage === 'execute'
            ? 'run_timeout'
            : 'network_timeout'
          : outcome.kind === 'spawn-failed'
            ? 'unknown'
            : classOnFailure;
      await setStage(run, stage, 'error', describeOutcome(outcome));
      await failRun(run, kind, errorClass);
      return false;
    };

    if (automation.repoUrl && !cancelledRuns.has(runId)) {
      const repoDir = path.join(run.workspacePath, 'repo');
      await setStage(run, 'pulling', 'running');
      // A worktree of the shared bare repo, not a fresh clone per run.
      const cloneOutcome = await checkoutWorktree(automation.repoUrl, input.branch, repoDir, (cmd, cwd) =>
        runCommand(cmd, cwd, logStream, runId),
      );
      // Cloning is the hub's own plumbing — a failure here says nothing about
      // the app under test.
      if (!(await settleStage('pulling', cloneOutcome, 'infra', 'checkout_failed'))) return;
      cwd = repoDir;
      await recordCommit(run, repoDir);

      await setStage(run, 'restoring_cache', 'running');
      const runnerPkg = runnerModule(automation.runner);
      const restored = await restoreCache(run, repoDir, logStream, () => cancelledRuns.has(runId), {
        // `npm ci` deletes node_modules first, so a partial seed is wasted on it.
        seed: Boolean(input.setup) && !deletesNodeModules(input.setup),
        loadCheck: runnerPkg ? () => runnerLoads(repoDir, runnerPkg) : null,
      });
      cacheDir = restored.cacheDir;
      cacheable = restored.taken;
      await run.save(); // persist cacheKey set inside restoreCache
      if (!restored.completed) {
        await setStage(run, 'restoring_cache', 'error', 'cancelled');
        await setStatus(run, 'cancelled');
        return;
      }
      await setStage(run, 'restoring_cache', 'done');
    }

    // The cache key covers package.json, the lockfile, the platform and Node,
    // so an exact hit is what `npm ci` would build: running it would only
    // delete the tree and download it again.
    if (cacheable && deletesNodeModules(input.setup) && !cancelledRuns.has(runId)) {
      const line = 'installing: skipped, node_modules came from the cache for this exact lockfile\n';
      logStream.write(line);
      publishExecutionEvent(runId, { type: 'log', line });
      await setStage(run, 'installing', 'skipped');
    } else if (input.setup && !cancelledRuns.has(runId)) {
      await setStage(run, 'installing', 'running');
      const gotSlot = await acquirePrepSlot(
        () => cancelledRuns.has(runId),
        (line) => {
          logStream.write(line);
          publishExecutionEvent(runId, { type: 'log', line });
        },
      );
      if (!gotSlot) {
        await setStage(run, 'installing', 'error', 'cancelled');
        await setStatus(run, 'cancelled');
        return;
      }
      try {
        let tail = '';
        const keepTail = (text: string): void => {
          tail = (tail + text).slice(-20_000);
        };
        const setupContext = {
          env: installEnvironment(runEnv),
          redact,
          onOutput: keepTail,
          timeoutMs: env.EXECUTION_INSTALL_TIMEOUT_MINUTES * 60_000,
        };
        let setupOutcome = await runCommand(input.setup, cwd, logStream, runId, setupContext);
        // A registry serving stale metadata answers ETARGET for a version it
        // does publish; the same install usually works a moment later. Once,
        // and only for that error: any other failure is real.
        if (!supervisor.isSuccess(setupOutcome) && !cancelledRuns.has(runId) && isStaleRegistryError(tail)) {
          const line = '\n[mobile-hub] Dependency install hit ETARGET (stale registry metadata); retrying once.\n';
          logStream.write(line);
          publishExecutionEvent(runId, { type: 'log', line });
          tail = '';
          setupOutcome = await runCommand(input.setup, cwd, logStream, runId, setupContext);
        }
        // Dependency install failing is an environment problem, not a test result.
        if (!(await settleStage('installing', setupOutcome, 'infra', 'dependency_install_failed'))) return;
      } finally {
        releasePrepSlot();
      }
      cacheable = true;
    }

    if (run.buildId && !cancelledRuns.has(runId)) {
      await setStage(run, 'app_preflight', 'running');
      const preflight = await ensureAppOnDevice({
        buildId: run.buildId.toString(),
        machineId: run.machineId,
        udid: run.deviceUdid,
        triggeredBy: run.triggeredBy,
        runId,
        log: (line) => {
          logStream.write(line);
          publishExecutionEvent(runId, { type: 'log', line });
        },
        isCancelled: () => cancelledRuns.has(runId),
      });
      if (!preflight.ok) {
        await setStage(run, 'app_preflight', 'error', preflight.message);
        if (preflight.errorClass === 'cancelled') await setStatus(run, 'cancelled');
        // Not the app's fault either way: the build or the install is the problem.
        else await failRun(run, 'infra', preflight.errorClass);
        return;
      }
      await setStage(run, 'app_preflight', 'done');
    }

    if (cancelledRuns.has(runId)) {
      await setStage(run, 'execute', 'error', 'cancelled');
      await setStatus(run, 'cancelled');
      return;
    }

    await setStatus(run, 'running');
    await setStage(run, 'execute', 'running');

    // A system dialog already over the screen ("system isn't responding")
    // makes every selector miss: say so now rather than run a suite that
    // fails for a reason that has nothing to do with the app.
    const blockedBefore = await systemDialogOnScreen({ machineId: run.machineId, deviceUdid: run.deviceUdid, runId });
    if (blockedBefore) {
      await setStage(run, 'execute', 'error', `Android is showing "${blockedBefore}" over the screen; dismiss it on the device and run again.`);
      await failRun(run, 'infra', 'device_blocked');
      return;
    }

    // Before the suite: the device settings it depends on, each read back,
    // then a pause for the UI. A setting that does not take is the device's
    // fault, never the app's.
    if (run.deviceState && Object.keys(run.deviceState).length > 0) {
      const device = await getDevice(input.deviceUdid, input.machineId).catch(() => null);
      if (device?.platform === 'ios') {
        const line = 'device state: not applied, the agent can set it on Android only\n';
        logStream.write(line);
        publishExecutionEvent(runId, { type: 'log', line });
      } else {
        const failure = await applyRunDeviceState(
          { machineId: run.machineId, deviceUdid: run.deviceUdid, runId },
          run.deviceState as DeviceState,
          (line) => {
            logStream.write(line);
            publishExecutionEvent(runId, { type: 'log', line });
          },
          () => cancelledRuns.has(runId),
        );
        if (failure === 'cancelled' || cancelledRuns.has(runId)) {
          await setStage(run, 'execute', 'error', 'cancelled');
          await setStatus(run, 'cancelled');
          return;
        }
        if (failure) {
          await setStage(run, 'execute', 'error', `Device state not applied: ${failure}`);
          await failRun(run, 'infra', 'device_state_failed');
          return;
        }
      }
    }
    await boardWrite('execute', markRunScenarios(run, 'executing'));

    // Started here rather than at trigger time: the server is only needed for
    // the suite itself, and a run that fails while cloning should not have
    // spun one up. Failing to get one is infrastructure, never a test result.
    if (appiumConfig?.enabled) {
      // Narrowed below when the failure is the build rather than Appium.
      let setupClass: ErrorClass = 'appium_session';
      try {
        const device = await getDevice(input.deviceUdid, input.machineId);
        if (device) {
          // Cheap and up front: a missing driver otherwise surfaces only after
          // the runner has started and tried to open a session.
          await assertDriverInstalled(device.platform);
          const endpoint = await ensureAppiumServer(device, {
            appium: appiumConfig,
          } as EffectiveConfig);
          const line = `Appium ready at ${endpoint.baseUrl} for ${device.udid}\n`;
          logStream.write(line);
          publishExecutionEvent(runId, { type: 'log', line });
          // The app under test, when the run named a build. Without this the
          // suite opens a session against whatever is already on screen and
          // every selector misses — which is exactly how a fully-working
          // pipeline still failed with NoSuchElementError.
          const build = run.buildId ? await getBuild(run.buildId.toString()) : null;
          if (run.buildId && !build?.artifactPath) {
            setupClass = 'build_missing';
            throw new Error(
              `Build ${run.buildId.toString()} has no local artifact to run against — re-fetch it before running.`,
            );
          }

          runEnv = buildRunEnvironment({
            configured: automation.env,
            appium: endpoint,
            device: {
              udid: device.udid,
              name: device.name,
              platform: device.platform,
              osVersion: device.osVersion,
            },
            appPath: build?.artifactPath ?? undefined,
            runId,
            variant: run.variant,
            suite: run.suite,
          });
        }
      } catch (err) {
        await setStage(run, 'execute', 'error', err instanceof Error ? err.message : String(err));
        await failRun(run, 'infra', setupClass);
        return;
      }
    }

    // Results already sitting in the checkout — committed to the test repo, or
    // left by an earlier tool run in the same tree — would otherwise be read
    // back as *this* run's results: wrong numbers, or a run that executed
    // nothing still showing a full suite. Only what this run writes counts.
    for (const dir of [
      ...resultsDirCandidates(run.workspacePath),
      ...reportDirCandidates(run.workspacePath),
    ]) {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    // Each scenario onto the board as the runner reports it. One write at a
    // time: a slow database skips a tick rather than stacking writes.
    const live = createLiveResultsReader(resultsDirCandidates(run.workspacePath));
    let liveBusy = false;
    const liveTimer = setInterval(() => {
      if (liveBusy) return;
      const cases = live.poll();
      if (cases.length === 0) return;
      liveBusy = true;
      void boardWrite('live', applyLiveResults(run, cases)).finally(() => (liveBusy = false));
    }, LIVE_RESULTS_POLL_MS);
    // Cinema: frames of the device while the suite runs, for a replay.
    const recorder = startFrameRecorder(run);
    let runOutcome: Awaited<ReturnType<typeof runCommand>>;
    try {
      runOutcome = await runCommand(input.run, cwd, logStream, runId, {
        env: runEnv,
        redact,
        timeoutMs: env.EXECUTION_MAX_RUN_MINUTES * 60_000,
      });
    } finally {
      clearInterval(liveTimer);
      recorder.stop();
    }

    // The only stage whose nonzero exit is a genuine *test* result, unless a
    // system dialog was covering the app: then every miss was the device's.
    let blockedAfter: string | null = null;
    if (runOutcome.kind === 'exited' && !isSuccess(runOutcome) && !cancelledRuns.has(runId)) {
      blockedAfter = await systemDialogOnScreen({ machineId: run.machineId, deviceUdid: run.deviceUdid, runId });
      if (blockedAfter) {
        const line = `device: Android is showing "${blockedAfter}" over the screen; the failures are counted as the device's, not the app's\n`;
        logStream.write(line);
        publishExecutionEvent(runId, { type: 'log', line });
      }
    }
    if (!(await settleStage('execute', runOutcome, blockedAfter ? 'infra' : 'test', blockedAfter ? 'device_blocked' : 'test_assertion'))) return;

    // Exit 0 is not a pass if nothing ran. A tag or suite filter that matches
    // no tests makes the runner exit cleanly, and reporting that as green is
    // a wrong result. Only decidable when the runner wrote Allure results at
    // all — a project not using Allure gives no signal, so it is left alone.
    if (ranZeroTests(run.workspacePath)) {
      await setStage(
        run,
        'execute',
        'error',
        'The runner exited cleanly but executed no tests — the suite/tag filter matched nothing.',
      );
      await failRun(run, 'precondition', 'no_tests_matched');
      return;
    }
    await setStatus(run, 'passed');
  } catch (err) {
    publishExecutionEvent(runId, {
      type: 'log',
      line: `orchestration error: ${err instanceof Error ? err.message : String(err)}`,
    });
    // An exception in the orchestrator itself is infrastructure by definition.
    await failRun(run, 'infra', 'unknown');
  } finally {
    await setStage(run, 'collecting', 'running').catch(() => {});
    // First of all, before anything can fail or the workspace is removed:
    // keep the runner's raw results. They are the only source a result can be
    // rebuilt from later, and they used to be read in place and then deleted
    // with the workspace.
    await persistAllureResults(run, logStream);
    // Before `run.save()` so `reportPath` is persisted by it, and before the
    // workspace is removed below — the report lives inside the workspace until
    // this copies it out. Both orderings are load-bearing.
    await collectAllureReport(run, logStream);
    // Before the dependencies are moved to the cache below: it runs the
    // project's own Allure from them.
    await buildRunReport(run, logStream, cwd);
    // Before `run.save()` and before the workspace is removed, for the same
    // two reasons as the report above.
    collectTestSummary(run, logStream);
    warnMergedOutlines(run, logStream);
    // Before the workspace is removed below. Only when the package files are
    // unchanged since the key was taken: a run that edited them holds a tree
    // for some other key.
    if (cacheable && run.cacheKey && computeCacheKey(cwd) === run.cacheKey && (await moveIntoCache(cwd, cacheDir))) {
      logStream.write(`saving_cache: node_modules kept for the next run (${run.cacheKey})\n`);
    }

    // Appium servers here are one-per-device and long-lived (reused across
    // many runs), so killing this run's process tree does not close any
    // WebDriver session it opened — that session lives inside a server this
    // run doesn't own. Left alone, the *next* run's session-creation fails
    // against a server that looks perfectly healthy. Best-effort: a device
    // this run never got as far as reaching an Appium session for (e.g.
    // cancelled during `pulling`) has nothing to clean up here.
    if (appiumConfig?.enabled) {
      const device = await getDevice(input.deviceUdid, input.machineId).catch(() => null);
      if (device)
        await closeActiveSessions(device, { appium: appiumConfig } as EffectiveConfig).catch(
          () => undefined,
        );
    }

    run.endedAt = new Date();
    await run.save();
    await boardWrite('settle', settleRunScenarios(run));
    logStream.end();
    runningProcesses.delete(runId);
    cancelledRuns.delete(runId);
    ownedRuns.delete(runId);
    // The device first, the disk after: removing a workspace with a
    // node_modules tree takes seconds, and a hub restart in that window left
    // the device locked to a finished run until the lock TTL ran out.
    // isAdmin: true — a system-initiated release must succeed regardless of
    // ownership edge cases; this is cleanup, not a user-initiated unlock.
    await releaseLock(input.deviceUdid, input.triggeredBy, true, input.machineId);
    // The workspace holds a full git clone plus a copied node_modules, so
    // leaving it behind grew the disk without bound. Safe to remove only
    // because run.log now lives under artifactsPath, outside this tree.
    // Best-effort: a locked file on Windows must not turn a passing run into
    // a failure at the very last step.
    try {
      fs.rmSync(run.workspacePath, { recursive: true, force: true });
    } catch (err) {
      publishExecutionEvent(runId, {
        type: 'log',
        line: `workspace cleanup failed (harmless, will be retried by a future sweep): ${
          err instanceof Error ? err.message : String(err)
        }\n`,
      });
    }
    await setStage(run, 'collecting', 'done').catch(() => {});
  }
}

export async function cancelExecutionRun(id: string): Promise<IExecutionRun | null> {
  const run = await ExecutionRun.findById(id);
  if (!run) return null;
  if (!(['queued', 'preparing', 'running'] as RunStatus[]).includes(run.status)) {
    throw new RunNotCancellableError(run.status);
  }

  // A queued run has no process to kill and never acquired the device lock —
  // `dispatchQueuedRuns` is what would otherwise start it, so removing it
  // from the queue is just setting its own status directly, not signalling a
  // live orchestration the way the running/preparing path below does.
  if (run.status === 'queued') {
    // Atomic: only wins if the run is *still* queued. If the dispatcher
    // claimed it a moment ago, this matches nothing and the run is cancelled
    // through the in-flight path below instead — rather than being written
    // `cancelled` while it goes on executing, which is what a read-then-save
    // here allowed.
    const endedAt = new Date();
    const result = await ExecutionRun.updateOne(
      { _id: run._id, status: 'queued' },
      { $set: { status: 'cancelled', endedAt } },
    );
    if (result.modifiedCount > 0) {
      run.status = 'cancelled';
      run.endedAt = endedAt;
      publishExecutionEvent(id, { type: 'status', status: 'cancelled' });
      return run;
    }
  }

  // Not executing here (an orphan a restart left behind, or a run that ended
  // between the read above and now): there is no orchestration to signal, so
  // signalling one did nothing and left the id in `cancelledRuns` forever.
  // Write the cancel directly instead — refused if it already finished.
  if (!ownedRuns.has(id)) {
    await setStatus(run, 'cancelled');
    return run;
  }

  cancelledRuns.add(id);
  // Kills the whole process tree, not just the direct child — a test runner
  // is npm -> node -> wdio -> ..., and orphaning the tail leaves a process
  // still holding the device. See common/process-supervisor.ts.
  runningProcesses.get(id)?.cancel();
  return run;
}

export async function listExecutionRuns(filters: {
  project?: string;
  status?: string;
  deviceUdid?: string;
  /**
   * Scopes `deviceUdid` to one host: an emulator serial like `emulator-5554`
   * repeats across hosts, so a udid alone would merge different devices' runs.
   */
  machineId?: string;
  /** Lets an analytics suite breakdown link straight to the runs behind a number. */
  suite?: string;
  variant?: string;
  /** The runs of one multi-variant trigger. */
  group?: string;
}): Promise<IExecutionRun[]> {
  const query: Record<string, unknown> = {};
  if (filters.project) query.project = filters.project;
  if (filters.status) query.status = filters.status;
  if (filters.machineId) query.machineId = filters.machineId;
  if (filters.deviceUdid) query.deviceUdid = filters.deviceUdid;
  if (filters.suite) query.suite = filters.suite;
  if (filters.variant) query.variant = filters.variant;
  if (filters.group) query.groupId = filters.group;
  return ExecutionRun.find(query).sort({ createdAt: -1 });
}

export async function getExecutionRun(id: string): Promise<IExecutionRun | null> {
  return ExecutionRun.findById(id);
}

/** Runs currently in flight on this machine — for host diagnostics, not the run list itself. */
/** Runs the given executor is working on now (the hub's own runs: `executor.machineId` = HUB_MACHINE_ID). */
export async function getActiveRunCountForExecutor(machineId: string): Promise<number> {
  return ExecutionRun.countDocuments({
    'executor.machineId': machineId,
    status: { $in: ['queued', 'preparing', 'running'] },
  });
}

export async function getActiveRunCountForMachine(machineId: string): Promise<number> {
  return ExecutionRun.countDocuments({
    machineId,
    status: { $in: ['queued', 'preparing', 'running'] },
  });
}

/**
 * Cleans up any run left mid-flight by a backend crash/restart — the other
 * half of backend/CLAUDE.md's "guaranteed cleanup on success, failure, AND
 * on backend restart" gotcha (the finally-block above handles the first two).
 * Call once at server startup, before accepting traffic.
 */
/**
 * Deletes workspaces belonging to runs that are already finished.
 *
 * Runs clean up after themselves now, but only since that was built — this
 * clears the backlog left by every run that finished before it, which on a
 * developer machine was hundreds of directories each holding a git clone and a
 * copied `node_modules`. Also catches anything a crash left behind, since a
 * process killed mid-run never reaches its own `finally`.
 *
 * Deliberately conservative: a directory is removed only when it maps to a run
 * that exists and has ended. An unrecognised directory is left alone rather
 * than assumed to be junk — `EXECUTIONS_DIR` also holds the shared `.cache`,
 * which must survive.
 */
export async function sweepFinishedWorkspaces(): Promise<number> {
  if (!fs.existsSync(env.EXECUTIONS_DIR)) return 0;

  const entries = fs.readdirSync(env.EXECUTIONS_DIR, { withFileTypes: true });
  const candidates = entries
    .filter((e) => e.isDirectory() && Types.ObjectId.isValid(e.name))
    .map((e) => e.name);
  if (candidates.length === 0) return 0;

  const known = await ExecutionRun.find({ _id: { $in: candidates } }).select('_id status');
  const statusById = new Map(known.map((r) => [r.id as string, r.status]));

  const removable = candidates.filter((id) => {
    const status = statusById.get(id);
    if (status) return (['passed', 'failed', 'cancelled'] as RunStatus[]).includes(status);

    // No record at all. Usually the database was reset while the disk was not,
    // which leaves workspaces nothing will ever claim — the actual cause of the
    // backlog here. Guarded by age because a run creates its directory around
    // the same moment as its record, and sweeping a starting run's workspace
    // would break it; nothing legitimately sits recordless for an hour.
    const dir = path.join(env.EXECUTIONS_DIR, id);
    try {
      return Date.now() - fs.statSync(dir).mtimeMs > ORPHAN_WORKSPACE_GRACE_MS;
    } catch {
      return false;
    }
  });

  let removed = 0;
  for (const id of removable) {
    try {
      fs.rmSync(path.join(env.EXECUTIONS_DIR, id), { recursive: true, force: true });
      removed += 1;
    } catch {
      // A locked file on Windows just means this one waits for the next boot;
      // failing startup over reclaimable disk space would be worse.
    }
  }
  return removed;
}

export async function recoverOrphanedRuns(
  appiumConfig?: EffectiveConfig['appium'],
): Promise<number> {
  const orphaned = await ExecutionRun.find({ status: { $in: ['queued', 'preparing', 'running'] } });
  for (const run of orphaned) {
    // Whatever the runner finished before the restart is kept: its results
    // are still in the workspace (recovery runs before the workspace sweep).
    const summary = await repairRunFromResults(run);
    const failedTests = summary ? summary.failed + summary.broken : 0;
    const runningStage = run.stages.find((s) => s.status === 'running');
    if (runningStage) {
      runningStage.status = 'error';
      runningStage.error = summary
        ? `Backend restarted mid-run; results recovered for ${summary.total} test(s), ${failedTests} failed`
        : 'Backend restarted mid-run';
      runningStage.endedAt = new Date();
    }
    run.status = 'failed';
    // A restart is infrastructure, not a test result. But tests that had
    // already failed did fail, and blanket-classing those as a restart would
    // hide a real regression behind an infra excuse. A run whose recovered
    // tests all passed is still not called passed: the rest never ran.
    run.failureKind = failedTests > 0 ? 'test' : 'infra';
    run.errorClass = failedTests > 0 ? 'test_assertion' : 'hub_restarted';
    run.endedAt = new Date();
    await run.save();
    await boardWrite('recover', settleRunScenarios(run));
    await releaseLock(run.deviceUdid, run.triggeredBy, true, run.machineId);
    // Same reason as runExecution's own finally block: a backend restart kills
    // this process's runner children, but not a session left open inside a
    // device's long-lived, separately-running Appium server.
    if (appiumConfig?.enabled) {
      const device = await getDevice(run.deviceUdid, run.machineId).catch(() => null);
      if (device)
        await closeActiveSessions(device, { appium: appiumConfig } as EffectiveConfig).catch(
          () => undefined,
        );
    }
  }
  return orphaned.length;
}

/**
 * Removes `<key>.tmp-*` snapshot directories left in the npm cache by a
 * process that died mid-copy (the old copy-based snapshot cleaned up its own temp dir
 * in `finally`, which a crash or kill never reaches). They are never read —
 * restore only trusts the completion marker — but each one is a full
 * `node_modules` copy, so left alone they fill the disk. The production farm
 * this design came from listed exactly this as an open item.
 *
 * Boot-only: at that point no run in this process can be writing a snapshot.
 * Returns how many were removed.
 */
export async function sweepStaleCacheSnapshots(
  cacheRoot = path.join(env.EXECUTIONS_DIR, '.cache'),
): Promise<number> {
  let entries: string[];
  try {
    entries = await fs.promises.readdir(cacheRoot);
  } catch {
    return 0; // no cache yet
  }
  const stale = entries.filter((name) => /\.tmp-\d+-[0-9a-f]+$/.test(name));
  await Promise.all(
    stale.map((name) =>
      fs.promises.rm(path.join(cacheRoot, name), { recursive: true, force: true }),
    ),
  );
  return stale.length;
}

export interface VariantGroupResult {
  groupId: string;
  runs: IExecutionRun[];
  /** Variants whose run could not be started (a duplicate already in flight, say); the others still run. */
  failed: { variant: string; code: string; message: string }[];
}

/**
 * One trigger, several variants: one run per variant, sharing a `groupId`
 * (on one device they queue behind each other). Every variant is checked
 * before any run is created, so a typo starts nothing; a run that cannot
 * start once creation is under way (a duplicate already in flight) is
 * reported and the rest go ahead.
 */
export async function triggerVariantGroup(
  input: Omit<TriggerExecutionInput, 'variant' | 'groupId'>,
  variants: string[],
  automation: EffectiveConfig['automation'] = PLATFORM_DEFAULTS.automation,
  appiumConfig?: EffectiveConfig['appium'],
  project?: ProjectConfig,
): Promise<VariantGroupResult> {
  if ((project?.variants ?? []).length === 0) {
    throw new ValidationError(`${project?.displayName ?? input.project} declares no variants to run together.`, 'VARIANT_NOT_DECLARED');
  }
  const resolved = [...new Set(variants.map((v) => resolveRunVariant(project, v) as string))];
  const groupId = new Types.ObjectId().toString();
  const runs: IExecutionRun[] = [];
  const failed: VariantGroupResult['failed'] = [];
  for (const variant of resolved) {
    try {
      runs.push(await triggerExecutionRun({ ...input, variant, groupId }, automation, appiumConfig, project));
    } catch (err) {
      const e = err as { code?: string; message?: string };
      if (runs.length === 0 && resolved.length === 1) throw err;
      failed.push({ variant, code: e.code ?? 'TRIGGER_FAILED', message: e.message ?? String(err) });
    }
  }
  if (runs.length === 0) {
    throw new ConflictError(`No run could be started: ${failed.map((f) => `${f.variant}: ${f.message}`).join('; ')}`, 'GROUP_NOT_STARTED');
  }
  return { groupId, runs, failed };
}

/**
 * A project with variants needs one per run, and only a declared one; a
 * project without them takes none. Checked at trigger time so a typo is a 400
 * now rather than a suite running against the wrong target minutes later.
 */
export function assertVariantAllowed(project: ProjectConfig | undefined, variant: string | undefined): void {
  resolveRunVariant(project, variant);
}

/**
 * `assertVariantAllowed`, returning the declared spelling: "BrandA",
 * "brand_a" and "brand-a" all name a declared "brand-a" (see
 * config/variants.ts), and the run stores the declared one.
 */
export function resolveRunVariant(project: ProjectConfig | undefined, variant: string | undefined): string | undefined {
  const declared = project?.variants ?? [];
  const name = project?.displayName ?? 'This project';
  if (declared.length === 0) {
    if (variant) {
      throw new ValidationError(
        `${name} declares no variants, so a run cannot name one ('${variant}').`,
        'VARIANT_NOT_DECLARED',
      );
    }
    return undefined;
  }
  if (!variant) {
    throw new ValidationError(
      `${name} declares variants; pick one of: ${declared.join(', ')}.`,
      'VARIANT_REQUIRED',
    );
  }
  const match = matchDeclaredVariant(declared, variant);
  if (!match) {
    throw new ValidationError(
      `Unknown variant '${variant}'. Declared: ${declared.join(', ')}.`,
      'VARIANT_UNKNOWN',
    );
  }
  return match;
}

/**
 * Bounds concurrent dependency installs on this hub (EXECUTION_PREP_CONCURRENCY).
 * Not FIFO: a waiter re-checks on a short interval, which keeps a cancel
 * responsive without a waiter queue to clean up. Exported for tests.
 */
let prepActive = 0;
const PREP_POLL_MS = 500;

export async function acquirePrepSlot(isCancelled: () => boolean, log?: (line: string) => void): Promise<boolean> {
  let announced = false;
  while (prepActive >= env.EXECUTION_PREP_CONCURRENCY) {
    if (isCancelled()) return false;
    if (!announced) {
      log?.(`Waiting for a dependency-install slot (${prepActive} of ${env.EXECUTION_PREP_CONCURRENCY} in use)\n`);
      announced = true;
    }
    await new Promise((r) => setTimeout(r, PREP_POLL_MS));
  }
  if (isCancelled()) return false;
  prepActive += 1;
  return true;
}

export function releasePrepSlot(): void {
  prepActive = Math.max(0, prepActive - 1);
}

/** Test-only view of the counter. */
/** Whether this process is running the run's test command right now. For tests that must act mid-run. */
export function hasRunningProcess(runId: string): boolean {
  return runningProcesses.has(runId);
}

export function prepSlotsInUse(): number {
  return prepActive;
}

/**
 * Rebuilds a run's test summary from its raw results, keeping a durable copy
 * of them first. Repair only: it never changes a run's status and never
 * fails anything for results being absent (returns null).
 *
 * Used by restart recovery, so tests a runner finished before the hub went
 * down keep their outcome, and by the resync route, so a run can be
 * re-derived after a summarizer fix.
 */
export async function repairRunFromResults(run: IExecutionRun): Promise<IExecutionRun['testSummary']> {
  let logStream: fs.WriteStream | null = null;
  try {
    if (run.logPath) {
      fs.mkdirSync(path.dirname(run.logPath), { recursive: true });
      logStream = fs.createWriteStream(run.logPath, { flags: 'a' });
      // A log that cannot be appended to must not crash the process.
      logStream.on('error', () => {});
    }
    const sink = logStream ?? fs.createWriteStream(os.devNull);
    await persistAllureResults(run, sink);
    collectTestSummary(run, sink);
    if (!logStream) sink.end();
    return run.testSummary ?? null;
  } finally {
    logStream?.end();
  }
}

/**
 * Re-derives a finished run's test summary from its kept raw results, for
 * example after a fix to the summarizer. Never touches status: a recorded
 * outcome stays recorded. In-flight runs are refused, since their results
 * are still being written. `resynced: false` means there were no results to
 * read, which is not an error.
 */
export async function resyncExecutionRun(id: string): Promise<{ run: IExecutionRun; resynced: boolean }> {
  const run = await ExecutionRun.findById(id);
  if (!run) throw new NotFoundError('Execution run not found');
  if (!TERMINAL_STATUSES.includes(run.status)) {
    throw new ConflictError('Only a finished run can be resynced; this one is still in flight.', 'RUN_IN_FLIGHT');
  }
  const summary = await repairRunFromResults(run);
  if (!summary) return { run, resynced: false };
  // Field-level write, not run.save(): only the summary changes.
  await ExecutionRun.updateOne({ _id: run._id }, { $set: { testSummary: summary } });
  // Repair only: replays the results onto the board without overwriting newer ones.
  await boardWrite('resync', settleRunScenarios(run));
  return { run, resynced: true };
}

/**
 * Boot-time repair of the shared repos (see repo-checkout.ts). Git output goes
 * nowhere: there is no run to log it to, and a failure here must not stop
 * the hub from starting.
 */
/**
 * Whether the runner's package loads from this checkout's node_modules, in a
 * separate Node process (the project's code never runs inside the hub).
 * Exported for testing.
 */
export async function runnerLoads(repoDir: string, pkg: string): Promise<boolean> {
  const proc = supervisor.run({
    command: process.execPath,
    args: ['-e', `require(${JSON.stringify(pkg)})`],
    cwd: repoDir,
    // Only what Node itself needs to start (it aborts on Windows without the
    // system and temp directories); none of the hub's own settings.
    env: Object.fromEntries(
      ['PATH', 'Path', 'SystemRoot', 'SystemDrive', 'windir', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']
        .filter((k) => process.env[k] !== undefined)
        .map((k) => [k, process.env[k]]),
    ),
    timeoutMs: 60_000,
  });
  return isSuccess(await proc.result);
}

export async function cleanupSharedReposAtBoot(): Promise<number> {
  return cleanupSharedRepos(async (cmd, cwd) => {
    const proc = supervisor.run({ command: cmd.command, args: cmd.args, cwd, timeoutMs: 60_000 });
    return proc.result;
  });
}

