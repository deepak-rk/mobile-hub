import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import Fastify from 'fastify';
import { PLATFORM_DEFAULTS } from '../../config/org-config.schema';
import { AppError } from '../../common/errors/app-error';
import * as service from './schedules.service';
import * as devices from '../devices/devices.service';
import * as execution from '../execution/execution.service';
import * as installs from '../device-installs/install-runs.service';
import { defaultPreflightDeps } from '../execution/app-preflight';
import { schedulesRoutes } from './schedules.routes';
import type { ISchedule } from './schedule.model';

const schedule = {
  _id: 'abc',
  createdBy: 'u1',
  target: { machineId: 'host-a', deviceUdid: 'emulator-5554', project: 'demo', branch: 'main', variant: null, suite: 'smoke', buildId: 'b1' },
} as unknown as ISchedule;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('schedule routes: the edit allow-list', () => {
  async function build() {
    const app = Fastify();
    app.setErrorHandler((err, _req, reply) => {
      if (err instanceof AppError) return reply.status(err.statusCode).send({ code: err.code });
      return reply.status(500).send();
    });
    app.decorate('config', { ...PLATFORM_DEFAULTS, projects: {} });
    app.decorate('requireRole', () => async (req: { user?: unknown }) => {
      req.user = { sub: 'u1' };
    });
    await app.register(schedulesRoutes);
    await app.ready();
    return app;
  }
  const body = {
    name: 'nightly',
    target: { machineId: 'host-a', deviceUdid: 'emulator-5554', project: 'demo', branch: 'main', suite: 'smoke' },
    cadence: { kind: 'weekly', days: [1], at: '02:00', timeZone: 'UTC' },
  };

  it('refuses fields outside the allow-list instead of storing them', async () => {
    const update = vi.spyOn(service, 'updateSchedule');
    const app = await build();
    const res = await app.inject({ method: 'PATCH', url: '/0123456789abcdef01234567', payload: { createdBy: 'mallory', nextRunAt: '2020-01-01' } });
    expect(res.statusCode).toBe(400);
    expect(update).not.toHaveBeenCalled();
    const res2 = await app.inject({ method: 'POST', url: '/', payload: { ...body, lastRunId: 'x' } });
    expect(res2.statusCode).toBe(400);
    await app.close();
  });

  it('passes a valid create through with the caller as owner', async () => {
    const create = vi.spyOn(service, 'createSchedule').mockResolvedValue(schedule as never);
    const app = await build();
    const res = await app.inject({ method: 'POST', url: '/', payload: body });
    expect(res.statusCode).toBe(201);
    expect(create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: 'nightly' }), 'u1');
    await app.close();
  });
});

describe('defaultFire', () => {
  const cfg = () => ({ ...PLATFORM_DEFAULTS, projects: {} }) as never;

  it('reports queued when the device is busy, and the run id', async () => {
    vi.spyOn(execution, 'triggerExecutionRun').mockResolvedValue({ _id: 'r1', status: 'queued' } as never);
    expect(await service.defaultFire(cfg)(schedule)).toEqual({ result: 'queued', runId: 'r1', message: null });
  });
  it('skips, not fails, when the previous fire is still queued or running', async () => {
    vi.spyOn(execution, 'triggerExecutionRun').mockRejectedValue(new execution.DuplicateRunError('r0'));
    expect((await service.defaultFire(cfg)(schedule)).result).toBe('skipped');
  });
  it('records any other error as failed', async () => {
    vi.spyOn(execution, 'triggerExecutionRun').mockRejectedValue(new Error('no repo'));
    expect(await service.defaultFire(cfg)(schedule)).toEqual({ result: 'failed', runId: null, message: 'no repo' });
  });
});

describe('defaultPrewarm', () => {
  let install: MockInstance<[installs.TriggerInstallRunInput], Promise<unknown>>;
  beforeEach(() => {
    install = vi.spyOn(installs, 'triggerInstallRun').mockResolvedValue({} as never) as unknown as typeof install;
    vi.spyOn(defaultPreflightDeps, 'isInstalled').mockResolvedValue(false);
  });
  const device = (over: Record<string, unknown>) =>
    vi.spyOn(devices, 'getDevice').mockResolvedValue({ status: 'idle', lock: null, ...over } as never);

  it('skips a busy device and never installs on it', async () => {
    device({ lock: { sessionId: 'run-9' } });
    expect((await service.defaultPrewarm(schedule)).result).toBe('skipped');
    expect(install).not.toHaveBeenCalled();
  });
  it('skips an offline device', async () => {
    device({ status: 'offline' });
    expect((await service.defaultPrewarm(schedule)).result).toBe('skipped');
    expect(install).not.toHaveBeenCalled();
  });
  it('skips when the build is already installed', async () => {
    device({});
    vi.spyOn(defaultPreflightDeps, 'isInstalled').mockResolvedValue(true);
    expect(await service.defaultPrewarm(schedule)).toEqual({ result: 'skipped', message: 'Build already installed.' });
    expect(install).not.toHaveBeenCalled();
  });
  it('installs on a free device', async () => {
    device({});
    expect((await service.defaultPrewarm(schedule)).result).toBe('started');
    expect(install).toHaveBeenCalledWith({ buildId: 'b1', devices: [{ udid: 'emulator-5554', machineId: 'host-a' }], triggeredBy: 'u1' });
  });
  it('treats a lock taken in between as busy (skipped)', async () => {
    device({});
    install.mockRejectedValue(new installs.DeviceBusyError('emulator-5554', 'in use by a test run'));
    expect((await service.defaultPrewarm(schedule)).result).toBe('skipped');
  });
});
