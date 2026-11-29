import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose, { Types } from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { ExecutionRun } from '../execution/execution-run.model';
import { InstallRun } from '../device-installs/install-run.model';
import { UninstallRun } from '../device-installs/uninstall-run.model';
import { Build } from '../builds/build.model';
import { getDeviceOverview } from './device-overview.service';

/**
 * Against a real MongoDB (the run-health aggregation). Documents are inserted
 * raw: this is the read side, and only the fields it reads matter.
 */
const uri = testMongoUri('device_overview');
const at = (m: number) => new Date(Date.parse('2026-11-29T10:00:00Z') + m * 60_000);

describe.runIf(Boolean(uri))('device overview (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Promise.all([ExecutionRun.deleteMany({}), InstallRun.deleteMany({}), UninstallRun.deleteMany({}), Build.deleteMany({})]);
  });

  it('lists the last finished runs per device, newest first, capped, and keeps same-udid hosts apart', async () => {
    const run = (machineId: string, status: string, m: number) => ({
      _id: new Types.ObjectId(),
      machineId,
      deviceUdid: 'emulator-5554',
      status,
      createdAt: at(m),
      endedAt: at(m + 1),
    });
    await ExecutionRun.collection.insertMany([
      ...Array.from({ length: 12 }, (_, i) => run('host-a', i % 3 === 0 ? 'failed' : 'passed', i)),
      run('host-a', 'running', 50), // not finished: left out
      run('host-b', 'failed', 5),
    ]);
    const overview = await getDeviceOverview(10);
    const a = overview.find((o) => o.machineId === 'host-a');
    const b = overview.find((o) => o.machineId === 'host-b');
    expect(a?.runHealth).toHaveLength(10);
    expect(a?.runHealth[0].at.toISOString()).toBe(at(12).toISOString()); // run 11 ended at minute 12
    expect(a?.runHealth.map((r) => r.status).slice(0, 3)).toEqual(['passed', 'passed', 'failed']);
    expect(b?.runHealth.map((r) => r.status)).toEqual(['failed']);
  });

  it('shows the newest successful install per app, and drops one a later uninstall removed', async () => {
    const b1 = new Types.ObjectId();
    const b2 = new Types.ObjectId();
    const other = new Types.ObjectId();
    await Build.collection.insertMany([
      { _id: b1, version: '1.0' },
      { _id: b2, version: '1.1' },
      { _id: other, version: '9.0' },
    ]);
    const target = (machineId: string, status: string, m: number, packageName = 'com.app') => ({
      deviceUdid: 'emulator-5554',
      machineId,
      status,
      endedAt: at(m),
      packageName,
    });
    await InstallRun.collection.insertMany([
      { buildId: b1, project: 'app', platform: 'android', createdAt: at(0), targets: [target('host-a', 'done', 1), target('host-b', 'done', 1)] },
      { buildId: b2, project: 'app', platform: 'android', createdAt: at(10), targets: [target('host-a', 'done', 11), target('host-b', 'error', 11)] },
      { buildId: other, project: 'other', platform: 'android', createdAt: at(20), targets: [target('host-a', 'done', 21, 'com.other')] },
    ]);
    // host-a removed com.other after installing it; host-b's removal of com.app was before its install.
    await UninstallRun.collection.insertMany([
      { packageName: 'com.other', targets: [{ deviceUdid: 'emulator-5554', machineId: 'host-a', status: 'done', endedAt: at(30) }] },
      { packageName: 'com.app', targets: [{ deviceUdid: 'emulator-5554', machineId: 'host-b', status: 'done', endedAt: at(0) }] },
    ]);
    const overview = await getDeviceOverview(10);
    const installed = (machineId: string) =>
      overview.find((o) => o.machineId === machineId)?.installed.map((i) => [i.project, i.version]);
    expect(installed('host-a')).toEqual([['app', '1.1']]);
    expect(installed('host-b')).toEqual([['app', '1.0']]); // its 1.1 install failed
  });
});
