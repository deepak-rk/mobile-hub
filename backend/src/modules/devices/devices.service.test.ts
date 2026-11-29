import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { Device } from './device.model';
import {
  syncDevices,
  getDevice,
  resolveDevice,
  findReportedTarget,
  AmbiguousDeviceError,
  acquireLock,
  releaseLock,
  renewLock,
  releaseExpiredLocks,
  getDevicesByUdids,
} from './devices.service';

/**
 * `syncDevices` used to force-set `status:'idle'` on every rediscovered
 * device, even one currently locked — a routine re-sync while in-use
 * silently wiped the "in use" status while leaving the lock subdocument
 * intact. Fixed by never touching `status` on upsert except the explicit
 * offline->idle reconnect update. These pin that behaviour directly against
 * the Mongoose calls, since the fix is entirely about what `syncDevices`
 * does NOT put in its update document.
 */
afterEach(() => {
  vi.restoreAllMocks();
});
// The sync and expiry paths read the devices they are about to change (for the
// activity log); with no database those reads return nothing.
beforeEach(() => {
  vi.spyOn(Device, 'find').mockReturnValue({ select: () => Promise.resolve([]) } as never);
});

describe('syncDevices', () => {
  it('upserts discovered devices without ever setting `status`', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);
    vi.spyOn(Device, 'updateMany').mockResolvedValue({ modifiedCount: 0 } as never);

    await syncDevices('host-1', [
      { udid: 'd1', platform: 'android', name: 'Pixel', osVersion: '14', model: 'Pixel 7', connectionType: 'usb' },
    ]);

    expect(findOneAndUpdate).toHaveBeenCalledTimes(1);
    const [, update] = findOneAndUpdate.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(update).not.toHaveProperty('status');
  });

  it('flips a reconnected device from offline back to idle', async () => {
    vi.spyOn(Device, 'findOneAndUpdate').mockResolvedValue({} as never);
    const updateMany = vi.fn().mockResolvedValue({ modifiedCount: 0 });
    vi.spyOn(Device, 'updateMany').mockImplementation(updateMany as never);

    await syncDevices('host-1', [
      { udid: 'd1', platform: 'android', name: 'Pixel', osVersion: '14', model: 'Pixel 7', connectionType: 'usb' },
    ]);

    expect(updateMany).toHaveBeenNthCalledWith(
      1,
      { machineId: 'host-1', udid: { $in: ['d1'] }, status: 'offline' },
      { status: 'idle' },
    );
  });

  it('marks devices no longer reported as offline and releases their lock', async () => {
    vi.spyOn(Device, 'findOneAndUpdate').mockResolvedValue({} as never);
    const updateMany = vi.fn().mockResolvedValue({ modifiedCount: 1 });
    vi.spyOn(Device, 'updateMany').mockImplementation(updateMany as never);

    const result = await syncDevices('host-1', []);

    expect(updateMany).toHaveBeenNthCalledWith(
      2,
      { machineId: 'host-1', udid: { $nin: [] }, status: { $ne: 'offline' } },
      { status: 'offline', isLocallyReachable: false, lock: null },
    );
    expect(result.markedOffline).toBe(1);
  });

  it('does not touch status or lock for a device that stays known and online', async () => {
    // Regression: a routine re-sync of a locked device must leave
    // status:'in-use' and its lock subdocument untouched.
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);
    vi.spyOn(Device, 'updateMany').mockResolvedValue({ modifiedCount: 0 } as never);

    await syncDevices('host-1', [
      { udid: 'd1', platform: 'android', name: 'Pixel', osVersion: '14', model: 'Pixel 7', connectionType: 'usb' },
    ]);

    const [, update] = findOneAndUpdate.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(update).not.toHaveProperty('status');
    expect(update).not.toHaveProperty('lock');
  });
});

describe('getDevice', () => {
  it('falls back to a udid-only lookup when machineId is omitted', async () => {
    const findOne = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOne').mockImplementation(findOne as never);

    await getDevice('d1');

    expect(findOne).toHaveBeenCalledWith({ udid: 'd1' });
  });

  it('narrows to the requested host when machineId is supplied — the same udid can exist on two hosts', async () => {
    const findOne = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOne').mockImplementation(findOne as never);

    await getDevice('d1', 'host-1');

    expect(findOne).toHaveBeenCalledWith({ udid: 'd1', machineId: 'host-1' });
  });
});

describe('acquireLock', () => {
  it('only succeeds if no lock currently exists (atomic filter)', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null);
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);

    const result = await acquireLock('d1', 'user-1', 'sess-1', 'testing');

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { udid: 'd1', lock: null },
      expect.objectContaining({ status: 'in-use' }),
      { new: true },
    );
    // Mongo returning null means the atomic filter didn't match (already locked).
    expect(result).toBeNull();
  });

  it('narrows to the requested host when machineId is supplied — the same udid can exist on two hosts', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);

    await acquireLock('d1', 'user-1', 'sess-1', 'testing', 'host-1');

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { udid: 'd1', machineId: 'host-1', lock: null },
      expect.objectContaining({ status: 'in-use' }),
      { new: true },
    );
  });
});

describe('releaseLock', () => {
  it('a non-admin can only release their own lock', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);

    await releaseLock('d1', 'user-1', false);

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { udid: 'd1', 'lock.heldBy': 'user-1' },
      { lock: null, status: 'idle' },
      { new: false },
    );
  });

  it('an admin can release any lock regardless of owner', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);

    await releaseLock('d1', 'admin-1', true);

    expect(findOneAndUpdate).toHaveBeenCalledWith({ udid: 'd1' }, { lock: null, status: 'idle' }, { new: false });
  });

  it('narrows to the requested host when machineId is supplied, for both the admin and owner filter shapes', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);

    await releaseLock('d1', 'user-1', false, 'host-1');
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { udid: 'd1', 'lock.heldBy': 'user-1', machineId: 'host-1' },
      { lock: null, status: 'idle' },
      { new: false },
    );

    await releaseLock('d1', 'admin-1', true, 'host-1');
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { udid: 'd1', machineId: 'host-1' },
      { lock: null, status: 'idle' },
      { new: false },
    );
  });
});

describe('renewLock', () => {
  it('a non-admin can only renew their own lock', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);

    await renewLock('d1', 'user-1', false);

    const [filter, update] = findOneAndUpdate.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(filter).toEqual({ udid: 'd1', 'lock.heldBy': 'user-1' });
    expect(update).toHaveProperty('lock.acquiredAt');
    // The lock itself (holder, reason) is untouched — only the TTL clock moves.
    expect(update).not.toHaveProperty('status');
  });

  it('narrows to the requested host when machineId is supplied', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);

    await renewLock('d1', 'user-1', false, 'host-1');

    const [filter] = findOneAndUpdate.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(filter).toEqual({ udid: 'd1', 'lock.heldBy': 'user-1', machineId: 'host-1' });
  });

  it('an admin can renew any held lock', async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue({});
    vi.spyOn(Device, 'findOneAndUpdate').mockImplementation(findOneAndUpdate as never);

    await renewLock('d1', 'admin-1', true);

    const [filter] = findOneAndUpdate.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(filter).toEqual({ udid: 'd1', lock: { $ne: null } });
  });
});

describe('releaseExpiredLocks', () => {
  it('does nothing when the TTL is disabled (null)', async () => {
    const updateMany = vi.fn();
    vi.spyOn(Device, 'updateMany').mockImplementation(updateMany as never);

    const released = await releaseExpiredLocks(null);

    expect(released).toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('releases only locks older than the TTL, and flips status back to idle', async () => {
    const updateMany = vi.fn().mockResolvedValue({ modifiedCount: 2 });
    vi.spyOn(Device, 'updateMany').mockImplementation(updateMany as never);

    const before = Date.now();
    const released = await releaseExpiredLocks(45);
    const after = Date.now();

    expect(released).toBe(2);
    const [filter, update] = updateMany.mock.calls[0] as [
      { lock: unknown; 'lock.acquiredAt': { $lt: Date } },
      Record<string, unknown>,
    ];
    expect(filter.lock).toEqual({ $ne: null });
    const cutoff = filter['lock.acquiredAt'].$lt.getTime();
    // Cutoff should be ~45 minutes before "now", bracketed by this test's own
    // start/end to avoid a flaky exact-timestamp comparison.
    expect(cutoff).toBeGreaterThanOrEqual(before - 45 * 60_000 - 1000);
    expect(cutoff).toBeLessThanOrEqual(after - 45 * 60_000 + 1000);
    expect(update).toEqual({ lock: null, status: 'idle' });
  });

  it('is a safe no-op when nothing is expired', async () => {
    vi.spyOn(Device, 'updateMany').mockResolvedValue({ modifiedCount: 0 } as never);

    await expect(releaseExpiredLocks(45)).resolves.toBe(0);
    // And safe to call again immediately after.
    await expect(releaseExpiredLocks(45)).resolves.toBe(0);
  });
});

describe('getDevicesByUdids', () => {
  it('queries with an $in filter built from the given udids', async () => {
    const find = vi.fn().mockResolvedValue([{ udid: 'd1' }]);
    vi.spyOn(Device, 'find').mockImplementation(find as never);

    await getDevicesByUdids(['d1', 'd2']);

    expect(find).toHaveBeenCalledWith({ udid: { $in: ['d1', 'd2'] } });
  });

  it('short-circuits on an empty list rather than querying with an empty $in', async () => {
    const find = vi.spyOn(Device, 'find');

    expect(await getDevicesByUdids([])).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });
});

describe('resolveDevice', () => {
  it('refuses to guess when a udid is on more than one host', async () => {
    vi.spyOn(Device, 'find').mockResolvedValue([{ machineId: 'host-a' }, { machineId: 'host-b' }] as never);
    await expect(resolveDevice('emulator-5554')).rejects.toBeInstanceOf(AmbiguousDeviceError);
  });

  it('returns the single match when the udid is unique', async () => {
    vi.spyOn(Device, 'find').mockResolvedValue([{ machineId: 'host-a', udid: 'R58' }] as never);
    expect((await resolveDevice('R58'))?.machineId).toBe('host-a');
  });

  it('uses the host when given', async () => {
    const findOne = vi.spyOn(Device, 'findOne').mockResolvedValue({ machineId: 'host-b' } as never);
    await resolveDevice('emulator-5554', 'host-b');
    expect(findOne).toHaveBeenCalledWith({ udid: 'emulator-5554', machineId: 'host-b' });
  });
});

/**
 * Regression (2026-11-22): install/uninstall progress reports matched their
 * target by udid alone, so host B's reports for emulator-5554 landed on host
 * A's target in the same run.
 */
describe('findReportedTarget', () => {
  const targets = [
    { deviceUdid: 'emulator-5554', machineId: 'host-a', status: 'queued' },
    { deviceUdid: 'emulator-5554', machineId: 'host-b', status: 'queued' },
    { deviceUdid: 'R58', machineId: 'host-a', status: 'queued' },
  ];

  it("picks the reporting host's own target", () => {
    expect(findReportedTarget(targets, 'emulator-5554', 'host-b')?.machineId).toBe('host-b');
  });

  it('refuses to guess when an older agent sends no host and the udid is ambiguous', () => {
    expect(() => findReportedTarget(targets, 'emulator-5554')).toThrow(AmbiguousDeviceError);
  });

  it('still accepts an older agent when the udid is unique in the run', () => {
    expect(findReportedTarget(targets, 'R58')?.machineId).toBe('host-a');
  });

  it("does not match another host's target", () => {
    expect(findReportedTarget(targets, 'R58', 'host-b')).toBeUndefined();
  });
});
