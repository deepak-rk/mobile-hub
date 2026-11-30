import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { testMongoUri } from '../../common/test-mongo';
import mongoose from 'mongoose';
import { Device } from '../devices/device.model';
import { Host } from '../hosts/host.model';
import { DeviceJob } from './device-job.model';
import {
  CLAIM_TIMEOUT_MS,
  RUN_TIMEOUT_MS,
  claimNextJob,
  createDeviceJob,
  expireDeviceJobs,
  reportDeviceJob,
  waitForJob,
  storeJobArtifact,
  readJobArtifact,
  queueRunFrame,
  listRunFrames,
} from './device-jobs.service';
import { ExecutionRun } from '../execution/execution-run.model';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { env } from '../../config/env';

/**
 * Against a real MongoDB (MONGO_TEST_URI, a throwaway database dropped
 * afterwards): the claim, the timeouts and late results depend on real
 * update semantics. CI runs these in its MongoDB job.
 */
const uri = testMongoUri('device_jobs');

describe.runIf(Boolean(uri))('device jobs (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
    await DeviceJob.syncIndexes();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Promise.all([DeviceJob.deleteMany({}), Device.deleteMany({}), Host.deleteMany({})]);
  });

  async function phone(over: Record<string, unknown> = {}) {
    return Device.create({
      udid: 'emulator-5554',
      machineId: 'host-a',
      platform: 'android',
      name: 'Pixel',
      osVersion: '14',
      model: 'sdk',
      connectionType: 'emulator',
      status: 'in-use',
      lock: { heldBy: 'u1', sessionId: 's', acquiredAt: new Date() },
      ...over,
    });
  }
  const home = { kind: 'key', key: 'home' } as const;
  // Past the claim timeout. Through the raw driver: Mongoose silently drops
  // a write to the immutable `createdAt`.
  const backdate = (id: unknown) =>
    DeviceJob.collection.updateOne({ _id: id as mongoose.Types.ObjectId }, { $set: { createdAt: new Date(Date.now() - CLAIM_TIMEOUT_MS - 1000) } });
  const create = (over: Record<string, unknown> = {}) =>
    createDeviceJob({ deviceUdid: 'emulator-5554', machineId: 'host-a', action: home, userId: 'u1', ...over });

  it('refuses unless the requester holds the phone and nothing else is using it', async () => {
    await phone({ lock: null, status: 'idle' });
    await expect(create()).rejects.toMatchObject({ code: 'DEVICE_NOT_HELD' });
    await Device.updateOne({}, { lock: { heldBy: 'u2', sessionId: 's', acquiredAt: new Date() } });
    await expect(create()).rejects.toMatchObject({ code: 'DEVICE_NOT_HELD' });
    await Device.updateOne({}, { lock: { heldBy: 'u1', sessionId: 'r', acquiredAt: new Date(), reason: 'execution:r' } });
    await expect(create()).rejects.toMatchObject({ code: 'DEVICE_BUSY' });
    await Device.updateOne({}, { platform: 'ios', lock: { heldBy: 'u1', sessionId: 's', acquiredAt: new Date() } });
    await expect(create()).rejects.toMatchObject({ code: 'UNSUPPORTED_PLATFORM' });
    await Device.updateOne({}, { platform: 'android', status: 'offline' });
    await expect(create()).rejects.toMatchObject({ code: 'DEVICE_OFFLINE' });
    expect(await DeviceJob.countDocuments()).toBe(0);
  });

  it('a dry run checks everything and queues nothing', async () => {
    await phone();
    await expect(create({ dryRun: true })).resolves.toMatchObject({ dryRun: true, wouldRun: 'press home' });
    expect(await DeviceJob.countDocuments()).toBe(0);
  });

  it('the same Idempotency-Key gets the same job', async () => {
    await phone();
    const a = await create({ idempotencyKey: 'k1' });
    const b = await create({ idempotencyKey: 'k1' });
    expect(a).toMatchObject({ reused: false });
    expect(b).toMatchObject({ reused: true });
    expect(String((b as { job: { _id: unknown } }).job._id)).toBe(String((a as { job: { _id: unknown } }).job._id));
    expect(await DeviceJob.countDocuments()).toBe(1);
  });

  it('claims oldest first, once, and never a job past its claim timeout', async () => {
    await phone();
    const stale = await DeviceJob.create({ machineId: 'host-a', deviceUdid: 'emulator-5554', action: home, requestedBy: 'u1' });
    await backdate(stale._id);
    await create();
    await create();
    const first = await claimNextJob('host-a');
    const second = await claimNextJob('host-a');
    expect(first?.status).toBe('running');
    expect(String(first?._id)).not.toBe(String(stale._id));
    expect(String(second?._id)).not.toBe(String(first?._id));
    expect(await claimNextJob('host-a')).toBeNull();
    expect(await claimNextJob('host-b')).toBeNull();
  });

  it('a waiting agent is woken by a new job instead of waiting out the poll', async () => {
    await phone();
    const started = Date.now();
    const waiting = waitForJob('host-a', 10_000);
    await new Promise((r) => setTimeout(r, 100));
    await create();
    const job = await waiting;
    expect(job?.status).toBe('running');
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('accepts a late result, repeats are no-ops, a contradicting one is refused; typed text is wiped', async () => {
    await phone();
    await create({ action: { kind: 'text', text: 'hunter2' } });
    const job = await claimNextJob('host-a');
    await DeviceJob.updateOne({ _id: job?._id }, { startedAt: new Date(Date.now() - RUN_TIMEOUT_MS - 1000) });
    await expireDeviceJobs();
    expect((await DeviceJob.findById(job?._id))?.status).toBe('timed_out');

    const done = await reportDeviceJob(String(job?._id), 'host-a', { status: 'succeeded' });
    expect(done).toMatchObject({ status: 'succeeded', late: true });
    expect((done.action as { text: string }).text).toBe('');
    await expect(reportDeviceJob(String(job?._id), 'host-a', { status: 'succeeded' })).resolves.toMatchObject({ status: 'succeeded' });
    await expect(reportDeviceJob(String(job?._id), 'host-a', { status: 'failed' })).rejects.toMatchObject({ code: 'ALREADY_REPORTED' });
    await expect(reportDeviceJob(String(job?._id), 'host-b', { status: 'succeeded' })).rejects.toMatchObject({ code: 'AGENT_MACHINE_MISMATCH' });
  });

  it('times out an unclaimed job and interrupts the jobs of a host that went offline', async () => {
    await phone();
    await create();
    await backdate((await DeviceJob.findOne({}))?._id);
    await DeviceJob.create({ machineId: 'host-b', deviceUdid: 'x', action: home, requestedBy: 'u1', status: 'running', startedAt: new Date() });
    await Host.create({ machineId: 'host-b', hostname: 'b', os: 'linux', agentVersion: '1', status: 'offline' });
    expect(await expireDeviceJobs()).toEqual({ timedOut: 1, interrupted: 1 });
    expect((await DeviceJob.find({}).sort({ machineId: 1 })).map((j) => j.status)).toEqual(['timed_out', 'interrupted']);
  });

  it('stores one screenshot for a claimed screenshot job, as a PNG only, and serves it back', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-artifacts-'));
    const before = env.EXECUTION_ARTIFACTS_DIR;
    env.EXECUTION_ARTIFACTS_DIR = dir;
    try {
      await phone();
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);
      const shot = await create({ action: { kind: 'screenshot' } });
      if ('dryRun' in shot) throw new Error('unexpected dry run');
      await expect(storeJobArtifact(String(shot.job._id), 'host-a', png)).rejects.toMatchObject({ code: 'NOT_CLAIMED' });
      await claimNextJob('host-a');
      await expect(storeJobArtifact(String(shot.job._id), 'host-b', png)).rejects.toMatchObject({ code: 'AGENT_MACHINE_MISMATCH' });
      await expect(storeJobArtifact(String(shot.job._id), 'host-a', Buffer.from('not a png'))).rejects.toMatchObject({ code: 'BAD_ARTIFACT' });
      await storeJobArtifact(String(shot.job._id), 'host-a', png);
      // A second upload is refused before it can touch the stored file.
      const other = Buffer.concat([png.subarray(0, 8), Buffer.alloc(50, 2)]);
      await expect(storeJobArtifact(String(shot.job._id), 'host-a', other)).rejects.toMatchObject({ code: 'ALREADY_REPORTED' });
      const file = await readJobArtifact(String(shot.job._id));
      expect(file && fs.readFileSync(file.path).equals(png)).toBe(true);

      await DeviceJob.deleteMany({});
      const key = await create({ action: home });
      if ('dryRun' in key) throw new Error('unexpected dry run');
      await claimNextJob('host-a');
      await expect(storeJobArtifact(String(key.job._id), 'host-a', png)).rejects.toMatchObject({ code: 'NO_ARTIFACT_EXPECTED' });
    } finally {
      env.EXECUTION_ARTIFACTS_DIR = before;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('lets anyone with the role list installed apps without holding the phone, even during a run, and keeps a long list whole', async () => {
    await phone({ lock: { heldBy: 'someone-else', sessionId: 'r', acquiredAt: new Date(), reason: 'execution:r' }, status: 'in-use' });
    const listed = await create({ action: { kind: 'list_packages' } });
    if ('dryRun' in listed) throw new Error('unexpected dry run');
    // A control action on the same phone is still refused.
    await expect(create()).rejects.toMatchObject({ code: 'DEVICE_BUSY' });

    await claimNextJob('host-a');
    const many = JSON.stringify(Array.from({ length: 300 }, (_, i) => ({ packageName: `com.example.app${i}`, versionCode: String(i) })));
    const done = await reportDeviceJob(String(listed.job._id), 'host-a', { status: 'succeeded', output: many });
    expect(done.output).toBe(many);
    expect(JSON.parse(done.output ?? '[]')).toHaveLength(300);
  });

  it('stores a run frame with that run, named by time, and lists the frames in order', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-frames-'));
    await phone({ lock: { heldBy: 'runner', sessionId: 'r', acquiredAt: new Date(), reason: 'execution:r' }, status: 'in-use' });
    const runId = new mongoose.Types.ObjectId();
    await ExecutionRun.collection.insertOne({ _id: runId, artifactsPath: dir });
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20, 1)]);
    try {
      await queueRunFrame('host-a', 'emulator-5554', String(runId));
      await queueRunFrame('host-a', 'emulator-5554', String(runId));
      for (let i = 0; i < 2; i++) {
        const job = await claimNextJob('host-a');
        expect(job?.runId).toBe(String(runId));
        await storeJobArtifact(String(job!._id), 'host-a', png);
      }
      const frames = await listRunFrames(String(runId));
      expect(frames).toHaveLength(2);
      expect(frames[0].at).toBeLessThanOrEqual(frames[1].at);
      expect(fs.existsSync(path.join(dir, 'frames', frames[0].name))).toBe(true);
      expect(await listRunFrames(new mongoose.Types.ObjectId().toString())).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      await ExecutionRun.deleteMany({});
    }
  });
});

