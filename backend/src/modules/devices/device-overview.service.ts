import { ExecutionRun } from '../execution/execution-run.model';
import { InstallRun } from '../device-installs/install-run.model';
import { UninstallRun } from '../device-installs/uninstall-run.model';
import { Build } from '../builds/build.model';
import { deviceKey } from '../device-installs/install-runs.service';

/**
 * What the device list shows beside each phone, fetched for the whole fleet in
 * a few queries rather than one per card:
 *
 *  - run health: the last N finished run outcomes on that device, newest
 *    first, so a flaky phone is visible where someone picks a phone;
 *  - installed builds: what is on the device now, by the same rule as
 *    `getInstalledDevicesForBuild` (the newest successful install per app on
 *    that device, unless a later successful uninstall removed it).
 *
 * Grouped by host + udid: emulator serials repeat across hosts.
 */
export interface RunHealthEntry {
  runId: string;
  status: 'passed' | 'failed' | 'cancelled';
  at: Date;
}

export interface InstalledBuildEntry {
  buildId: string;
  project: string;
  platform: string;
  version: string | null;
  installedAt: Date | null;
}

export interface DeviceOverview {
  machineId: string;
  udid: string;
  runHealth: RunHealthEntry[];
  installed: InstalledBuildEntry[];
}

/** Both, merged per device, for `GET /api/devices/overview`. */
export async function getDeviceOverview(limit = 10): Promise<DeviceOverview[]> {
  const [health, installed] = await Promise.all([getRunHealth(limit), getInstalledBuildsByDevice()]);
  const byKey = new Map<string, DeviceOverview>();
  const entry = (machineId: string, udid: string) => {
    const key = deviceKey(machineId, udid);
    let e = byKey.get(key);
    if (!e) byKey.set(key, (e = { machineId, udid, runHealth: [], installed: [] }));
    return e;
  };
  for (const h of health) entry(h.machineId, h.udid).runHealth = h.runs;
  for (const i of installed) entry(i.machineId, i.udid).installed = i.builds;
  return [...byKey.values()];
}

export async function getRunHealth(limit = 10): Promise<Array<{ machineId: string; udid: string; runs: RunHealthEntry[] }>> {
  const rows = await ExecutionRun.aggregate<{ _id: { machineId: string; udid: string }; runs: RunHealthEntry[] }>([
    { $match: { status: { $in: ['passed', 'failed', 'cancelled'] } } },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: { machineId: '$machineId', udid: '$deviceUdid' },
        runs: { $push: { runId: { $toString: '$_id' }, status: '$status', at: { $ifNull: ['$endedAt', '$createdAt'] } } },
      },
    },
    { $project: { runs: { $slice: ['$runs', limit] } } },
  ]);
  return rows.map((r) => ({ machineId: r._id.machineId, udid: r._id.udid, runs: r.runs }));
}

export async function getInstalledBuildsByDevice(): Promise<Array<{ machineId: string; udid: string; builds: InstalledBuildEntry[] }>> {
  const runs = await InstallRun.find({ 'targets.status': 'done' }).sort({ createdAt: 1 });
  // device + app (project/platform) -> newest successful install; later runs overwrite earlier ones.
  const latest = new Map<
    string,
    { key: string; machineId: string; udid: string; buildId: string; project: string; platform: string; packageName: string | null; installedAt: Date | null }
  >();
  for (const run of runs) {
    for (const t of run.targets) {
      if (t.status !== 'done') continue;
      const key = deviceKey(t.machineId, t.deviceUdid);
      latest.set(`${key}|${run.project}|${run.platform}`, {
        key,
        machineId: t.machineId,
        udid: t.deviceUdid,
        buildId: run.buildId.toString(),
        project: run.project,
        platform: run.platform,
        packageName: t.packageName,
        installedAt: t.endedAt,
      });
    }
  }
  if (latest.size === 0) return [];

  const uninstalls = await UninstallRun.find({ 'targets.status': 'done' });
  const removedAt = new Map<string, Date>(); // device|package -> newest completed uninstall
  for (const run of uninstalls) {
    for (const t of run.targets) {
      if (t.status !== 'done' || !t.endedAt) continue;
      const k = `${deviceKey(t.machineId, t.deviceUdid)}|${run.packageName}`;
      const prev = removedAt.get(k);
      if (!prev || t.endedAt > prev) removedAt.set(k, t.endedAt);
    }
  }

  const current = [...latest.values()].filter((e) => {
    if (!e.packageName) return true;
    const removed = removedAt.get(`${e.key}|${e.packageName}`);
    return !removed || (e.installedAt !== null && removed <= e.installedAt);
  });
  const builds = await Build.find({ _id: { $in: [...new Set(current.map((e) => e.buildId))] } }).select('version');
  const versionOf = new Map(builds.map((b) => [String(b._id), b.version]));

  const out = new Map<string, { machineId: string; udid: string; builds: InstalledBuildEntry[] }>();
  for (const e of current) {
    let d = out.get(e.key);
    if (!d) out.set(e.key, (d = { machineId: e.machineId, udid: e.udid, builds: [] }));
    d.builds.push({
      buildId: e.buildId,
      project: e.project,
      platform: e.platform,
      version: versionOf.get(e.buildId) ?? null,
      installedAt: e.installedAt,
    });
  }
  return [...out.values()];
}
