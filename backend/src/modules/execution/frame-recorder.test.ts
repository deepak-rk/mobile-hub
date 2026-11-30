import { describe, it, expect, vi, afterEach } from 'vitest';
import * as jobs from '../device-jobs/device-jobs.service';
import { env } from '../../config/env';
import { startFrameRecorder } from './execution.service';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const run = { id: 'r1', machineId: 'host-a', deviceUdid: 'emulator-5554' };

describe('startFrameRecorder (cinema)', () => {
  it('asks for a frame at once and then every interval, up to the cap, and stops when told', () => {
    vi.useFakeTimers();
    const queue = vi.spyOn(jobs, 'queueRunFrame').mockResolvedValue();
    const before = { s: env.EXECUTION_RECORD_FRAMES_SECONDS, m: env.EXECUTION_RECORD_FRAMES_MAX };
    env.EXECUTION_RECORD_FRAMES_SECONDS = 5;
    env.EXECUTION_RECORD_FRAMES_MAX = 3;
    try {
      const rec = startFrameRecorder(run);
      expect(queue).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(5000);
      expect(queue).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(60_000);
      expect(queue).toHaveBeenCalledTimes(3); // capped
      rec.stop();
      expect(queue).toHaveBeenCalledWith('host-a', 'emulator-5554', 'r1');
    } finally {
      env.EXECUTION_RECORD_FRAMES_SECONDS = before.s;
      env.EXECUTION_RECORD_FRAMES_MAX = before.m;
    }
  });

  it('records nothing when switched off, or on a platform without screenshots', () => {
    const queue = vi.spyOn(jobs, 'queueRunFrame').mockResolvedValue();
    const before = env.EXECUTION_RECORD_FRAMES_SECONDS;
    env.EXECUTION_RECORD_FRAMES_SECONDS = 0;
    try {
      startFrameRecorder(run).stop();
    } finally {
      env.EXECUTION_RECORD_FRAMES_SECONDS = before;
    }
    startFrameRecorder({ ...run, platform: 'ios' }).stop();
    expect(queue).not.toHaveBeenCalled();
  });
});
