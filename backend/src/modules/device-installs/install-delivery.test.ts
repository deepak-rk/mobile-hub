import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { InstallRun } from './install-run.model';
import { Build } from '../builds/build.model';
import { DELIVERY_LEASE_MS, getPendingInstallsForMachine } from './install-runs.service';

/** Against a real MongoDB (MONGO_TEST_URI); skipped without one. CI runs it. */
const uri = testMongoUri('install_delivery');

describe.runIf(Boolean(uri))('a queued install is handed out once per lease (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    vi.useRealTimers();
    await InstallRun.deleteMany({});
    await Build.deleteMany({});
  });

  async function queue() {
    const build = await Build.create({ project: 'app', platform: 'android', version: '1', artifactUrl: 'http://x/a.apk', status: 'ready', sizeBytes: 10 });
    return InstallRun.create({
      buildId: build._id,
      project: 'app',
      platform: 'android',
      triggeredBy: 'u1',
      targets: [
        { deviceUdid: 'd1', machineId: 'host-a', status: 'queued' },
        { deviceUdid: 'd2', machineId: 'host-a', status: 'queued' },
      ],
    });
  }

  it('two heartbeats read together get each target exactly once', async () => {
    await queue();
    const [a, b] = await Promise.all([getPendingInstallsForMachine('host-a'), getPendingInstallsForMachine('host-a')]);
    expect([...a, ...b].map((p) => p.deviceUdid).sort()).toEqual(['d1', 'd2']);
    expect(await getPendingInstallsForMachine('host-a')).toEqual([]);
  });

  it('hands a target out again once the lease lapses, unless the agent has started it', async () => {
    const run = await queue();
    expect(await getPendingInstallsForMachine('host-a')).toHaveLength(2);
    expect(await getPendingInstallsForMachine('host-a')).toEqual([]); // within the lease
    await InstallRun.updateOne({ _id: run._id }, { $set: { 'targets.1.status': 'downloading' } });
    const lapsed = new Date(Date.now() - DELIVERY_LEASE_MS - 1000);
    await InstallRun.updateOne({ _id: run._id }, { $set: { 'targets.0.deliveredAt': lapsed, 'targets.1.deliveredAt': lapsed } });
    const again = await getPendingInstallsForMachine('host-a');
    expect(again.map((p) => p.deviceUdid)).toEqual(['d1']);
    expect(again[0].installRunId).toBe(run._id.toString());
  });
});
