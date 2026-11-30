import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose, { Types } from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { Device } from '../devices/device.model';
import { ExecutionRun } from './execution-run.model';
import { releaseLocksOfEndedRuns } from './execution.service';

/** Against a real MongoDB (MONGO_TEST_URI); skipped without one. CI runs it. */
const uri = testMongoUri('release_ended_locks');

describe.runIf(Boolean(uri))('locks held for runs that already ended (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('releases a lock whose run ended or vanished, and leaves a live run and a manual lock alone', async () => {
    const ended = new Types.ObjectId();
    const live = new Types.ObjectId();
    await ExecutionRun.collection.insertMany([
      { _id: ended, status: 'passed' },
      { _id: live, status: 'running' },
    ]);
    const lock = (reason: string) => ({ heldBy: 'u', sessionId: 's', acquiredAt: new Date(), reason });
    await Device.collection.insertMany([
      { udid: 'ended', machineId: 'h', status: 'in-use', lock: lock(`execution:${ended.toString()}`) },
      { udid: 'gone', machineId: 'h', status: 'in-use', lock: lock(`execution:${new Types.ObjectId().toString()}`) },
      { udid: 'live', machineId: 'h', status: 'in-use', lock: lock(`execution:${live.toString()}`) },
      { udid: 'manual', machineId: 'h', status: 'in-use', lock: lock('manual: debugging') },
    ]);

    expect(await releaseLocksOfEndedRuns()).toBe(2);
    const state = Object.fromEntries(
      (await Device.find({}, { udid: 1, status: 1, lock: 1 }).lean()).map((d) => [d.udid, d.lock ? 'locked' : d.status]),
    );
    expect(state).toEqual({ ended: 'idle', gone: 'idle', live: 'locked', manual: 'locked' });
    expect(await releaseLocksOfEndedRuns()).toBe(0);
  });
});
