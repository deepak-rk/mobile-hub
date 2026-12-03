import { EventEmitter } from 'events';
import mongoose, { Types } from 'mongoose';
import { ExecutionRun } from '../execution/execution-run.model';
import * as fs from 'fs';
import * as path from 'path';
import { env } from '../../config/env';
import type { DeviceState } from '../../config/org-config.schema';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../common/errors/app-error';
import { describeAction, READ_ONLY_ACTIONS, type DeviceAction, type ScreenState } from '../../common/device-actions';
import { resolveDevice } from '../devices/devices.service';
import { deviceKey, getActiveInstallDeviceKeys } from '../device-installs/install-runs.service';
import { Host } from '../hosts/host.model';
import { DeviceJob, FINAL_JOB_STATUSES, IDeviceJob } from './device-job.model';

/** A queued job nobody claimed in this long is not run at all: a tap from a minute ago is no longer wanted. */
export const CLAIM_TIMEOUT_MS = 60_000;
/** A claimed job the agent has not reported back on in this long is timed out (its late result is still kept). */
export const RUN_TIMEOUT_MS = 60_000;
const MAX_TEXT = 2000;
const MAX_LIST_TEXT = 64_000;

// Wakes an agent waiting in `waitForJob` the moment a job for its host is
// queued. In-process only: with several hub instances a waiting agent on
// another instance finds the job on its next poll instead.
const jobEvents = new EventEmitter();
jobEvents.setMaxListeners(0);

export interface CreateDeviceJobInput {
  deviceUdid: string;
  machineId?: string;
  action: DeviceAction;
  userId: string;
  idempotencyKey?: string;
  dryRun?: boolean;
}

export interface DryRunResult {
  dryRun: true;
  machineId: string;
  deviceUdid: string;
  wouldRun: string;
}

/**
 * Queues an action for a phone, or with `dryRun` runs every check and stops
 * short of queueing. The person must hold the phone (its lock), and nothing
 * else may be using it: a test run holds the same lock, and an install, which
 * takes no lock, is checked separately. One phone, one owner at a time.
 */
/** `reused`: an earlier request with the same Idempotency-Key already made this job. */
export interface CreatedJob {
  job: IDeviceJob;
  reused: boolean;
}

export async function createDeviceJob(input: CreateDeviceJobInput): Promise<CreatedJob | DryRunResult> {
  if (input.idempotencyKey && !input.dryRun) {
    const existing = await DeviceJob.findOne({ requestedBy: input.userId, idempotencyKey: input.idempotencyKey });
    if (existing) return { job: existing, reused: true };
  }

  const device = await resolveDevice(input.deviceUdid, input.machineId);
  if (!device) throw new NotFoundError('Device not found');
  if (device.platform !== 'android') {
    throw new ConflictError('Remote control supports Android phones only, for now.', 'UNSUPPORTED_PLATFORM');
  }
  if (device.status === 'offline' || device.status === 'unreachable') {
    throw new ConflictError('The device is not connected.', 'DEVICE_OFFLINE');
  }
  // A read-only action changes nothing a run or an install depends on.
  if (!READ_ONLY_ACTIONS.has(input.action.kind)) {
    if (device.lock?.reason?.startsWith('execution:')) {
      throw new ConflictError('A test run is using this device.', 'DEVICE_BUSY');
    }
    if (!device.lock || device.lock.heldBy !== input.userId) {
      throw new ConflictError('Take the device (lock it) before controlling it.', 'DEVICE_NOT_HELD');
    }
    if ((await getActiveInstallDeviceKeys()).has(deviceKey(device.machineId, device.udid))) {
      throw new ConflictError('An install is in progress on this device.', 'DEVICE_BUSY');
    }
  }

  if (input.dryRun) {
    return { dryRun: true, machineId: device.machineId, deviceUdid: device.udid, wouldRun: describeAction(input.action) };
  }

  let job: IDeviceJob;
  try {
    job = await DeviceJob.create({
      machineId: device.machineId,
      deviceUdid: device.udid,
      action: input.action,
      requestedBy: input.userId,
      idempotencyKey: input.idempotencyKey ?? null,
    });
  } catch (err) {
    // Two requests with the same key at once: the second gets the first's job.
    if ((err as { code?: number }).code === 11000 && input.idempotencyKey) {
      const existing = await DeviceJob.findOne({ requestedBy: input.userId, idempotencyKey: input.idempotencyKey });
      if (existing) return { job: existing, reused: true };
    }
    throw err;
  }
  jobEvents.emit(job.machineId);
  return { job, reused: false };
}

/** The oldest queued job for a host, claimed atomically, or null. Never one past its claim timeout. */
export async function claimNextJob(machineId: string, now = new Date()): Promise<IDeviceJob | null> {
  return DeviceJob.findOneAndUpdate(
    { machineId, status: 'queued', createdAt: { $gt: new Date(now.getTime() - CLAIM_TIMEOUT_MS) } },
    { $set: { status: 'running', startedAt: now } },
    { sort: { createdAt: 1 }, new: true },
  );
}

/** Long-poll for the agent: a job as soon as one is queued for its host, or null after `waitMs`. */
export async function waitForJob(machineId: string, waitMs: number): Promise<IDeviceJob | null> {
  const ready = await claimNextJob(machineId);
  if (ready || waitMs <= 0) return ready;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      jobEvents.off(machineId, done);
      resolve();
    };
    const timer = setTimeout(done, waitMs);
    jobEvents.once(machineId, done);
  });
  return claimNextJob(machineId);
}

export interface DeviceJobReport {
  status: 'succeeded' | 'failed';
  output?: string;
  error?: string;
}

/**
 * The agent's result. Accepted for a running job, and also for one already
 * timed out or interrupted (marked `late`): the action did happen, and the
 * record should say so. A repeat of the same final report is a no-op.
 */
export async function reportDeviceJob(id: string, machineId: string | null, reported: DeviceJobReport): Promise<IDeviceJob> {
  let report = reported;
  const job = await DeviceJob.findById(id);
  if (!job) throw new NotFoundError('Device job not found');
  if (machineId && job.machineId !== machineId) {
    throw new ForbiddenError('This job belongs to another host.', 'AGENT_MACHINE_MISMATCH');
  }
  if (FINAL_JOB_STATUSES.includes(job.status)) {
    if (job.status === report.status) return job;
    throw new ConflictError(`This job was already reported ${job.status}.`, 'ALREADY_REPORTED');
  }
  if (job.status === 'queued') throw new ConflictError('This job was never claimed.', 'NOT_CLAIMED');

  // A package list is JSON: cut short it would be unreadable, so it gets
  // room, and a list past even that fails with the reason instead.
  const limit = job.action.kind === 'list_packages' ? MAX_LIST_TEXT : MAX_TEXT;
  if (report.output && report.output.length > limit && job.action.kind === 'list_packages') {
    report = { status: 'failed', error: `The package list was larger than ${limit} characters.` };
  }
  const updated = await DeviceJob.findOneAndUpdate(
    { _id: job._id, status: job.status },
    {
      $set: {
        status: report.status,
        output: report.output?.slice(0, limit) ?? null,
        error: report.error?.slice(0, MAX_TEXT) ?? null,
        late: job.status !== 'running',
        endedAt: new Date(),
        // Typed text may be a password: kept only until the agent has used it.
        ...(job.action.kind === 'text' ? { 'action.text': '' } : {}),
      },
    },
    { new: true },
  );
  if (!updated) throw new ConflictError('The job changed while reporting; report again.', 'JOB_CHANGED');
  return updated;
}

/** Timeouts and interruptions; run on the hub's 10 s sweep. */
export async function expireDeviceJobs(now = new Date()): Promise<{ timedOut: number; interrupted: number }> {
  const offline = (await Host.find({ status: 'offline' }).select('machineId')).map((h) => h.machineId);
  const interrupted =
    offline.length === 0
      ? 0
      : (
          await DeviceJob.updateMany(
            { status: { $in: ['queued', 'running'] }, machineId: { $in: offline } },
            { $set: { status: 'interrupted', error: 'The host went offline.', endedAt: now } },
          )
        ).modifiedCount;
  const unclaimed = await DeviceJob.updateMany(
    { status: 'queued', createdAt: { $lte: new Date(now.getTime() - CLAIM_TIMEOUT_MS) } },
    {
      $set: {
        status: 'timed_out',
        error: `No agent picked this up within ${CLAIM_TIMEOUT_MS / 1000} s. Is the agent on this host running?`,
        endedAt: now,
      },
    },
  );
  const unreported = await DeviceJob.updateMany(
    { status: 'running', startedAt: { $lte: new Date(now.getTime() - RUN_TIMEOUT_MS) } },
    {
      $set: {
        status: 'timed_out',
        error: `The agent did not report back within ${RUN_TIMEOUT_MS / 1000} s.`,
        endedAt: now,
      },
    },
  );
  return { timedOut: unclaimed.modifiedCount + unreported.modifiedCount, interrupted };
}

export async function getDeviceJob(id: string): Promise<IDeviceJob> {
  const job = await DeviceJob.findById(id);
  if (!job) throw new NotFoundError('Device job not found');
  return job;
}

export async function listDeviceJobs(deviceUdid: string, machineId?: string, limit = 20): Promise<IDeviceJob[]> {
  return DeviceJob.find(machineId ? { deviceUdid, machineId } : { deviceUdid })
    .sort({ createdAt: -1 })
    .limit(limit);
}

// ---------------------------------------------------------------- artifacts

const ARTIFACT_DIR = () => path.join(env.EXECUTION_ARTIFACTS_DIR, 'device-jobs');
export const MAX_ARTIFACT_BYTES = 20 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Stores the screenshot a running screenshot job produced. Only a PNG, only
 * for that job's own host, only while the job is running or just finished
 * (an upload races its report), and only once.
 */
export async function storeJobArtifact(id: string, machineId: string | null, bytes: Buffer): Promise<IDeviceJob> {
  const job = await DeviceJob.findById(id);
  if (!job) throw new NotFoundError('Device job not found');
  if (machineId && job.machineId !== machineId) throw new ForbiddenError('This job belongs to another host.', 'AGENT_MACHINE_MISMATCH');
  if (job.action.kind !== 'screenshot') throw new ValidationError('Only a screenshot job takes a file.', 'NO_ARTIFACT_EXPECTED');
  if (job.status === 'queued') throw new ConflictError('This job was never claimed.', 'NOT_CLAIMED');
  if (job.artifact) throw new ConflictError('This job already has its screenshot.', 'ALREADY_REPORTED');
  if (bytes.length === 0 || bytes.length > MAX_ARTIFACT_BYTES || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new ValidationError('Not a PNG, or larger than 20 MB.', 'BAD_ARTIFACT');
  }
  // A run's frame goes with that run's artifacts (kept with the run); any
  // other screenshot into the 24 h job folder.
  const runDir = job.runId ? await runFramesDir(job.runId) : null;
  const dir = runDir ?? ARTIFACT_DIR();
  const fileName = runDir ? `${(job.startedAt ?? job.createdAt).getTime()}.png` : `${String(job._id)}.png`;
  await fs.promises.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `${fileName}.part`);
  await fs.promises.writeFile(tmp, bytes);
  await fs.promises.rename(tmp, path.join(dir, fileName));
  const updated = await DeviceJob.findOneAndUpdate(
    { _id: job._id, artifact: null },
    { $set: { artifact: { fileName, bytes: bytes.length, contentType: 'image/png' } } },
    { new: true },
  );
  if (!updated) throw new ConflictError('This job already has its screenshot.', 'ALREADY_REPORTED');
  return updated;
}

/** The stored file for a job, or null when it has none (or it was swept). */
export async function readJobArtifact(id: string): Promise<{ path: string; contentType: string; bytes: number } | null> {
  const job = await getDeviceJob(id);
  if (!job.artifact) return null;
  const file = path.join(ARTIFACT_DIR(), path.basename(job.artifact.fileName));
  if (!fs.existsSync(file)) return null;
  return { path: file, contentType: job.artifact.contentType, bytes: job.artifact.bytes };
}

/** Removes job files older than the jobs themselves (24 h). */
export async function sweepJobArtifacts(now = Date.now()): Promise<number> {
  let removed = 0;
  const dir = ARTIFACT_DIR();
  const names = await fs.promises.readdir(dir).catch(() => [] as string[]);
  for (const name of names) {
    const file = path.join(dir, name);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (stat && now - stat.mtimeMs > 24 * 60 * 60_000) {
      await fs.promises.rm(file, { force: true });
      removed++;
    }
  }
  return removed;
}

// ---------------------------------------------------------------- run frames (cinema)

/** Where a run's frames live: `<run artifacts>/frames`, or null for an unknown run. */
export async function runFramesDir(runId: string): Promise<string | null> {
  if (!Types.ObjectId.isValid(runId)) return null;
  const run = await ExecutionRun.findById(runId).select('artifactsPath');
  return run?.artifactsPath ? path.join(run.artifactsPath, 'frames') : null;
}

/**
 * Asks the device's agent for one screenshot for a run's replay. Queued
 * straight onto the job pipeline, not through createDeviceJob: the run holds
 * the device, and a screenshot changes nothing on it.
 */
export async function queueRunFrame(machineId: string, deviceUdid: string, runId: string): Promise<void> {
  // Not connected (unit tests, a reconnect): no frame rather than a write that waits.
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected) return;
  await DeviceJob.create({
    machineId,
    deviceUdid,
    action: { kind: 'screenshot' },
    requestedBy: `run:${runId}`,
    idempotencyKey: null,
    runId,
  });
  jobEvents.emit(machineId);
}

/** The device actions a declared device state means, in the order they are applied. Exported for testing. */
export function deviceStateActions(state: DeviceState): DeviceAction[] {
  const actions: DeviceAction[] = [];
  if (state.appearance) actions.push({ kind: 'appearance', mode: state.appearance });
  if (state.fontScale !== undefined) actions.push({ kind: 'font_scale', scale: state.fontScale });
  if (state.location) actions.push({ kind: 'location', latitude: state.location.latitude, longitude: state.location.longitude });
  return actions;
}

const STATE_JOB_WAIT_MS = 90_000;

export interface ApplyStateDeps {
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

const realDeps: ApplyStateDeps = { sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: () => Date.now() };

/**
 * Puts a run's device into the state its suite expects, before the tests:
 * one device job per setting, each awaited until the agent reports it (the
 * agent reads each one back from the phone), then `settleSeconds` for the
 * UI to redraw. Queued like the run's replay frames, not through
 * createDeviceJob: the run already holds the device.
 *
 * Returns the first failure, or null when every setting took.
 */
export async function applyRunDeviceState(
  run: { machineId: string; deviceUdid: string; runId: string },
  state: DeviceState,
  log: (line: string) => void,
  isCancelled: () => boolean,
  deps: ApplyStateDeps = realDeps,
): Promise<string | null> {
  for (const action of deviceStateActions(state)) {
    if (isCancelled()) return 'cancelled';
    const job = await DeviceJob.create({
      machineId: run.machineId,
      deviceUdid: run.deviceUdid,
      action,
      requestedBy: `run:${run.runId}`,
      idempotencyKey: null,
      runId: run.runId,
    });
    jobEvents.emit(run.machineId);
    const deadline = deps.now() + STATE_JOB_WAIT_MS;
    let done: IDeviceJob | null = null;
    while (deps.now() < deadline && !isCancelled()) {
      const current = await DeviceJob.findById(job._id);
      if (current && !['queued', 'running'].includes(current.status)) {
        done = current;
        break;
      }
      await deps.sleep(500);
    }
    if (isCancelled()) return 'cancelled';
    const label = describeAction(action);
    if (!done) return `${label}: the device's agent did not answer within ${STATE_JOB_WAIT_MS / 1000} s`;
    if (done.status !== 'succeeded') return `${label}: ${done.error ?? done.status}`;
    log(`device state: ${label} (${done.output ?? 'done'})\n`);
  }
  const settle = state.settleSeconds ?? 2;
  if (settle > 0 && !isCancelled()) {
    log(`device state: waiting ${settle} s for the screen to settle\n`);
    await deps.sleep(settle * 1000);
  }
  return null;
}

const SCREEN_CHECK_WAIT_MS = 15_000;

/**
 * Asks the device's agent whether an Android system dialog covers the
 * screen. Best-effort by design: an offline agent, no answer in 15 s or an
 * unreadable answer is null ("not known"), never a reason to fail a run.
 */
export async function systemDialogOnScreen(
  run: { machineId: string; deviceUdid: string; runId: string },
  deps: ApplyStateDeps = realDeps,
): Promise<string | null> {
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected) return null;
  const host = await Host.findOne({ machineId: run.machineId }).select('status').lean<{ status?: string }>();
  if (host?.status !== 'online') return null;
  const job = await DeviceJob.create({
    machineId: run.machineId,
    deviceUdid: run.deviceUdid,
    action: { kind: 'screen_state' },
    requestedBy: `run:${run.runId}`,
    idempotencyKey: null,
    runId: run.runId,
  });
  jobEvents.emit(run.machineId);
  const deadline = deps.now() + SCREEN_CHECK_WAIT_MS;
  while (deps.now() < deadline) {
    const current = await DeviceJob.findById(job._id);
    if (current && current.status === 'succeeded') {
      try {
        return (JSON.parse(current.output ?? '{}') as ScreenState).systemDialog ?? null;
      } catch {
        return null;
      }
    }
    if (current && !['queued', 'running'].includes(current.status)) return null;
    await deps.sleep(500);
  }
  return null;
}

/** A run's frames, oldest first, with the time each was taken. */
export async function listRunFrames(runId: string): Promise<Array<{ name: string; at: number }>> {
  const dir = await runFramesDir(runId);
  if (!dir) return [];
  const names = await fs.promises.readdir(dir).catch(() => [] as string[]);
  return names
    .filter((n) => /^\d+\.png$/.test(n))
    .map((name) => ({ name, at: Number(name.slice(0, -4)) }))
    .sort((a, b) => a.at - b.at);
}

