import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose, { Types } from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { InstallRun } from './install-run.model';
import { Build } from '../builds/build.model';
import { getPrestageBuildsForMachine, PRESTAGE_WINDOW_MS } from './install-runs.service';

/** Against a real MongoDB; documents inserted raw (read side only). */
const uri = testMongoUri('prestage');
const NOW = Date.parse('2026-11-29T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 24 * 60 * 60 * 1000);

describe.runIf(Boolean(uri))('builds to pre-stage on a host (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Promise.all([InstallRun.deleteMany({}), Build.deleteMany({})]);
  });

  async function build(project: string, status: string, createdAt: Date, platform = 'android') {
    const _id = new Types.ObjectId();
    await Build.collection.insertOne({ _id, project, platform, status, createdAt, sizeBytes: 100, artifactUrl: `https://builds.example/${project}` });
    return String(_id);
  }
  async function installed(project: string, machineId: string, createdAt: Date, status = 'done') {
    await InstallRun.collection.insertOne({
      buildId: new Types.ObjectId(),
      project,
      platform: 'android',
      createdAt,
      targets: [{ machineId, deviceUdid: 'emulator-5554', status }],
    });
  }

  it('offers the newest ready build of each app installed on this host lately', async () => {
    await installed('app', 'host-a', daysAgo(2));
    await build('app', 'ready', daysAgo(10));
    const newest = await build('app', 'ready', daysAgo(1));
    await build('app', 'downloading', daysAgo(0)); // not ready yet: not offered
    const out = await getPrestageBuildsForMachine('host-a', NOW);
    expect(out).toEqual([{ buildId: newest, sizeBytes: 100, artifactUrl: 'https://builds.example/app' }]);
  });

  it('ignores other hosts, failed installs and installs older than the window', async () => {
    await build('app', 'ready', daysAgo(1));
    await installed('app', 'host-b', daysAgo(1));
    await installed('app', 'host-a', daysAgo(1), 'error');
    await installed('app', 'host-a', new Date(NOW - PRESTAGE_WINDOW_MS - 1000));
    expect(await getPrestageBuildsForMachine('host-a', NOW)).toEqual([]);
  });

  it('offers at most three apps, newest builds first', async () => {
    for (const [i, p] of ['a', 'b', 'c', 'd'].entries()) {
      await installed(p, 'host-a', daysAgo(1));
      await build(p, 'ready', daysAgo(5 - i));
    }
    const out = await getPrestageBuildsForMachine('host-a', NOW);
    expect(out.map((b) => b.artifactUrl)).toEqual(['https://builds.example/d', 'https://builds.example/c', 'https://builds.example/b']);
  });
});
