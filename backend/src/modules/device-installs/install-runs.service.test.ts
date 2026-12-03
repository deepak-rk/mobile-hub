import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { InstallRun } from './install-run.model';
import { UninstallRun } from './uninstall-run.model';
import { Build } from '../builds/build.model';
import { Device } from '../devices/device.model';
import * as buildsService from '../builds/builds.service';
import * as devicesService from '../devices/devices.service';
import {
  BuildNotReadyError,
  IncompatibleDeviceError,
  UnknownDeviceError,
  triggerInstallRun,
  getPendingInstallsForMachine,
  getInstalledCountsForProject,
  getActiveInstallCountForMachine,
  reportTargetProgress,
  acceptsProgress,
  getInstalledDevicesForBuild,
} from './install-runs.service';

afterEach(() => {
  vi.restoreAllMocks();
});

const readyBuild = {
  _id: 'build-1',
  id: 'build-1',
  project: 'demo-app',
  platform: 'android' as const,
  status: 'ready' as const,
};

describe('triggerInstallRun', () => {
  it('rejects a build that is not ready', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue({ ...readyBuild, status: 'downloading' } as never);

    await expect(triggerInstallRun({ buildId: 'build-1', devices: [{ udid: 'd1' }], triggeredBy: 'user-1' })).rejects.toThrow(
      BuildNotReadyError,
    );
  });

  it('rejects a target device that does not exist', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(devicesService, 'resolveDevice').mockResolvedValue(null);

    await expect(
      triggerInstallRun({ buildId: 'build-1', devices: [{ udid: 'ghost' }], triggeredBy: 'user-1' }),
    ).rejects.toThrow(UnknownDeviceError);
  });

  it('rejects a device whose platform the artifact cannot run on', async () => {
    // The frontend already filters the picker by platform, but a filtered
    // picker is a convenience, never a guarantee — without this check an
    // Android APK aimed at an iOS device failed late and confusingly at the
    // agent instead of being refused up front.
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never); // android
    vi.spyOn(devicesService, 'resolveDevice').mockResolvedValue({
      udid: 'iphone-1',
      machineId: 'host-1',
      platform: 'ios',
    } as never);

    await expect(
      triggerInstallRun({ buildId: 'build-1', devices: [{ udid: 'iphone-1' }], triggeredBy: 'user-1' }),
    ).rejects.toThrow(IncompatibleDeviceError);
  });

  it('rejects the whole run if any one target is incompatible', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(devicesService, 'resolveDevice').mockImplementation(
      async (udid) => ({ udid, machineId: 'host-1', platform: udid === 'bad' ? 'ios' : 'android' }) as never,
    );
    const create = vi.spyOn(InstallRun, 'create');

    await expect(
      triggerInstallRun({ buildId: 'build-1', devices: [{ udid: 'ok' }, { udid: 'bad' }], triggeredBy: 'user-1' }),
    ).rejects.toThrow(IncompatibleDeviceError);
    // Nothing partially created — the caller fixes the selection and retries.
    expect(create).not.toHaveBeenCalled();
  });

  it('creates one queued target per device, locking each free device for the install', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(devicesService, 'resolveDevice').mockImplementation(
      async (udid) => ({ udid, machineId: 'host-1', platform: 'android', lock: null }) as never,
    );
    const lock = vi.spyOn(Device, 'findOneAndUpdate').mockResolvedValue({} as never);
    const create = vi.spyOn(InstallRun, 'create').mockResolvedValue({ targets: [] } as never);

    await triggerInstallRun({ buildId: 'build-1', devices: [{ udid: 'd1' }, { udid: 'd2' }], triggeredBy: 'user-1' });

    const passedTargets = (create.mock.calls[0][0] as { targets: { deviceUdid: string; status: string }[] }).targets;
    expect(passedTargets).toHaveLength(2);
    expect(passedTargets.every((t) => t.status === 'queued')).toBe(true);
    // Locked with the install run's own id, only when free (lock: null in the filter).
    expect(lock).toHaveBeenCalledTimes(2);
    const [filter, update] = lock.mock.calls[0] as [Record<string, unknown>, { lock: { sessionId: string } }];
    expect(filter).toMatchObject({ udid: 'd1', machineId: 'host-1', lock: null });
    expect(update.lock.sessionId).toMatch(/^install:[0-9a-f]{24}$/);
  });
});

describe('getPendingInstallsForMachine', () => {
  // The per-target delivery claim (MongoDB-tested in install-lock.test.ts): granted here.
  beforeEach(() => {
    vi.spyOn(InstallRun, 'updateOne').mockResolvedValue({ modifiedCount: 1 } as never);
  });

  it('only returns targets for the requested machine that are still queued', async () => {
    vi.spyOn(InstallRun, 'find').mockResolvedValue([
      {
        id: 'run-1',
        buildId: { toString: () => 'build-1' },
        platform: 'android',
        targets: [
          { deviceUdid: 'd1', machineId: 'host-1', status: 'queued' },
          { deviceUdid: 'd2', machineId: 'host-1', status: 'done' }, // already finished
          { deviceUdid: 'd3', machineId: 'host-2', status: 'queued' }, // different host
        ],
      },
    ] as never);
    // The artifact size travels with the pending install so the agent always
    // has an honest denominator, even when the artifact response carries no
    // Content-Length (a proxy using chunked encoding drops it).
    vi.spyOn(Build, 'find').mockReturnValue({
      select: vi.fn().mockResolvedValue([{ id: 'build-1', sizeBytes: 4242, artifactUrl: 'https://example.com/app.apk' }]),
    } as never);

    const pending = await getPendingInstallsForMachine('host-1');

    expect(pending).toEqual([
      {
        installRunId: 'run-1',
        deviceUdid: 'd1',
        buildId: 'build-1',
        platform: 'android',
        sizeBytes: 4242,
        artifactUrl: 'https://example.com/app.apk',
        grantPermissions: false,
      },
    ]);
  });

  it('carries the org-wide grantPermissionsOnInstall toggle onto every pending target', async () => {
    vi.spyOn(InstallRun, 'find').mockResolvedValue([
      {
        id: 'run-1',
        buildId: { toString: () => 'build-1' },
        platform: 'android',
        targets: [{ deviceUdid: 'd1', machineId: 'host-1', status: 'queued' }],
      },
    ] as never);
    vi.spyOn(Build, 'find').mockReturnValue({
      select: vi.fn().mockResolvedValue([{ id: 'build-1', sizeBytes: 4242, artifactUrl: '' }]),
    } as never);

    const [pending] = await getPendingInstallsForMachine('host-1', true);

    expect(pending.grantPermissions).toBe(true);
  });

  it('sends a null artifactUrl when the build has none (e.g. a file:// source, or none reported)', async () => {
    vi.spyOn(InstallRun, 'find').mockResolvedValue([
      {
        id: 'run-1',
        buildId: { toString: () => 'build-1' },
        platform: 'android',
        targets: [{ deviceUdid: 'd1', machineId: 'host-1', status: 'queued' }],
      },
    ] as never);
    vi.spyOn(Build, 'find').mockReturnValue({
      select: vi.fn().mockResolvedValue([{ id: 'build-1', sizeBytes: 4242, artifactUrl: '' }]),
    } as never);

    const [pending] = await getPendingInstallsForMachine('host-1');

    expect(pending.artifactUrl).toBeNull();
  });

  it('sends a null size rather than guessing when the build record has none', async () => {
    vi.spyOn(InstallRun, 'find').mockResolvedValue([
      {
        id: 'run-1',
        buildId: { toString: () => 'build-1' },
        platform: 'android',
        targets: [{ deviceUdid: 'd1', machineId: 'host-1', status: 'queued' }],
      },
    ] as never);
    vi.spyOn(Build, 'find').mockReturnValue({
      select: vi.fn().mockResolvedValue([{ id: 'build-1', sizeBytes: null }]),
    } as never);

    const [pending] = await getPendingInstallsForMachine('host-1');

    // The agent must then show indeterminate progress, not a fabricated bar.
    expect(pending.sizeBytes).toBeNull();
  });

  it('seeds the package an earlier install of the same build was identified as', async () => {
    const queued = {
      id: 'run-2',
      buildId: { toString: () => 'build-1' },
      platform: 'android',
      targets: [{ deviceUdid: 'd1', machineId: 'host-1', status: 'queued' }],
    };
    const earlier = { buildId: { toString: () => 'build-1' }, targets: [{ packageName: 'com.example.app' }] };
    vi.spyOn(InstallRun, 'find')
      .mockResolvedValueOnce([queued] as never)
      .mockResolvedValueOnce([earlier] as never);
    vi.spyOn(Build, 'find').mockReturnValue({
      select: vi.fn().mockResolvedValue([{ id: 'build-1', sizeBytes: 1, artifactUrl: '' }]),
    } as never);

    const [pending] = await getPendingInstallsForMachine('host-1');

    expect(pending.knownPackage).toBe('com.example.app');
  });
});

describe('getActiveInstallCountForMachine', () => {
  it('counts in-flight targets scoped to the requested machine', async () => {
    const countDocuments = vi.spyOn(InstallRun, 'countDocuments').mockResolvedValue(2 as never);

    const count = await getActiveInstallCountForMachine('host-1');

    expect(count).toBe(2);
    expect(countDocuments).toHaveBeenCalledWith({
      'targets.machineId': 'host-1',
      'targets.status': { $in: ['queued', 'downloading', 'transferring', 'installing', 'granting-permissions'] },
    });
  });
});

describe('reportTargetProgress', () => {
  let written: { mockResolvedValue: (v: never) => unknown };
  beforeEach(() => {
    vi.spyOn(Device, 'updateOne').mockResolvedValue({} as never);
    written = vi.spyOn(InstallRun, 'updateOne').mockResolvedValue({ matchedCount: 1 } as never);
  });

  function fakeRun(status = 'queued', progress = 0, error: string | null = null) {
    return {
      _id: 'run-1',
      id: 'run-1',
      buildId: { toString: () => 'build-1' },
      targets: [{ deviceUdid: 'd1', machineId: 'host-1', status, progress, error, startedAt: null, endedAt: null }],
    };
  }

  it('ignores a progress report that arrives after the install ended', async () => {
    const doc = fakeRun('done', 100);
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(doc as never);

    await reportTargetProgress('run-1', 'd1', { status: 'transferring', progress: 97 });

    expect(doc.targets[0].status).toBe('done');
    expect(written).not.toHaveBeenCalled();
  });

  it('ignores a report from an earlier phase, and never lowers progress within one', async () => {
    const doc = fakeRun('installing', 100);
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(doc as never);
    await reportTargetProgress('run-1', 'd1', { status: 'transferring', progress: 80 });
    expect(doc.targets[0].status).toBe('installing');

    const moving = fakeRun('transferring', 60);
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(moving as never);
    await reportTargetProgress('run-1', 'd1', { status: 'transferring', progress: 40 });
    expect(moving.targets[0].progress).toBe(60);
  });

  it('writes only while the stored status still allows it', async () => {
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(fakeRun('downloading', 10) as never);

    await reportTargetProgress('run-1', 'd1', { status: 'transferring', progress: 5 });

    expect(written).toHaveBeenCalledWith(
      { _id: 'run-1', 'targets.0.status': { $in: ['queued', 'downloading', 'transferring'] } },
      expect.anything(),
    );
  });

  it('leaves the target alone when a concurrent report won the write', async () => {
    written.mockResolvedValue({ matchedCount: 0 } as never);
    const doc = fakeRun('installing', 100);
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(doc as never);

    await reportTargetProgress('run-1', 'd1', { status: 'done', progress: 100 });

    expect(doc.targets[0].status).toBe('installing');
  });

  it('lets a late done replace the error the hub wrote when the host went quiet', async () => {
    const doc = fakeRun('error', 50, 'Host agent stopped responding mid-install');
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(doc as never);

    await reportTargetProgress('run-1', 'd1', { status: 'done', progress: 100 });

    expect(doc.targets[0].status).toBe('done');
    expect(doc.targets[0].error).toBeNull();
  });

  it('mutates the matching target and stamps startedAt on the first non-queued report', async () => {
    const doc = fakeRun();
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(doc as never);

    await reportTargetProgress('run-1', 'd1', { status: 'downloading', progress: 40 });

    const target = doc.targets[0];
    expect(target.status).toBe('downloading');
    expect(target.progress).toBe(40);
    expect(target.startedAt).toBeInstanceOf(Date);
    expect(target.endedAt).toBeNull();
  });

  it('stamps endedAt on a terminal status', async () => {
    const doc = fakeRun();
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(doc as never);

    await reportTargetProgress('run-1', 'd1', { status: 'error', error: 'adb install failed' });

    expect(doc.targets[0].status).toBe('error');
    expect(doc.targets[0].error).toBe('adb install failed');
    expect(doc.targets[0].endedAt).toBeInstanceOf(Date);
  });

  it('returns null for an unknown run', async () => {
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(null as never);

    expect(await reportTargetProgress('nope', 'd1', { status: 'done' })).toBeNull();
  });

  it('returns null for an unknown target on a real run', async () => {
    vi.spyOn(InstallRun, 'findById').mockResolvedValue(fakeRun() as never);

    expect(await reportTargetProgress('run-1', 'not-a-target', { status: 'done' })).toBeNull();
  });
});

describe('acceptsProgress', () => {
  it('moves forward only, and an ended target only from error to done', () => {
    expect(acceptsProgress('downloading', 'installing')).toBe(true);
    expect(acceptsProgress('installing', 'installing')).toBe(true);
    expect(acceptsProgress('installing', 'transferring')).toBe(false);
    expect(acceptsProgress('done', 'error')).toBe(false);
    expect(acceptsProgress('done', 'done')).toBe(false);
    expect(acceptsProgress('error', 'installing')).toBe(false);
    expect(acceptsProgress('error', 'done')).toBe(true);
  });
});

describe('getInstalledCountsForProject', () => {
  it('counts each device under the build it holds now, on both platforms', async () => {
    const find = vi.spyOn(InstallRun, 'find');
    find
      .mockReturnValueOnce({
        sort: vi.fn().mockResolvedValue([
          {
            id: 'run-1',
            buildId: { toString: () => 'build-1' },
            targets: [
              { machineId: 'h', deviceUdid: 'd1', status: 'done', endedAt: new Date('2026-01-01'), packageName: 'com.shop' },
              { machineId: 'h', deviceUdid: 'd2', status: 'done', endedAt: new Date('2026-01-01'), packageName: 'com.shop' },
              { machineId: 'h', deviceUdid: 'd3', status: 'done', endedAt: new Date('2026-01-01'), packageName: 'com.shop' },
            ],
          },
          // d1 moved on to build-2.
          { id: 'run-2', buildId: { toString: () => 'build-2' }, targets: [{ machineId: 'h', deviceUdid: 'd1', status: 'done', endedAt: new Date('2026-01-02'), packageName: 'com.shop' }] },
        ]),
      } as never)
      .mockReturnValueOnce({
        sort: vi.fn().mockResolvedValue([
          { id: 'run-3', buildId: { toString: () => 'build-ios' }, targets: [{ machineId: 'mac', deviceUdid: 'sim-1', status: 'done', endedAt: new Date('2026-01-01'), packageName: null }] },
        ]),
      } as never);
    // d3's copy was uninstalled after it arrived.
    vi.spyOn(UninstallRun, 'find').mockResolvedValue([
      { packageName: 'com.shop', targets: [{ machineId: 'h', deviceUdid: 'd3', status: 'done', endedAt: new Date('2026-01-03') }] },
    ] as never);

    expect(await getInstalledCountsForProject('shop')).toEqual({ 'build-1': 1, 'build-2': 1, 'build-ios': 1 });
    expect(find.mock.calls.map((c) => ((c as unknown[])[0] as { platform: string }).platform)).toEqual(['android', 'ios']);
  });
});

describe('getInstalledDevicesForBuild', () => {
  it('reports each device only under the build it most recently, successfully received', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(InstallRun, 'find').mockReturnValue({
      // Oldest first — the function relies on this order to let the later
      // write win when folding into a per-device map.
      sort: vi.fn().mockResolvedValue([
        {
          id: 'run-1',
          buildId: { toString: () => 'build-1' },
          targets: [
            { deviceUdid: 'd1', status: 'done', endedAt: new Date('2026-01-01') },
            { deviceUdid: 'd2', status: 'done', endedAt: new Date('2026-01-01') },
          ],
        },
        {
          // A later install of a *different* build onto d1 — this build.md
          // supersedes build-1 there, so d1 must not be reported for build-1
          // any more even though it really did receive it once.
          id: 'run-2',
          buildId: { toString: () => 'build-2' },
          targets: [{ deviceUdid: 'd1', status: 'done', endedAt: new Date('2026-01-02') }],
        },
      ]),
    } as never);
    vi.spyOn(devicesService, 'getDevicesByUdids').mockResolvedValue([
      { udid: 'd2', name: 'Pixel 7' },
    ] as never);

    const result = await getInstalledDevicesForBuild('build-1');

    expect(result).toEqual([
      { deviceUdid: 'd2', deviceName: 'Pixel 7', installRunId: 'run-1', installedAt: new Date('2026-01-01') },
    ]);
  });

  it('reports a null deviceName rather than guessing when the device is no longer known', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(InstallRun, 'find').mockReturnValue({
      sort: vi.fn().mockResolvedValue([
        {
          id: 'run-1',
          buildId: { toString: () => 'build-1' },
          targets: [{ deviceUdid: 'gone', status: 'done', endedAt: new Date('2026-01-01') }],
        },
      ]),
    } as never);
    vi.spyOn(devicesService, 'getDevicesByUdids').mockResolvedValue([] as never);

    const result = await getInstalledDevicesForBuild('build-1');

    expect(result).toEqual([
      { deviceUdid: 'gone', deviceName: null, installRunId: 'run-1', installedAt: new Date('2026-01-01') },
    ]);
  });

  it("carries a done target's non-fatal note through as `note`", async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(InstallRun, 'find').mockReturnValue({
      sort: vi.fn().mockResolvedValue([
        {
          id: 'run-1',
          buildId: { toString: () => 'build-1' },
          targets: [
            {
              deviceUdid: 'd1',
              status: 'done',
              endedAt: new Date('2026-01-01'),
              error: 'Installed, but 1 runtime permission(s) could not be granted: android.permission.CAMERA.',
            },
          ],
        },
      ]),
    } as never);
    vi.spyOn(devicesService, 'getDevicesByUdids').mockResolvedValue([] as never);

    const [row] = await getInstalledDevicesForBuild('build-1');

    expect(row.note).toContain('android.permission.CAMERA');
  });

  it('returns empty for an unknown build, without querying installs at all', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(null);
    const find = vi.spyOn(InstallRun, 'find');

    expect(await getInstalledDevicesForBuild('ghost')).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it('excludes a device whose package was successfully uninstalled after this install completed', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(InstallRun, 'find').mockReturnValue({
      sort: vi.fn().mockResolvedValue([
        {
          id: 'run-1',
          buildId: { toString: () => 'build-1' },
          targets: [
            { deviceUdid: 'd1', status: 'done', endedAt: new Date('2026-01-01'), packageName: 'com.example.app' },
            { deviceUdid: 'd2', status: 'done', endedAt: new Date('2026-01-01'), packageName: 'com.example.app' },
          ],
        },
      ]),
    } as never);
    vi.spyOn(UninstallRun, 'find').mockResolvedValue([
      {
        packageName: 'com.example.app',
        // Only d1 was uninstalled, and only after the install completed.
        targets: [{ deviceUdid: 'd1', status: 'done', endedAt: new Date('2026-01-02') }],
      },
    ] as never);
    vi.spyOn(devicesService, 'getDevicesByUdids').mockResolvedValue([{ udid: 'd2', name: 'Pixel 7' }] as never);

    const result = await getInstalledDevicesForBuild('build-1');

    expect(result.map((d) => d.deviceUdid)).toEqual(['d2']);
  });

  it('does not exclude a device that was uninstalled and then reinstalled', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(InstallRun, 'find').mockReturnValue({
      sort: vi.fn().mockResolvedValue([
        {
          id: 'run-1',
          buildId: { toString: () => 'build-1' },
          // The reinstall (Jan 3) is after the uninstall (Jan 2) mocked below.
          targets: [{ deviceUdid: 'd1', status: 'done', endedAt: new Date('2026-01-03'), packageName: 'com.example.app' }],
        },
      ]),
    } as never);
    vi.spyOn(UninstallRun, 'find').mockResolvedValue([
      {
        packageName: 'com.example.app',
        targets: [{ deviceUdid: 'd1', status: 'done', endedAt: new Date('2026-01-02') }],
      },
    ] as never);
    vi.spyOn(devicesService, 'getDevicesByUdids').mockResolvedValue([{ udid: 'd1', name: 'Pixel 7' }] as never);

    const result = await getInstalledDevicesForBuild('build-1');

    expect(result.map((d) => d.deviceUdid)).toEqual(['d1']);
  });
});

/**
 * Regression (2026-11-21): keyed by udid alone, two hosts' emulator-5554
 * merged into one entry — a later install of another build on host B hid
 * host A's install, and an uninstall on one host hid the other.
 */
describe('getInstalledDevicesForBuild — same udid on two hosts', () => {
  it('reports each host separately, and an uninstall on one host does not hide the other', async () => {
    vi.spyOn(buildsService, 'getBuild').mockResolvedValue(readyBuild as never);
    vi.spyOn(InstallRun, 'find').mockReturnValue({
      sort: vi.fn().mockResolvedValue([
        {
          id: 'run-1',
          buildId: { toString: () => 'build-1' },
          targets: [
            { deviceUdid: 'emulator-5554', machineId: 'host-a', status: 'done', endedAt: new Date('2026-01-01'), packageName: 'com.x' },
            { deviceUdid: 'emulator-5554', machineId: 'host-b', status: 'done', endedAt: new Date('2026-01-01'), packageName: 'com.x' },
          ],
        },
      ]),
    } as never);
    vi.spyOn(UninstallRun, 'find').mockResolvedValue([
      {
        packageName: 'com.x',
        targets: [{ deviceUdid: 'emulator-5554', machineId: 'host-b', status: 'done', endedAt: new Date('2026-01-02') }],
      },
    ] as never);
    vi.spyOn(devicesService, 'getDevicesByUdids').mockResolvedValue([
      { udid: 'emulator-5554', machineId: 'host-a', name: 'Emu A' },
      { udid: 'emulator-5554', machineId: 'host-b', name: 'Emu B' },
    ] as never);

    const result = await getInstalledDevicesForBuild('build-1');

    expect(result.map((d) => `${d.machineId}:${d.deviceName}`)).toEqual(['host-a:Emu A']);
  });
});
