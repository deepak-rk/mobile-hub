import { describe, it, expect } from 'vitest';
import { applyPending, onExit, processAlive, EXIT_FOR_UPDATE, TRIAL_MS } from './agent-launcher';

describe('agent launcher', () => {
  it('applies a staged release on trial, remembering the one to go back to', () => {
    expect(applyPending({ version: 'a', previous: null }, 'b', 1000)).toEqual({ version: 'b', previous: 'a', trialUntil: 1000 + TRIAL_MS });
  });

  it('rolls back a release that dies during its trial, and marks it bad', () => {
    const onTrial = applyPending({ version: 'a', previous: null }, 'b', 0);
    expect(onExit(onTrial, 1, 5_000, 0)).toEqual({ kind: 'rollback', pointer: { version: 'a', previous: null, trialUntil: null }, bad: 'b', delayMs: 0 });
  });

  it('a deliberate exit for an update is never a failure, even on trial', () => {
    const onTrial = applyPending({ version: 'a', previous: null }, 'b', 0);
    expect(onExit(onTrial, EXIT_FOR_UPDATE, 5_000, 0)).toMatchObject({ kind: 'restart', delayMs: 0 });
  });

  it('after the trial, or with nothing to go back to, a crash restarts with a capped backoff', () => {
    const passed = { version: 'b', previous: 'a', trialUntil: 10 };
    expect(onExit(passed, 1, 20, 0)).toMatchObject({ kind: 'restart', pointer: passed, delayMs: 1000 });
    expect(onExit(passed, 1, 20, 3)).toMatchObject({ delayMs: 8000 });
    expect(onExit(passed, 1, 20, 50)).toMatchObject({ delayMs: 60_000 });
    const first = { version: 'a', previous: null, trialUntil: 999_999 };
    expect(onExit(first, 1, 20, 0)).toMatchObject({ kind: 'restart' });
  });

  it('tells a live process from a gone one', () => {
    expect(processAlive(process.pid)).toBe(true);
    expect(processAlive(2 ** 22 + 12345)).toBe(false);
  });
});
