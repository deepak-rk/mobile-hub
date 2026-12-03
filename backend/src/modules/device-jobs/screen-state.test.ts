import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { parseScreenState } from '../../common/device-actions';
import { DeviceJob } from './device-job.model';
import { Host } from '../hosts/host.model';
import { systemDialogOnScreen, type ApplyStateDeps } from './device-jobs.service';

describe('parseScreenState', () => {
  it('names the Android system dialog covering the screen (as seen live on 2026-12-02)', () => {
    const out = '  mCurrentFocus=Window{70e210 u0 Application Not Responding: system}\n  mFocusedApp=ActivityRecord{58402be u0 com.wdiodemoapp/.MainActivity t62}';
    expect(parseScreenState(out)).toEqual({ focus: 'Application Not Responding: system', systemDialog: "system isn't responding" });
    expect(parseScreenState('mCurrentFocus=Window{1a u0 Application Error: com.example.app}').systemDialog).toBe('com.example.app has stopped');
  });

  it('reports no dialog for an app in front, or when nothing is focused', () => {
    expect(parseScreenState('mCurrentFocus=Window{308c8f7 u0 com.wdiodemoapp/com.wdiodemoapp.MainActivity}')).toEqual({
      focus: 'com.wdiodemoapp/com.wdiodemoapp.MainActivity',
      systemDialog: null,
    });
    expect(parseScreenState('mCurrentFocus=null')).toEqual({ focus: null, systemDialog: null });
  });
});

/** Against a real MongoDB (MONGO_TEST_URI); skipped without one. CI runs it. */
const uri = testMongoUri('screen_state');

describe.runIf(Boolean(uri))('asking the agent what is on screen (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await DeviceJob.deleteMany({});
    await Host.deleteMany({});
  });

  const run = { machineId: 'host-a', deviceUdid: 'emulator-5554', runId: 'r1' };

  function agent(answer: { status: string; output?: string } | null): ApplyStateDeps {
    const clock = { t: 0 };
    return {
      now: () => clock.t,
      sleep: async (ms) => {
        clock.t += ms;
        if (answer) await DeviceJob.updateMany({ status: 'queued' }, { $set: answer });
      },
    };
  }

  const online = () => Host.collection.insertOne({ machineId: 'host-a', status: 'online' });

  it('does not ask an offline agent, and never waits for one', async () => {
    await Host.collection.insertOne({ machineId: 'host-a', status: 'offline' });
    expect(await systemDialogOnScreen(run, agent(null))).toBeNull();
    expect(await DeviceJob.countDocuments({})).toBe(0);
  });

  it('returns the dialog the agent saw', async () => {
    await online();
    const output = JSON.stringify({ focus: 'Application Not Responding: system', systemDialog: "system isn't responding" });
    expect(await systemDialogOnScreen(run, agent({ status: 'succeeded', output }))).toBe("system isn't responding");
    const [job] = await DeviceJob.find({}).lean();
    expect(job).toMatchObject({ action: { kind: 'screen_state' }, runId: 'r1' });
  });

  it('reads anything but a clear answer as not known', async () => {
    await online();
    expect(await systemDialogOnScreen(run, agent({ status: 'succeeded', output: '{"focus":"app","systemDialog":null}' }))).toBeNull();
    expect(await systemDialogOnScreen(run, agent({ status: 'failed' }))).toBeNull();
    expect(await systemDialogOnScreen(run, agent({ status: 'succeeded', output: 'not json' }))).toBeNull();
    expect(await systemDialogOnScreen(run, agent(null))).toBeNull(); // no answer in 15 s
  });
});
