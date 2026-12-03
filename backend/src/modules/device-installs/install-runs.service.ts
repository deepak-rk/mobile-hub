import { getBuild, getNewestReadyBuild } from '../builds/builds.service';
import { Build } from '../builds/build.model';
import { getDevicesByUdids, resolveDevice, findReportedTarget, type DeviceRef } from '../devices/devices.service';
import { Types } from 'mongoose';
import { Device } from '../devices/device.model';
import { InstallRun, IInstallRun, InstallTargetStatus } from './install-run.model';
import { UninstallRun } from './uninstall-run.model';
import { publishInstallEvent } from './install-runs.events';
import { ConflictError, NotFoundError, ValidationError } from '../../common/errors/app-error';

/**
 * Statuses meaning "this device is busy with an install right now".
 *
 * Declared once and used by both the Mongo query and the in-memory filter
 * below: those were two hand-maintained copies of the same list, which is
 * exactly how adding the `transferring` phase would have silently made a
 * mid-transfer device read as idle again — the lie `activeInstall` exists to
 * prevent.
 */
const IN_FLIGHT_TARGET_STATUSES: InstallTargetStatus[] = [
  'queued',
  'downloading',
  'transferring',
  'installing',
  'granting-permissions',
];

export class BuildNotReadyError extends ConflictError {
  constructor(status: string) {
    super(`Build is '${status}', not 'ready'`, 'BUILD_NOT_READY');
  }
}

// A 400 ValidationError, not a 404 — install-runs.routes.ts was already
// mapping this to 400 (the caller supplied a udid that doesn't resolve to
// any known device, which is a malformed request, not a missing resource).
export class UnknownDeviceError extends ValidationError {
  constructor(udid: string) {
    super(`Unknown device: ${udid}`, 'UNKNOWN_DEVICE');
  }
}

/**
 * A target whose platform the artifact cannot run on.
 *
 * Rejected at trigger time rather than left to fail at the agent: an Android
 * APK sent to an iOS device previously produced a late, confusing error from
 * `adb` (or the iOS "not implemented" branch) with nothing explaining that the
 * request was impossible from the start. The frontend already filters the
 * device picker by platform — this is the server-side half, because a filtered
 * picker is a convenience and never a guarantee.
 */
export class IncompatibleDeviceError extends ValidationError {
  constructor(udid: string, devicePlatform: string, buildPlatform: string) {
    super(`Device ${udid} is ${devicePlatform}; this build is ${buildPlatform}`, 'INCOMPATIBLE_DEVICE');
  }
}

export interface TriggerInstallRunInput {
  buildId: string;
  devices: DeviceRef[];
  triggeredBy: string;
  /** Set by a test run's own app preflight: that run holds the device, and may install on it. */
  forRunId?: string;
}

/** The device is held by a test run, another person, or another install. */
export class DeviceBusyError extends ConflictError {
  constructor(udid: string, why: string) {
    super(`Device ${udid} is ${why}; install when it is free.`, 'DEVICE_BUSY');
  }
}

const installLockId = (runId: string) => `install:${runId}`;

/**
 * Whether this install may go ahead on a device that already has a lock, and
 * why not if it may not. Allowed: the test run that holds the device
 * installing its own app (preflight), and a person installing on a device
 * they hold themselves. Refused: anyone else's lock, a test run's lock when
 * the install is not that run's own, and another install in flight.
 */
function heldLockVerdict(
  lock: { heldBy: string; reason?: string },
  input: TriggerInstallRunInput,
): { ok: true } | { ok: false; why: string } {
  const reason = lock.reason ?? '';
  if (reason.startsWith('execution:')) {
    return input.forRunId && reason === `execution:${input.forRunId}` ? { ok: true } : { ok: false, why: 'in use by a test run' };
  }
  if (reason.startsWith('install:')) return { ok: false, why: 'being installed on already' };
  return lock.heldBy === input.triggeredBy ? { ok: true } : { ok: false, why: 'held by someone else' };
}

/**
 * Creates the InstallRun and returns immediately — unlike execution's
 * triggerExecutionRun, there is no background orchestration to kick off
 * here. The agent discovers queued targets for its own machineId on its
 * next heartbeat poll (see hosts.routes.ts's heartbeat response) and drives
 * the download/install itself; the hub only stores state and relays
 * progress. Each free target device is locked for the install (see
 * install-run.model.ts); a held one is refused unless the holder is this
 * install's own test run or the requester.
 */
export async function triggerInstallRun(input: TriggerInstallRunInput): Promise<IInstallRun> {
  const build = await getBuild(input.buildId);
  if (!build) throw new NotFoundError(`Build not found: ${input.buildId}`, 'BUILD_NOT_FOUND');
  if (build.status !== 'ready') throw new BuildNotReadyError(build.status);

  const resolved = new Map<string, Awaited<ReturnType<typeof resolveDevice>>>();
  const targets = await Promise.all(
    input.devices.map(async ({ udid, machineId }) => {
      const device = await resolveDevice(udid, machineId);
      if (!device) throw new UnknownDeviceError(udid);
      resolved.set(deviceKey(device.machineId, udid), device);
      if (device.platform !== build.platform) {
        throw new IncompatibleDeviceError(udid, device.platform, build.platform);
      }
      return {
        deviceUdid: udid,
        machineId: device.machineId,
        status: 'queued' as const,
        progress: 0,
        error: null,
        startedAt: null,
        endedAt: null,
        packageName: null,
      };
    }),
  );

  // Take the lock on every free target before creating the run, all or
  // nothing: a refusal part-way releases the locks already taken.
  const runId = new Types.ObjectId();
  const lockId = installLockId(runId.toString());
  const taken: Array<{ udid: string; machineId: string }> = [];
  const releaseTaken = () =>
    Promise.all(taken.map((t) => releaseInstallLock(lockId, t.machineId, t.udid)));
  try {
    for (const t of targets) {
      const device = resolved.get(deviceKey(t.machineId, t.deviceUdid));
      if (device?.lock) {
        const verdict = heldLockVerdict(device.lock, input);
        if (!verdict.ok) throw new DeviceBusyError(t.deviceUdid, verdict.why);
        continue;
      }
      const locked = await Device.findOneAndUpdate(
        { udid: t.deviceUdid, machineId: t.machineId, lock: null },
        {
          lock: { heldBy: input.triggeredBy, sessionId: lockId, acquiredAt: new Date(), reason: lockId },
          status: 'in-use',
        },
        { new: true },
      );
      // Taken by someone else between the read above and now.
      if (!locked) throw new DeviceBusyError(t.deviceUdid, 'held by someone else');
      taken.push({ udid: t.deviceUdid, machineId: t.machineId });
    }
    return await InstallRun.create({
      _id: runId,
      buildId: build._id,
      project: build.project,
      platform: build.platform,
      targets,
      triggeredBy: input.triggeredBy,
    });
  } catch (err) {
    await releaseTaken();
    throw err;
  }
}

/** Releases a device lock only if this install holds it. */
async function releaseInstallLock(lockId: string, machineId: string, udid: string): Promise<void> {
  await Device.updateOne({ udid, machineId, 'lock.sessionId': lockId }, { lock: null, status: 'idle' });
}

/**
 * Releases install locks whose target is no longer in flight. A target
 * normally releases its own lock when it reports done or error; this sweep
 * covers every other way a target ends (agent lost, host removed, stranded,
 * a report that never arrives). Run on the server's 10 s interval.
 */
export async function releaseFinishedInstallLocks(): Promise<number> {
  const held = await Device.find({ 'lock.sessionId': /^install:/ }).select('udid machineId lock');
  let released = 0;
  for (const device of held) {
    const lockId = device.lock?.sessionId ?? '';
    const runId = lockId.slice('install:'.length);
    const run = Types.ObjectId.isValid(runId) ? await InstallRun.findById(runId).select('targets') : null;
    const inFlight = run?.targets.some(
      (t) => t.machineId === device.machineId && t.deviceUdid === device.udid && IN_FLIGHT_TARGET_STATUSES.includes(t.status),
    );
    if (inFlight) continue;
    await releaseInstallLock(lockId, device.machineId, device.udid);
    released++;
  }
  return released;
}

export async function listInstallRuns(filters: { project?: string; deviceUdid?: string }): Promise<IInstallRun[]> {
  const query: Record<string, unknown> = {};
  if (filters.project) query.project = filters.project;
  if (filters.deviceUdid) query['targets.deviceUdid'] = filters.deviceUdid;
  return InstallRun.find(query).sort({ createdAt: -1 });
}

export async function getInstallRun(id: string): Promise<IInstallRun | null> {
  return InstallRun.findById(id);
}

export interface PendingInstall {
  installRunId: string;
  deviceUdid: string;
  buildId: string;
  platform: 'android' | 'ios';
  /**
   * The artifact's size, straight from the `Build` record.
   *
   * The agent could read `Content-Length` off the artifact response instead,
   * but that header is not guaranteed (a proxy using chunked encoding drops
   * it), and a missing total means no honest percentage. The hub already
   * knows the size authoritatively — sending it removes the dependency on a
   * header entirely rather than degrading when it is absent.
   */
  sizeBytes: number | null;
  /**
   * The build's original source, straight off `Build.artifactUrl` — whatever
   * the `BuildProvider` that fetched it reported as `sourceUrl`. Passed
   * through as-is, including a `file://` URL the agent has no way to read (a
   * path on the *hub's* disk) — the agent decides what's actually attemptable
   * from its own network, the hub doesn't filter. Lets the agent skip the hub
   * as a byte proxy and fetch directly from the origin when that's reachable,
   * falling back to the hub otherwise; see `hub-client.ts`'s
   * `downloadArtifactDirect`.
   */
  artifactUrl: string | null;
  /**
   * Org-wide `devices.grantPermissionsOnInstall` toggle, carried per target
   * since the agent has no access to org config itself. Android only.
   */
  grantPermissions: boolean;
  /**
   * The package an earlier install of this same build was identified as, or
   * null. A same-version reinstall leaves the device's package table
   * unchanged, so the diff cannot name the package; this seeds it so the
   * install can still be verified and granted permissions. Absent from older
   * hubs.
   */
  knownPackage?: string | null;
}

/**
 * The package each build was identified as by an earlier finished install,
 * keyed by build id. Builds never identified are absent.
 */
export async function knownPackagesByBuild(buildIds: string[]): Promise<Map<string, string>> {
  const known = new Map<string, string>();
  if (buildIds.length === 0) return known;
  const runs = await InstallRun.find(
    { buildId: { $in: buildIds }, 'targets.packageName': { $type: 'string' } },
    { buildId: 1, 'targets.packageName': 1 },
    { sort: { createdAt: -1 } },
  );
  for (const run of runs) {
    const id = run.buildId.toString();
    if (known.has(id)) continue;
    const name = run.targets.find((t) => t.packageName)?.packageName;
    if (name) known.set(id, name);
  }
  return known;
}

/**
 * What an agent's heartbeat response carries: every target still queued for
 * this machine, across every install run. Not scoped to "started but not
 * finished" — 'downloading'/'installing' targets are excluded so an agent
 * that's still working one (or restarted mid-poll-cycle) doesn't get told to
 * start it a second time; see agent.ts's in-flight tracking for the other
 * half of that guard.
 */
/**
 * How long a delivered, still-queued target waits before it is handed out
 * again. Long enough for an agent's first progress report to land; short
 * enough that an agent that died before reporting gets the target again.
 */
export const DELIVERY_LEASE_MS = 2 * 60_000;

/**
 * Claims one queued target for delivery: true for exactly one caller per
 * lease. Conditional on the target still being queued and undelivered (or
 * its lease lapsed), so two heartbeats read together cannot both get it.
 */
async function claimDelivery(runId: unknown, machineId: string, deviceUdid: string, now: Date): Promise<boolean> {
  const res = await InstallRun.updateOne(
    {
      _id: runId,
      targets: {
        $elemMatch: {
          machineId,
          deviceUdid,
          status: 'queued',
          $or: [{ deliveredAt: null }, { deliveredAt: { $lt: new Date(now.getTime() - DELIVERY_LEASE_MS) } }],
        },
      },
    },
    { $set: { 'targets.$.deliveredAt': now } },
  );
  return res.modifiedCount === 1;
}

export async function getPendingInstallsForMachine(
  machineId: string,
  // Org-wide toggle (EffectiveConfig.devices.grantPermissionsOnInstall),
  // threaded through per target rather than looked up by the agent itself —
  // the agent has no access to org config, only whatever the hub tells it.
  // Defaults false so every existing caller (and every test predating this
  // parameter) keeps today's exact behaviour without passing it.
  grantPermissionsOnInstall = false,
): Promise<PendingInstall[]> {
  const runs = await InstallRun.find({ 'targets.machineId': machineId, 'targets.status': 'queued' });
  if (runs.length === 0) return [];

  // One query for every distinct build across all pending runs, rather than a
  // lookup per target — this runs on every agent heartbeat, so it must not
  // scale with the number of devices being installed to.
  const buildIds = [...new Set(runs.map((r) => r.buildId.toString()))];
  const builds = await Build.find({ _id: { $in: buildIds } }).select('sizeBytes artifactUrl');
  const sizeByBuildId = new Map(builds.map((b) => [b.id as string, b.sizeBytes]));
  const artifactUrlByBuildId = new Map(builds.map((b) => [b.id as string, b.artifactUrl || null]));
  const knownPackages = await knownPackagesByBuild(buildIds);

  const pending: PendingInstall[] = [];
  const now = new Date();
  for (const run of runs) {
    const buildId = run.buildId.toString();
    for (const target of run.targets) {
      if (target.machineId === machineId && target.status === 'queued') {
        if (!(await claimDelivery(run._id, machineId, target.deviceUdid, now))) continue;
        pending.push({
          installRunId: run.id as string,
          deviceUdid: target.deviceUdid,
          buildId,
          platform: run.platform,
          sizeBytes: sizeByBuildId.get(buildId) ?? null,
          artifactUrl: artifactUrlByBuildId.get(buildId) ?? null,
          grantPermissions: grantPermissionsOnInstall,
          ...(knownPackages.has(buildId) ? { knownPackage: knownPackages.get(buildId) } : {}),
        });
      }
    }
  }
  return pending;
}

/**
 * Devices (machineId + udid, see `deviceKey`) with an install currently in flight.
 *
 * Exists because installs deliberately do not take the device lock (see
 * install-run.model.ts). That decision is fine, but it left the device list
 * telling a visible lie: a device being actively reinstalled still read as
 * `idle`, i.e. free to grab. Surfacing the activity separately keeps the
 * no-locking decision while removing the lie — the alternative, folding this
 * into `status`, would mean an enum entry per combination of concurrent
 * activities.
 */
export async function getActiveInstallDeviceKeys(): Promise<Set<string>> {
  const runs = await InstallRun.find({ 'targets.status': { $in: IN_FLIGHT_TARGET_STATUSES } });
  const keys = new Set<string>();
  for (const run of runs) {
    for (const target of run.targets) {
      if (IN_FLIGHT_TARGET_STATUSES.includes(target.status)) keys.add(deviceKey(target.machineId, target.deviceUdid));
    }
  }
  return keys;
}

/**
 * The identity key for `getActiveInstallDeviceKeys`. A UDID alone is not a
 * device — `emulator-5554` exists on every host — so keying by it made an
 * install on one host show "Installing" on every host's device of that UDID.
 */
export function deviceKey(machineId: string, udid: string): string {
  return `${machineId}\u0000${udid}`;
}

/**
 * The started-but-not-finished statuses — everything in-flight except
 * `queued`.
 *
 * `queued` is deliberately excluded: that target has not been picked up by
 * any agent yet, so when the host comes back its agent will discover and run
 * it normally (`getPendingInstallsForMachine` queries exactly `queued`).
 * Failing it would turn a recoverable wait into a permanent error.
 */
const ABANDONED_ON_HOST_LOSS: InstallTargetStatus[] = IN_FLIGHT_TARGET_STATUSES.filter((s) => s !== 'queued');

/**
 * Fails install targets that an agent started and then disappeared mid-way.
 *
 * Only ever called for hosts that have genuinely stopped heartbeating (see
 * `markStaleHostsOffline`) — **not** at hub startup, which would be wrong:
 * these targets belong to the agent, not the hub, so a hub restart leaves
 * them legitimately still running and failing them would both lie and
 * invite a duplicate install.
 *
 * Without this they were stuck forever (found 2026-09-22): the agent only
 * ever picks up `queued` targets, so one it abandoned at `transferring` was
 * never retried and never failed — the install silently never finished, with
 * no error anywhere, and `getActiveInstallDeviceKeys` kept reporting the device as
 * installing, so it showed an "Installing" badge indefinitely while also
 * being marked offline.
 */
export async function failAbandonedInstallTargets(machineIds: string[]): Promise<number> {
  if (machineIds.length === 0) return 0;
  const match = { machineId: { $in: machineIds }, status: { $in: ABANDONED_ON_HOST_LOSS } };
  const result = await InstallRun.updateMany(
    { targets: { $elemMatch: match } },
    {
      $set: {
        'targets.$[t].status': 'error',
        'targets.$[t].error': 'Host agent stopped responding mid-install',
        'targets.$[t].endedAt': new Date(),
      },
    },
    { arrayFilters: [{ 't.machineId': match.machineId, 't.status': match.status }] },
  );
  return result.modifiedCount;
}

/**
 * Install runs with at least one in-flight target on this machine, for host
 * diagnostics. Counts runs, not individual targets — good enough for "is
 * this host doing install work right now", not meant as a precise target tally.
 */
export async function getActiveInstallCountForMachine(machineId: string): Promise<number> {
  return InstallRun.countDocuments({
    'targets.machineId': machineId,
    'targets.status': { $in: IN_FLIGHT_TARGET_STATUSES },
  });
}

export interface InstalledDevice {
  deviceUdid: string;
  /** The host the device is attached to; pass it back when acting on the device. */
  machineId: string;
  /** Null when the device has since been deregistered/never synced — the
   * install history is still real even if the device it named isn't around
   * to look up any more. */
  deviceName: string | null;
  installRunId: string;
  installedAt: Date | null;
  /** Null for a run that predates IInstallTarget.packageName, or a
   * same-version reinstall the agent couldn't positively attribute. Uninstall
   * needs this — a device entry with a null packageName has nothing to
   * offer it. */
  packageName: string | null;
  /** A non-fatal note from a `done` install (unverified, or runtime
   * permissions not granted); null when the install was clean. */
  note: string | null;
}

/**
 * Devices that currently have this build installed.
 *
 * "Currently" is the load-bearing word, and it's why this isn't just a filter
 * for successful targets of this build: a device holds one copy of an app at a
 * time, so installing a *different* build of the same project replaces this
 * one. A device is therefore reported only when this build is the most recent
 * successful install it received for the build's project+platform — otherwise
 * the UI would keep claiming a device "has" a build that was overwritten days
 * ago. The same logic applies to a completed uninstall: a device whose most
 * recent event for this package was a successful uninstall no longer has it,
 * regardless of what install history precedes that uninstall.
 *
 * Scoped to project+platform rather than every run because installs of an
 * unrelated project don't touch this app's package.
 */
export async function getInstalledDevicesForBuild(buildId: string): Promise<InstalledDevice[]> {
  const build = await getBuild(buildId);
  if (!build) return [];
  const stillInstalled = (await currentInstalls(build.project, build.platform)).filter((latest) => latest.buildId === buildId);

  // One batch lookup for names rather than N+1 single-device queries.
  const devices = await getDevicesByUdids([...new Set(stillInstalled.map((latest) => latest.deviceUdid))]);
  const nameByKey = new Map(devices.map((d) => [deviceKey(d.machineId, d.udid), d.name]));

  return stillInstalled.map((latest) => ({
    deviceUdid: latest.deviceUdid,
    machineId: latest.machineId,
    deviceName: nameByKey.get(deviceKey(latest.machineId, latest.deviceUdid)) ?? null,
    installRunId: latest.installRunId,
    installedAt: latest.installedAt,
    packageName: latest.packageName,
    note: latest.note,
  }));
}

/**
 * How many devices hold each build of an app right now, by build id (builds
 * on no device are absent). The same "currently" as
 * `getInstalledDevicesForBuild`, for a whole version table in one pass
 * instead of one lookup per row.
 */
export async function getInstalledCountsForProject(project: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const platform of ['android', 'ios'] as const) {
    for (const latest of await currentInstalls(project, platform)) {
      counts[latest.buildId] = (counts[latest.buildId] ?? 0) + 1;
    }
  }
  return counts;
}

/**
 * Each device's current install of an app on one platform: its most recent
 * successful install, unless a completed uninstall of that package came
 * after it. The rule behind both functions above.
 */
async function currentInstalls(project: string, platform: string) {
  // Oldest first, so the last write per device wins and the map ends up
  // holding each device's most recent successful install.
  const runs = await InstallRun.find({
    project,
    platform,
    'targets.status': 'done',
  }).sort({ createdAt: 1 });

  // Keyed by host + udid: emulator serials repeat on every host, and keying by
  // udid alone merged two hosts' emulator-5554 into one "installed" entry (and
  // let an uninstall on one host hide the install on the other).
  const keyOf = deviceKey;
  const latestByDevice = new Map<
    string,
    {
      deviceUdid: string;
      machineId: string;
      buildId: string;
      installRunId: string;
      installedAt: Date | null;
      packageName: string | null;
      note: string | null;
    }
  >();
  for (const run of runs) {
    for (const target of run.targets) {
      if (target.status !== 'done') continue;
      latestByDevice.set(keyOf(target.machineId, target.deviceUdid), {
        deviceUdid: target.deviceUdid,
        machineId: target.machineId,
        buildId: run.buildId.toString(),
        installRunId: run.id as string,
        installedAt: target.endedAt,
        packageName: target.packageName,
        // On a `done` target, `error` is a non-fatal note (unverified install,
        // runtime permissions not granted) — surfaced so the UI can warn.
        note: target.error,
      });
    }
  }

  const current = [...latestByDevice.values()];

  // A device whose package was successfully uninstalled *after* this install
  // completed no longer has it — checked per (host, device, package), so an
  // uninstall of an unrelated package, or on another host's same-udid device,
  // can't hide this one. A null packageName has nothing to check against.
  const packageNames = [...new Set(current.map((latest) => latest.packageName).filter((p): p is string => Boolean(p)))];
  const uninstallRuns =
    packageNames.length > 0
      ? await UninstallRun.find({
          packageName: { $in: packageNames },
          'targets.deviceUdid': { $in: current.map((latest) => latest.deviceUdid) },
          'targets.status': 'done',
        })
      : [];
  const uninstalledAt = new Map<string, Date>(); // host + udid + package -> latest completed uninstall
  for (const run of uninstallRuns) {
    for (const target of run.targets) {
      if (target.status !== 'done' || !target.endedAt) continue;
      const key = `${keyOf(target.machineId, target.deviceUdid)}\u0000${run.packageName}`;
      const existing = uninstalledAt.get(key);
      if (!existing || target.endedAt > existing) uninstalledAt.set(key, target.endedAt);
    }
  }
  const stillInstalled = current.filter((latest) => {
    if (!latest.packageName) return true;
    const removedAt = uninstalledAt.get(`${keyOf(latest.machineId, latest.deviceUdid)}\u0000${latest.packageName}`);
    if (!removedAt) return true;
    return latest.installedAt !== null && removedAt <= latest.installedAt;
  });
  return stillInstalled;
}

export interface ReportTargetProgressInput {
  status: InstallTargetStatus;
  progress?: number;
  error?: string;
  /** Set once, alongside `status: 'done'` — see IInstallTarget.packageName. */
  packageName?: string;
}

/** Pipeline order of a target; `done` and `error` both end it. */
const TARGET_ORDER: Record<InstallTargetStatus, number> = {
  queued: 0,
  downloading: 1,
  transferring: 2,
  installing: 3,
  'granting-permissions': 4,
  done: 5,
  error: 5,
};

/**
 * Statuses a target may be in for a report of `next` to apply. One exception
 * to "ended is final": a late `done` replaces an `error`, because the hub
 * writes that error itself when a host stops answering mid-install, and the
 * agent's own result, arriving later, is the truth (Lessons 42, 44). An
 * agent never reports `done` after its own error.
 */
function statusesBefore(next: InstallTargetStatus): InstallTargetStatus[] {
  const open = (Object.keys(TARGET_ORDER) as InstallTargetStatus[]).filter(
    (s) => s !== 'done' && s !== 'error' && TARGET_ORDER[s] <= TARGET_ORDER[next],
  );
  return next === 'done' ? [...open, 'error'] : open;
}

/** Whether a report of `next` may apply to a target now in `current`. Exported for testing. */
export function acceptsProgress(current: InstallTargetStatus, next: InstallTargetStatus): boolean {
  return statusesBefore(next).includes(current);
}

export async function reportTargetProgress(
  installRunId: string,
  deviceUdid: string,
  update: ReportTargetProgressInput,
  machineId?: string,
): Promise<IInstallRun | null> {
  const run = await InstallRun.findById(installRunId);
  if (!run) return null;

  const target = findReportedTarget(run.targets, deviceUdid, machineId);
  if (!target) return null;
  const index = run.targets.indexOf(target);

  // The agent sends transfer progress fire-and-forget, so a slow progress
  // report can arrive after the next phase's, or after `done`. Applying it
  // would move a finished install back to "transferring" and leave its
  // progress bar up for good. A report never moves a target backwards, and
  // nothing changes a target once it has ended.
  if (!acceptsProgress(target.status, update.status)) return run;

  const set: Record<string, unknown> = { [`targets.${index}.status`]: update.status };
  if (target.status === 'queued' && update.status !== 'queued') set[`targets.${index}.startedAt`] = new Date();
  if (update.status === 'done' || update.status === 'error') set[`targets.${index}.endedAt`] = new Date();
  // Within one phase, progress only rises (the same reordering applies).
  if (update.progress !== undefined && !(update.status === target.status && update.progress < target.progress)) {
    set[`targets.${index}.progress`] = update.progress;
  }
  if (update.error !== undefined) set[`targets.${index}.error`] = update.error;
  else if (target.status === 'error') set[`targets.${index}.error`] = null;
  if (update.packageName !== undefined) set[`targets.${index}.packageName`] = update.packageName;

  // Conditional on the status this was decided against still allowing it:
  // two reports read at once must not let the later-written one win blindly.
  const written = await InstallRun.updateOne(
    { _id: run._id, [`targets.${index}.status`]: { $in: statusesBefore(update.status) } },
    { $set: set },
  );
  if (written.matchedCount === 0) return run;
  for (const [key, value] of Object.entries(set)) {
    (target as unknown as Record<string, unknown>)[key.slice(`targets.${index}.`.length)] = value;
  }
  const lockId = installLockId(String(run._id));
  if (target.status === 'done' || target.status === 'error') {
    await releaseInstallLock(lockId, target.machineId, target.deviceUdid);
  } else {
    // Progress renews the lock, so a long download is not taken by the lock-TTL sweep.
    await Device.updateOne(
      { udid: target.deviceUdid, machineId: target.machineId, 'lock.sessionId': lockId },
      { 'lock.acquiredAt': new Date() },
    );
  }
  publishInstallEvent(installRunId, {
    type: 'target',
    deviceUdid,
    status: target.status,
    progress: target.progress,
    error: target.error ?? undefined,
  });
  return run;
}

/**
 * Fails `queued` install targets stranded on hosts that have stayed offline.
 *
 * `failAbandonedInstallTargets` deliberately leaves `queued` alone when a host
 * first goes stale, because the returning agent resumes those. But a host
 * that stays down turns that into a silent dead end: the install sits
 * "queued" indefinitely and whoever is waiting on it never learns why. A
 * production farm in this domain fails these after 3 minutes ("agent with no
 * heartbeat in 3 min, or job still queued after 3 min → fail now"); the
 * caller applies the same rule by passing hosts offline that long and a
 * matching `createdBefore`, so a target queued *just* before a blip is not
 * failed by it.
 */
export async function failStrandedQueuedInstallTargets(machineIds: string[], createdBefore: Date): Promise<number> {
  if (machineIds.length === 0) return 0;
  const match = { machineId: { $in: machineIds }, status: 'queued' };
  const result = await InstallRun.updateMany(
    { createdAt: { $lt: createdBefore }, targets: { $elemMatch: match } },
    {
      $set: {
        'targets.$[t].status': 'error',
        'targets.$[t].error': 'Host agent offline — the install was never picked up',
        'targets.$[t].endedAt': new Date(),
      },
    },
    { arrayFilters: [{ 't.machineId': match.machineId, 't.status': 'queued' }] },
  );
  return result.modifiedCount;
}

export interface PrestageBuild {
  buildId: string;
  sizeBytes: number | null;
  artifactUrl: string | null;
}

/** Apps installed on this host within this window are worth keeping warm. */
export const PRESTAGE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const PRESTAGE_MAX = 3;

/**
 * Builds this host's agent should hold in its cache before anyone asks: for
 * each app (project + platform) installed on one of its devices in the last
 * 14 days, the newest ready build. The agent downloads them in the
 * background, so the next install of a new build starts with no transfer.
 * At most three, newest first, to bound the disk an agent spends on it.
 */
export async function getPrestageBuildsForMachine(machineId: string, now = Date.now()): Promise<PrestageBuild[]> {
  const recent = await InstallRun.find({
    createdAt: { $gte: new Date(now - PRESTAGE_WINDOW_MS) },
    targets: { $elemMatch: { machineId, status: 'done' } },
  }).select('project platform');
  const apps = new Map<string, { project: string; platform: string }>();
  for (const r of recent) apps.set(`${r.project}|${r.platform}`, { project: r.project, platform: r.platform });

  const out: Array<PrestageBuild & { createdAt: number }> = [];
  for (const app of apps.values()) {
    const newest = await getNewestReadyBuild(app.project, app.platform);
    if (newest) out.push(newest);
  }
  return out
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, PRESTAGE_MAX)
    .map(({ createdAt: _createdAt, ...b }) => b);
}

