import { Types } from 'mongoose';
import { recordActivity } from '../activity/activity.service';
import { Schedule, ISchedule, ScheduleTarget, ScheduleOutcome, PrewarmResult } from './schedule.model';
import { Cadence, closestClash, nextFireAfter, upcomingFires } from './cadence';
import { ConflictError, NotFoundError, ValidationError } from '../../common/errors/app-error';
import type { EffectiveConfig } from '../../config/org-config.schema';
import { getDevice } from '../devices/devices.service';
import { assertVariantAllowed, triggerExecutionRun, DuplicateRunError } from '../execution/execution.service';
import { resolveInstallCommand, resolveRunCommand } from '../execution/automation-commands';
import { defaultPreflightDeps } from '../execution/app-preflight';
import { triggerInstallRun, DeviceBusyError } from '../device-installs/install-runs.service';

const MINUTE = 60_000;
/** Two schedules on one device firing closer than this are refused. */
export const CONFLICT_WINDOW_MS = 30 * MINUTE;
/** How far ahead the app is installed for a schedule with a build. */
export const PREWARM_LEAD_MS = 30 * MINUTE;
/** How far ahead fires are compared for a conflict. */
const CONFLICT_HORIZON_MS = 7 * 24 * 60 * MINUTE;
const TICK_BATCH = 50;

export interface ScheduleInput {
  name: string;
  enabled?: boolean;
  target: ScheduleTarget;
  cadence: Cadence;
}

export class ScheduleConflictError extends ConflictError {
  constructor(other: ISchedule, mine: number, theirs: number) {
    super(
      `Clashes with schedule "${other.name}" on the same device: it fires at ${new Date(theirs).toISOString()}, ` +
        `this one at ${new Date(mine).toISOString()} (under 30 minutes apart). Move one of them.`,
      'SCHEDULE_CONFLICT',
    );
  }
}

/** The device must exist and the project must allow the variant; re-run on every edit (targets are self-contained). */
export async function validateTarget(config: EffectiveConfig, target: ScheduleTarget): Promise<void> {
  const device = await getDevice(target.deviceUdid, target.machineId);
  if (!device) {
    throw new ValidationError(`No device ${target.deviceUdid} on host ${target.machineId}.`, 'DEVICE_NOT_FOUND');
  }
  const project = config.projects[target.project];
  assertVariantAllowed(project, target.variant ?? undefined);
  if (project && project.platforms.length > 0 && !project.platforms.includes(device.platform)) {
    throw new ValidationError(
      `${project.displayName} is not declared for ${device.platform}. Pick a device on a declared platform.`,
      'PLATFORM_NOT_SUPPORTED',
    );
  }
}

/** Refuses when another enabled schedule on the same device fires within 30 minutes of this one over the next week. */
async function assertNoConflict(selfId: Types.ObjectId | null, target: ScheduleTarget, cadence: Cadence, nextRunAt: number) {
  const others = await Schedule.find({
    enabled: true,
    'target.machineId': target.machineId,
    'target.deviceUdid': target.deviceUdid,
    ...(selfId ? { _id: { $ne: selfId } } : {}),
  });
  if (others.length === 0) return;
  const until = nextRunAt + CONFLICT_HORIZON_MS;
  const mine = upcomingFires(cadence, nextRunAt, until);
  for (const other of others) {
    const clash = closestClash(mine, upcomingFires(other.cadence, other.nextRunAt.getTime(), until), CONFLICT_WINDOW_MS);
    if (clash) throw new ScheduleConflictError(other, clash[0], clash[1]);
  }
}

export async function listSchedules(): Promise<ISchedule[]> {
  return Schedule.find().sort({ enabled: -1, nextRunAt: 1 });
}

export async function createSchedule(config: EffectiveConfig, input: ScheduleInput, userId: string, now = Date.now()) {
  await validateTarget(config, input.target);
  const nextRunAt = nextFireAfter(input.cadence, now);
  const enabled = input.enabled ?? true;
  if (enabled) await assertNoConflict(null, input.target, input.cadence, nextRunAt);
  return Schedule.create({
    name: input.name,
    enabled,
    createdBy: userId,
    target: input.target,
    cadence: input.cadence,
    nextRunAt: new Date(nextRunAt),
  });
}

/** Edits only the listed fields (the route's schema is the allow-list); never `$set`s a raw body. */
export async function updateSchedule(
  config: EffectiveConfig,
  id: string,
  patch: Partial<ScheduleInput>,
  now = Date.now(),
): Promise<ISchedule> {
  const existing = await Schedule.findById(id);
  if (!existing) throw new NotFoundError('Schedule not found');
  const target: ScheduleTarget = patch.target ?? existing.target;
  const cadence = patch.cadence ?? existing.cadence;
  const enabled = patch.enabled ?? existing.enabled;
  if (patch.target) await validateTarget(config, target);
  // A new cadence, or switching back on, starts from now; otherwise the grid is kept.
  const restart = Boolean(patch.cadence) || (enabled && !existing.enabled);
  const nextRunAt = restart ? nextFireAfter(cadence, now) : existing.nextRunAt.getTime();
  if (enabled) await assertNoConflict(existing._id, target, cadence, nextRunAt);
  const set: Record<string, unknown> = { target, cadence, enabled, nextRunAt: new Date(nextRunAt) };
  if (patch.name !== undefined) set.name = patch.name;
  // A moved fire needs its own prewarm.
  if (restart || patch.target) set.prewarm = null;
  const updated = await Schedule.findByIdAndUpdate(id, { $set: set }, { new: true });
  if (!updated) throw new NotFoundError('Schedule not found');
  return updated;
}

export async function deleteSchedule(id: string): Promise<void> {
  const res = await Schedule.deleteOne({ _id: id });
  if (res.deletedCount === 0) throw new NotFoundError('Schedule not found');
}

// ---------------------------------------------------------------- the tick

export interface FireResult {
  result: ScheduleOutcome;
  runId: string | null;
  message: string | null;
}

export interface TickDeps {
  now(): number;
  fire(schedule: ISchedule): Promise<FireResult>;
  prewarm(schedule: ISchedule): Promise<{ result: PrewarmResult; message: string | null }>;
}

/** Starts the run the way the trigger route does: commands from the project's config as it is now. */
export function defaultFire(config: () => EffectiveConfig) {
  return async (s: ISchedule): Promise<FireResult> => {
    const cfg = config();
    const project = cfg.projects[s.target.project];
    const automation = project?.automation ?? cfg.automation;
    try {
      const run = await triggerExecutionRun(
        {
          machineId: s.target.machineId,
          deviceUdid: s.target.deviceUdid,
          buildId: s.target.buildId ?? undefined,
          project: s.target.project,
          branch: s.target.branch,
          variant: s.target.variant ?? undefined,
          suite: s.target.suite,
          setup: resolveInstallCommand(automation) ?? undefined,
          run: resolveRunCommand(automation, s.target.suite),
          triggeredBy: s.createdBy,
          source: 'schedule',
          scheduleId: String(s._id),
        },
        automation,
        cfg.appium,
        project,
      );
      return { result: run.status === 'queued' ? 'queued' : 'started', runId: String(run._id), message: null };
    } catch (err) {
      // The previous fire is still queued or running: skip this one rather than pile up.
      if (err instanceof DuplicateRunError) return { result: 'skipped', runId: null, message: err.message };
      return { result: 'failed', runId: null, message: err instanceof Error ? err.message : String(err) };
    }
  };
}

/** Installs the build ahead of the fire, unless the device is offline, busy, or already has it. */
export async function defaultPrewarm(s: ISchedule): Promise<{ result: PrewarmResult; message: string | null }> {
  const { machineId, deviceUdid, buildId } = s.target;
  if (!buildId) return { result: 'skipped', message: 'No build on this schedule.' };
  const device = await getDevice(deviceUdid, machineId);
  if (!device || device.status === 'offline' || device.status === 'unreachable') {
    return { result: 'skipped', message: 'Device offline; the run installs the app itself if needed.' };
  }
  if (device.lock) return { result: 'skipped', message: 'Device busy; the run installs the app itself if needed.' };
  if (await defaultPreflightDeps.isInstalled(buildId, machineId, deviceUdid)) {
    return { result: 'skipped', message: 'Build already installed.' };
  }
  try {
    await triggerInstallRun({ buildId, devices: [{ udid: deviceUdid, machineId }], triggeredBy: s.createdBy });
    return { result: 'started', message: null };
  } catch (err) {
    if (err instanceof DeviceBusyError) return { result: 'skipped', message: err.message };
    return { result: 'failed', message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * One scheduler tick (every 60 s, only while the server-side switch is on).
 * Each due fire is claimed by moving `nextRunAt` forward with a conditional
 * update on its current value: only one caller wins, so a second hub or an
 * overlapping tick never fires the same schedule twice. The claim happens
 * before the run starts, so a crash in between loses that fire rather than
 * repeating it.
 */
export async function tickSchedules(deps: TickDeps): Promise<{ fired: number; prewarmed: number }> {
  const now = deps.now();
  let fired = 0;
  const due = await Schedule.find({ enabled: true, nextRunAt: { $lte: new Date(now) } })
    .sort({ nextRunAt: 1 })
    .limit(TICK_BATCH);
  for (const s of due) {
    const next = nextFireAfter(s.cadence, now, s.nextRunAt.getTime());
    const claimed = await Schedule.findOneAndUpdate(
      { _id: s._id, enabled: true, nextRunAt: s.nextRunAt },
      { $set: { nextRunAt: new Date(next), lastFiredAt: new Date(now) } },
      { new: true },
    );
    if (!claimed) continue;
    fired++;
    const outcome = await deps.fire(claimed);
    if (outcome.result === 'failed') {
      await recordActivity({
        kind: 'schedule_failed',
        title: `Schedule "${claimed.name}" could not start its run`,
        detail: outcome.message,
        machineId: claimed.target.machineId,
        deviceUdid: claimed.target.deviceUdid,
        link: '/schedules',
        dedupeKey: `schedule:${String(claimed._id)}:${s.nextRunAt.toISOString()}`,
      });
    }
    await Schedule.updateOne(
      { _id: s._id },
      {
        $set: {
          lastOutcome: { at: new Date(now), result: outcome.result, message: outcome.message },
          ...(outcome.runId ? { lastRunId: outcome.runId } : {}),
        },
      },
    );
  }

  let prewarmed = 0;
  const soon = await Schedule.find({
    enabled: true,
    'target.buildId': { $ne: null },
    nextRunAt: { $gt: new Date(now), $lte: new Date(now + PREWARM_LEAD_MS) },
    $expr: { $ne: ['$prewarm.forFireAt', '$nextRunAt'] },
  }).limit(TICK_BATCH);
  for (const s of soon) {
    // Claimed the same way: one prewarm attempt per fire.
    const claimed = await Schedule.findOneAndUpdate(
      { _id: s._id, nextRunAt: s.nextRunAt, 'prewarm.forFireAt': s.prewarm?.forFireAt ?? null },
      { $set: { prewarm: { forFireAt: s.nextRunAt, at: new Date(now), result: 'pending', message: null } } },
      { new: true },
    );
    if (!claimed) continue;
    prewarmed++;
    const res = await deps.prewarm(claimed);
    await Schedule.updateOne(
      { _id: s._id, 'prewarm.forFireAt': s.nextRunAt },
      { $set: { 'prewarm.result': res.result, 'prewarm.message': res.message } },
    );
  }
  return { fired, prewarmed };
}
