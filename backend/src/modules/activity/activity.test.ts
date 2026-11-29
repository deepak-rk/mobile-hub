import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { Device } from '../devices/device.model';
import { Host } from '../hosts/host.model';
import { acquireLock, releaseLock, syncDevices } from '../devices/devices.service';
import { markStaleHostsOffline } from '../hosts/hosts.service';
import { Activity, ActivitySeen } from './activity.model';
import { listActivity, markSeen, recordActivity, unreadFor } from './activity.service';

/** Against a real MongoDB: dedupe relies on the unique partial index, unread on real counts. */
const uri = testMongoUri('activity');

describe.runIf(Boolean(uri))('activity log (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
    await Activity.syncIndexes();
    await ActivitySeen.syncIndexes();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Promise.all([Activity.deleteMany({}), ActivitySeen.deleteMany({}), Device.deleteMany({}), Host.deleteMany({})]);
  });

  const phone = { platform: 'android' as const, name: 'Pixel', osVersion: '14', model: 'sdk', connectionType: 'emulator' as const };

  it('records an event once per dedupe key, however often it is written', async () => {
    const e = { kind: 'run_failed' as const, title: 'Run failed', dedupeKey: 'run:1:final' };
    await Promise.all([recordActivity(e), recordActivity(e), recordActivity(e)]);
    await recordActivity({ kind: 'device_locked', title: 'no key' });
    await recordActivity({ kind: 'device_locked', title: 'no key' });
    expect(await Activity.countDocuments({ dedupeKey: 'run:1:final' })).toBe(1);
    expect(await Activity.countDocuments({ kind: 'device_locked' })).toBe(2);
  });

  it('logs a device going offline and coming back, naming it', async () => {
    await Device.create({ ...phone, udid: 'emulator-5554', machineId: 'host-a', status: 'idle' });
    await syncDevices('host-a', []);
    await syncDevices('host-a', [{ ...phone, udid: 'emulator-5554' }]);
    const kinds = (await listActivity({})).map((a) => [a.kind, a.title, a.notify]);
    expect(kinds).toEqual([
      ['device_online', 'Pixel is back online', false],
      ['device_offline', 'Pixel went offline', true],
    ]);
  });

  it('logs a lock and its release, and a release of an unlocked device is not an event', async () => {
    await Device.create({ ...phone, udid: 'emulator-5554', machineId: 'host-a', status: 'idle' });
    await releaseLock('emulator-5554', 'u1', true, 'host-a');
    expect(await Activity.countDocuments({})).toBe(0);
    await acquireLock('emulator-5554', 'u1', 'sess-1', 'manual testing', 'host-a');
    const released = await releaseLock('emulator-5554', 'u1', false, 'host-a');
    expect(released?.lock).toBeNull();
    expect(released?.status).toBe('idle');
    const rows = await listActivity({});
    expect(rows.map((r) => r.kind)).toEqual(['device_released', 'device_locked']);
    expect(rows[0]).toMatchObject({ actor: 'u1', detail: 'manual testing', deviceUdid: 'emulator-5554' });
  });

  it('logs a host that stopped heartbeating', async () => {
    await Host.create({
      machineId: 'host-a',
      hostname: 'lab-1',
      os: 'linux',
      agentVersion: '0.1.0',
      capabilities: { maxDevices: 4, androidSupport: true, iosSupport: false },
      status: 'online',
      lastHeartbeatAt: new Date(Date.now() - 10 * 60_000),
    });
    await markStaleHostsOffline();
    const [row] = await listActivity({ notifyOnly: true });
    expect(row).toMatchObject({ kind: 'host_offline', machineId: 'host-a', severity: 'warning' });
    expect(row.title).toContain('lab-1');
  });

  it('counts unread notifications since the user last looked, and the mark never moves back', async () => {
    const t = Date.now();
    await recordActivity({ kind: 'run_failed', title: 'a', at: new Date(t - 3000) });
    await recordActivity({ kind: 'device_locked', title: 'routine, not counted', at: new Date(t - 2000) });
    await recordActivity({ kind: 'run_passed', title: 'b', at: new Date(t - 1000) });
    expect((await unreadFor('u1', t)).count).toBe(2);

    await markSeen('u1', new Date(t - 2000));
    expect((await unreadFor('u1', t)).count).toBe(1);
    // A second tab with an older mark cannot un-read anything.
    await markSeen('u1', new Date(t - 5000));
    expect((await unreadFor('u1', t)).count).toBe(1);
    await markSeen('u1', new Date(t));
    expect((await unreadFor('u1', t)).count).toBe(0);
    // Per user.
    expect((await unreadFor('u2', t)).count).toBe(2);
  });

  it('pages backwards with `before` and filters to notifications', async () => {
    const t = Date.now();
    for (let i = 0; i < 5; i++) await recordActivity({ kind: i % 2 ? 'run_failed' : 'device_locked', title: `e${i}`, at: new Date(t - i * 1000) });
    const page1 = await listActivity({ limit: 2 });
    expect(page1.map((a) => a.title)).toEqual(['e0', 'e1']);
    const page2 = await listActivity({ limit: 2, before: page1[1].at });
    expect(page2.map((a) => a.title)).toEqual(['e2', 'e3']);
    expect((await listActivity({ notifyOnly: true })).map((a) => a.title)).toEqual(['e1', 'e3']);
  });
});
