import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import { PLATFORM_DEFAULTS, type EffectiveConfig } from '../../config/org-config.schema';
import { Device } from '../devices/device.model';
import { Schedule } from './schedule.model';
import { createSchedule, tickSchedules, updateSchedule, type TickDeps } from './schedules.service';

/**
 * Against a real MongoDB: the fire claim and the conflict guard depend on
 * real conditional-update semantics. CI runs these in its MongoDB job.
 */
const uri = testMongoUri('schedules');
const config = { ...PLATFORM_DEFAULTS, projects: {} } as unknown as EffectiveConfig;
const MIN = 60_000;
const T0 = Date.parse('2026-11-30T08:00:00Z'); // a Monday

const target = {
  machineId: 'host-a',
  deviceUdid: 'emulator-5554',
  project: 'demo',
  branch: 'main',
  variant: null,
  suite: 'smoke',
  buildId: null,
};
const hourly = { kind: 'interval' as const, everyMinutes: 60 };

function deps(now: number, over: Partial<TickDeps> = {}): TickDeps & { fire: ReturnType<typeof vi.fn>; prewarm: ReturnType<typeof vi.fn> } {
  return {
    now: () => now,
    fire: vi.fn().mockResolvedValue({ result: 'started', runId: 'run-1', message: null }),
    prewarm: vi.fn().mockResolvedValue({ result: 'started', message: null }),
    ...over,
  } as never;
}

describe.runIf(Boolean(uri))('schedules (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
    await Schedule.syncIndexes();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await Promise.all([Schedule.deleteMany({}), Device.deleteMany({})]);
    await Device.create({
      udid: 'emulator-5554',
      machineId: 'host-a',
      platform: 'android',
      name: 'Pixel',
      osVersion: '14',
      model: 'sdk',
      connectionType: 'emulator',
      status: 'idle',
    });
  });

  it('fires a due schedule exactly once when two ticks race for it', async () => {
    const s = await createSchedule(config, { name: 'hourly', target, cadence: hourly }, 'u1', T0);
    const at = s.nextRunAt.getTime() + 1000;
    const a = deps(at);
    const b = deps(at);
    const [ra, rb] = await Promise.all([tickSchedules(a), tickSchedules(b)]);

    expect(ra.fired + rb.fired).toBe(1);
    expect(a.fire.mock.calls.length + b.fire.mock.calls.length).toBe(1);
    const after = await Schedule.findById(s._id).lean();
    expect(after?.nextRunAt.getTime()).toBe(s.nextRunAt.getTime() + 60 * MIN);
    expect(after?.lastRunId).toBe('run-1');
    expect(after?.lastOutcome?.result).toBe('started');
  });

  it('fires once after downtime and moves to the next slot, without replaying missed fires', async () => {
    const s = await createSchedule(config, { name: 'hourly', target, cadence: hourly }, 'u1', T0);
    const late = s.nextRunAt.getTime() + 5 * 60 * MIN + 10 * MIN; // 5 h 10 min late
    const d = deps(late);
    expect((await tickSchedules(d)).fired).toBe(1);
    expect((await tickSchedules(d)).fired).toBe(0);
    const after = await Schedule.findById(s._id).lean();
    expect(after?.nextRunAt.getTime()).toBe(s.nextRunAt.getTime() + 6 * 60 * MIN);
  });

  it('records a failed fire and still moves on', async () => {
    const s = await createSchedule(config, { name: 'hourly', target, cadence: hourly }, 'u1', T0);
    const d = deps(s.nextRunAt.getTime(), { fire: vi.fn().mockResolvedValue({ result: 'failed', runId: null, message: 'boom' }) });
    await tickSchedules(d);
    const after = await Schedule.findById(s._id).lean();
    expect(after?.lastOutcome).toMatchObject({ result: 'failed', message: 'boom' });
    expect(after?.nextRunAt.getTime()).toBeGreaterThan(s.nextRunAt.getTime());
  });

  it('never fires a disabled schedule', async () => {
    const s = await createSchedule(config, { name: 'off', enabled: false, target, cadence: hourly }, 'u1', T0);
    const d = deps(s.nextRunAt.getTime() + MIN);
    expect((await tickSchedules(d)).fired).toBe(0);
  });

  it('refuses a second schedule on the same device firing within 30 minutes (409 SCHEDULE_CONFLICT)', async () => {
    const daily9 = { kind: 'weekly' as const, days: [1, 2, 3, 4, 5], at: '09:00', timeZone: 'UTC' };
    await createSchedule(config, { name: 'morning', target, cadence: daily9 }, 'u1', T0);
    await expect(
      createSchedule(config, { name: 'clash', target, cadence: { ...daily9, at: '09:20' } }, 'u1', T0),
    ).rejects.toMatchObject({ statusCode: 409, code: 'SCHEDULE_CONFLICT' });
    // 45 minutes apart is fine, and so is the same time on another device.
    await expect(createSchedule(config, { name: 'later', target, cadence: { ...daily9, at: '09:45' } }, 'u1', T0)).resolves.toBeTruthy();
    await Device.create({
      udid: 'emulator-5556', machineId: 'host-a', platform: 'android', name: 'P2', osVersion: '14', model: 'sdk', connectionType: 'emulator', status: 'idle',
    });
    await expect(
      createSchedule(config, { name: 'other phone', target: { ...target, deviceUdid: 'emulator-5556' }, cadence: daily9 }, 'u1', T0),
    ).resolves.toBeTruthy();
  });

  it('checks the conflict on edit too, and a disabled schedule never conflicts', async () => {
    const daily9 = { kind: 'weekly' as const, days: [1], at: '09:00', timeZone: 'UTC' };
    await createSchedule(config, { name: 'a', target, cadence: daily9 }, 'u1', T0);
    const b = await createSchedule(config, { name: 'b', enabled: false, target, cadence: { ...daily9, at: '09:10' } }, 'u1', T0);
    await expect(updateSchedule(config, String(b._id), { enabled: true }, T0)).rejects.toMatchObject({ code: 'SCHEDULE_CONFLICT' });
    const moved = await updateSchedule(config, String(b._id), { enabled: true, cadence: { ...daily9, at: '11:00' } }, T0);
    expect(moved.enabled).toBe(true);
    expect(moved.nextRunAt.toISOString()).toBe('2026-11-30T11:00:00.000Z');
  });

  it('re-validates the target on edit: a device that does not exist is refused', async () => {
    const s = await createSchedule(config, { name: 'a', target, cadence: hourly }, 'u1', T0);
    await expect(
      updateSchedule(config, String(s._id), { target: { ...target, deviceUdid: 'gone' } }, T0),
    ).rejects.toMatchObject({ code: 'DEVICE_NOT_FOUND' });
    await expect(createSchedule(config, { name: 'x', target: { ...target, machineId: 'nowhere' }, cadence: hourly }, 'u1', T0)).rejects.toMatchObject({
      code: 'DEVICE_NOT_FOUND',
    });
  });

  it('pre-warms once when two ticks race for the same upcoming fire', async () => {
    const s = await createSchedule(config, { name: 'b', target: { ...target, buildId: 'build-1' }, cadence: hourly }, 'u1', T0);
    const a = deps(s.nextRunAt.getTime() - 10 * MIN);
    const b = deps(s.nextRunAt.getTime() - 10 * MIN);
    await Promise.all([tickSchedules(a), tickSchedules(b)]);
    expect(a.prewarm.mock.calls.length + b.prewarm.mock.calls.length).toBe(1);
  });

  it('pre-warms the app once per fire, 30 minutes ahead, and only for schedules with a build', async () => {
    const withBuild = await createSchedule(config, { name: 'b', target: { ...target, buildId: 'build-1' }, cadence: hourly }, 'u1', T0);
    await Device.create({
      udid: 'emulator-5556', machineId: 'host-a', platform: 'android', name: 'P2', osVersion: '14', model: 'sdk', connectionType: 'emulator', status: 'idle',
    });
    await createSchedule(config, { name: 'nb', target: { ...target, deviceUdid: 'emulator-5556' }, cadence: hourly }, 'u1', T0);
    const fireAt = withBuild.nextRunAt.getTime();

    const early = deps(fireAt - 45 * MIN);
    expect((await tickSchedules(early)).prewarmed).toBe(0);

    const d = deps(fireAt - 20 * MIN);
    expect((await tickSchedules(d)).prewarmed).toBe(1);
    expect((await tickSchedules(d)).prewarmed).toBe(0); // once per fire
    expect(d.prewarm).toHaveBeenCalledTimes(1);
    const after = await Schedule.findById(withBuild._id).lean();
    expect(after?.prewarm).toMatchObject({ result: 'started' });
    expect(after?.prewarm?.forFireAt.getTime()).toBe(fireAt);

    // After it fires, the next slot gets its own pre-warm.
    await tickSchedules(deps(fireAt));
    const next = deps(fireAt + 60 * MIN - 10 * MIN);
    expect((await tickSchedules(next)).prewarmed).toBe(1);
  });
});
