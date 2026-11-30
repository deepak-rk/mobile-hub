import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { Device } from '../devices/device.model';
import { UninstallRun } from './uninstall-run.model';
import { releaseFinishedUninstallLocks, reportUninstallTargetProgress, triggerUninstallRun } from './uninstall-runs.service';

/** Against a real MongoDB: the lock is taken all or nothing with conditional writes. */
const uri = testMongoUri('uninstall_lock');
const phone = (udid: string) => ({ udid, machineId: 'host-a', platform: 'android', name: udid, osVersion: '14', model: 'm', connectionType: 'emulator', status: 'idle' });
const trigger = (udids: string[], by = 'u1') =>
  triggerUninstallRun({ packageName: 'com.example.app', project: 'demo', devices: udids.map((udid) => ({ udid, machineId: 'host-a' })), triggeredBy: by });

describe.runIf(Boolean(uri))('uninstalls take the device lock (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Promise.all([Device.deleteMany({}), UninstallRun.deleteMany({})]);
    await Device.create([phone('a'), phone('b')]);
  });

  it('locks each target while it uninstalls, and releases on done or error', async () => {
    const run = await trigger(['a', 'b']);
    const held = await Device.find({ 'lock.sessionId': `uninstall:${String(run._id)}` });
    expect(held).toHaveLength(2);
    await reportUninstallTargetProgress(String(run._id), 'a', { status: 'done' }, 'host-a');
    await reportUninstallTargetProgress(String(run._id), 'b', { status: 'error', error: 'x' }, 'host-a');
    expect(await Device.countDocuments({ lock: { $ne: null } })).toBe(0);
  });

  it('refuses a device a run holds, takes nothing when one target is refused, and keeps the requester own lock', async () => {
    await Device.updateOne({ udid: 'b' }, { lock: { heldBy: 'x', sessionId: 'r', acquiredAt: new Date(), reason: 'execution:r' } });
    await expect(trigger(['a', 'b'])).rejects.toMatchObject({ code: 'DEVICE_BUSY' });
    expect((await Device.findOne({ udid: 'a' }))?.lock).toBeNull(); // all or nothing
    expect(await UninstallRun.countDocuments()).toBe(0);

    await Device.updateOne({ udid: 'b' }, { lock: { heldBy: 'u1', sessionId: 'manual', acquiredAt: new Date(), reason: 'testing' } });
    const run = await trigger(['b']);
    expect((await Device.findOne({ udid: 'b' }))?.lock?.sessionId).toBe('manual');
    await reportUninstallTargetProgress(String(run._id), 'b', { status: 'done' }, 'host-a');
    expect((await Device.findOne({ udid: 'b' }))?.lock?.sessionId).toBe('manual'); // not ours to release
  });

  it('refuses a second uninstall on a device mid-uninstall, and the sweep frees a lock whose target ended otherwise', async () => {
    const run = await trigger(['a']);
    await expect(trigger(['a'], 'u2')).rejects.toMatchObject({ code: 'DEVICE_BUSY' });
    await UninstallRun.updateOne({ _id: run._id }, { $set: { 'targets.0.status': 'error' } });
    expect(await releaseFinishedUninstallLocks()).toBe(1);
    expect((await Device.findOne({ udid: 'a' }))?.lock).toBeNull();
  });
});
