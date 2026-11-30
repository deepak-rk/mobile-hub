import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { Host } from './host.model';
import { upsertHeartbeat, VERSION_HISTORY_MAX } from './hosts.service';
import { HeartbeatMinute, getHeartbeatHistory, recordHeartbeatMinute } from './heartbeat-history';

/** Against a real MongoDB (MONGO_TEST_URI); skipped without one. CI runs it. */
const uri = testMongoUri('hosts_heartbeat');

describe.runIf(Boolean(uri))('heartbeat metrics and protocol version (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Promise.all([Host.deleteMany({}), HeartbeatMinute.deleteMany({})]);
  });

  const base = {
    machineId: 'h1',
    hostname: 'h1',
    os: 'linux' as const,
    agentVersion: '1',
    capabilities: { maxDevices: 1, androidSupport: true, iosSupport: false },
  };

  it('stores CPU, memory and the protocol version', async () => {
    await upsertHeartbeat({
      ...base,
      protocolVersion: 1,
      diagnostics: {
        diskFreeBytes: 1,
        diskTotalBytes: 2,
        nodeVersion: 'v22',
        cpuPercent: 37.5,
        cpuCount: 8,
        memTotalBytes: 16e9,
        memFreeBytes: 4e9,
      },
    });
    const host = await Host.findOne({ machineId: 'h1' }).lean();
    expect(host?.protocolVersion).toBe(1);
    expect(host?.diagnostics).toMatchObject({ cpuPercent: 37.5, cpuCount: 8, memTotalBytes: 16e9, memFreeBytes: 4e9 });
  });

  it('stores what an older agent did not send as null, never 0', async () => {
    await upsertHeartbeat({
      ...base,
      protocolVersion: 1,
      diagnostics: { diskFreeBytes: 1, diskTotalBytes: 2, nodeVersion: 'v22', cpuPercent: 10, cpuCount: 2, memTotalBytes: 8, memFreeBytes: 4 },
    });
    await upsertHeartbeat({ ...base, diagnostics: { diskFreeBytes: 1, diskTotalBytes: 2, nodeVersion: 'v18' } });
    const host = await Host.findOne({ machineId: 'h1' }).lean();
    expect(host?.protocolVersion).toBeNull();
    expect(host?.diagnostics).toMatchObject({ cpuPercent: null, cpuCount: null, memTotalBytes: null, memFreeBytes: null });
  });

  it('keeps the reported toolchain, and an agent that omits it leaves the last one in place', async () => {
    const toolchain = {
      adb: '1.0.41',
      emulator: null,
      appium: '2.11.2',
      drivers: [{ name: 'uiautomator2', version: '4.2.9' }],
      xcode: null,
      iosRuntimes: [],
      collectedAt: '2026-11-29T10:00:00.000Z',
    };
    await upsertHeartbeat({ ...base, toolchain });
    await upsertHeartbeat({ ...base });
    const host = await Host.findOne({ machineId: 'h1' }).lean();
    expect(host?.toolchain).toMatchObject({ adb: '1.0.41', appium: '2.11.2', drivers: [{ name: 'uiautomator2', version: '4.2.9' }] });
    expect(host?.toolchain?.collectedAt).toBeInstanceOf(Date);
  });

  it('counts heartbeats per minute and returns the last hour oldest first, empty minutes as 0', async () => {
    await HeartbeatMinute.syncIndexes();
    const now = new Date('2026-11-29T10:30:30Z');
    const minus = (m: number) => new Date(now.getTime() - m * 60_000);
    for (let i = 0; i < 6; i++) await recordHeartbeatMinute('h1', now);
    await recordHeartbeatMinute('h1', minus(1));
    await recordHeartbeatMinute('h1', minus(59));
    await recordHeartbeatMinute('h1', minus(60)); // outside the window
    await Promise.all([recordHeartbeatMinute('h2', now), recordHeartbeatMinute('h2', now)]); // concurrent upserts
    const history = await getHeartbeatHistory(['h1', 'h2', 'h3'], now);
    const h1 = history.get('h1') as number[];
    expect(h1).toHaveLength(60);
    expect(h1[59]).toBe(6);
    expect(h1[58]).toBe(1);
    expect(h1[0]).toBe(1);
    expect(h1.reduce((a, b) => a + b, 0)).toBe(8);
    expect(history.get('h2')?.[59]).toBe(2);
    expect(history.get('h3')?.every((c) => c === 0)).toBe(true);
  });

  it('records a minute for every heartbeat', async () => {
    await upsertHeartbeat({ ...base });
    await upsertHeartbeat({ ...base });
    const rows = await HeartbeatMinute.find({ machineId: 'h1' }).lean();
    expect(rows.reduce((a, r) => a + r.count, 0)).toBe(2);
  });

  it('keeps a deploy record: one entry per agent version change, newest first, capped', async () => {
    await upsertHeartbeat({ ...base, agentVersion: '1' });
    await upsertHeartbeat({ ...base, agentVersion: '1' });
    await upsertHeartbeat({ ...base, agentVersion: '2' });
    await upsertHeartbeat({ ...base, agentVersion: '2' });
    let host = await Host.findOne({ machineId: 'h1' }).lean();
    expect(host?.versionHistory.map((v) => v.version)).toEqual(['2', '1']);
    for (let i = 3; i < VERSION_HISTORY_MAX + 5; i++) await upsertHeartbeat({ ...base, agentVersion: String(i) });
    host = await Host.findOne({ machineId: 'h1' }).lean();
    expect(host?.versionHistory).toHaveLength(VERSION_HISTORY_MAX);
    expect(host?.versionHistory[0].version).toBe(String(VERSION_HISTORY_MAX + 4));
  });
});
