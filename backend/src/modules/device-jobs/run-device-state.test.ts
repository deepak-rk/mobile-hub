import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { DeviceJob } from './device-job.model';
import { applyRunDeviceState, deviceStateActions, type ApplyStateDeps } from './device-jobs.service';

describe('deviceStateActions', () => {
  it('turns a declared device state into device actions, in a fixed order', () => {
    expect(deviceStateActions({ location: { latitude: 1, longitude: 2 }, appearance: 'dark', fontScale: 1.3, settleSeconds: 5 })).toEqual([
      { kind: 'appearance', mode: 'dark' },
      { kind: 'font_scale', scale: 1.3 },
      { kind: 'location', latitude: 1, longitude: 2 },
    ]);
    expect(deviceStateActions({})).toEqual([]);
  });
});

/** Against a real MongoDB (MONGO_TEST_URI); skipped without one. CI runs it. */
const uri = testMongoUri('run_device_state');

describe.runIf(Boolean(uri))('applying a run’s device state (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await DeviceJob.deleteMany({});
  });

  const run = { machineId: 'host-a', deviceUdid: 'emulator-5554', runId: 'r1' };

  /** Plays the agent: on each wait, answers the oldest queued job with `answer(kind)`. */
  function agent(answer: (kind: string) => { status: string; output?: string; error?: string } | null) {
    const clock = { t: 0 };
    const slept: number[] = [];
    const deps: ApplyStateDeps = {
      now: () => clock.t,
      sleep: async (ms) => {
        clock.t += ms;
        slept.push(ms);
        const job = await DeviceJob.findOne({ status: 'queued' }).sort({ createdAt: 1 });
        if (!job) return;
        const a = answer((job.action as { kind: string }).kind);
        if (a) await DeviceJob.updateOne({ _id: job._id }, { $set: a });
      },
    };
    return { deps, slept };
  }

  it('applies each setting in turn, waits for each answer, then lets the screen settle', async () => {
    const lines: string[] = [];
    const { deps, slept } = agent((kind) => ({ status: 'succeeded', output: `${kind} ok` }));
    const failure = await applyRunDeviceState(run, { appearance: 'dark', fontScale: 1.3, settleSeconds: 3 }, (l) => lines.push(l), () => false, deps);
    expect(failure).toBeNull();
    const jobs = await DeviceJob.find({}).sort({ createdAt: 1 }).lean();
    expect(jobs.map((j) => (j.action as { kind: string }).kind)).toEqual(['appearance', 'font_scale']);
    expect(jobs.every((j) => j.runId === 'r1' && j.requestedBy === 'run:r1')).toBe(true);
    expect(lines.join('')).toMatch(/switch to dark mode \(appearance ok\)[\s\S]*waiting 3 s/);
    expect(slept.at(-1)).toBe(3000);
  });

  it('stops at the first setting the phone refuses, naming it', async () => {
    const { deps } = agent((kind) => (kind === 'font_scale' ? { status: 'failed', error: 'The phone reports text size 1x.' } : { status: 'succeeded' }));
    const failure = await applyRunDeviceState(run, { appearance: 'dark', fontScale: 1.3, location: { latitude: 1, longitude: 2 } }, () => undefined, () => false, deps);
    expect(failure).toBe('set text size to 1.3x: The phone reports text size 1x.');
    expect(await DeviceJob.countDocuments({ 'action.kind': 'location' })).toBe(0);
  });

  it('gives up on an agent that never answers, and stops on cancel', async () => {
    const { deps } = agent(() => null);
    expect(await applyRunDeviceState(run, { appearance: 'light' }, () => undefined, () => false, deps)).toMatch(/did not answer within 90 s/);
    expect(await applyRunDeviceState(run, { appearance: 'light' }, () => undefined, () => true, deps)).toBe('cancelled');
  });
});
