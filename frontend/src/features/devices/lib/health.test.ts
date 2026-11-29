import { describe, it, expect } from 'vitest';
import { healthSummary } from './health';

const now = Date.parse('2026-11-29T10:00:00Z');
const base = {
  batteryPercent: 87,
  charging: true,
  temperatureC: 25,
  storageFreeBytes: 4 * 1024 ** 3,
  storageTotalBytes: 6 * 1024 ** 3,
  bootCompleted: true,
  screenOn: true,
  collectedAt: new Date(now - 30_000).toISOString(),
};

describe('healthSummary', () => {
  it('lists what was read, with no warnings for a healthy phone', () => {
    const s = healthSummary(base, now);
    expect(s?.parts[0]).toBe('battery 87% charging');
    expect(s?.parts[1]).toBe('25 °C');
    expect(s?.warnings).toEqual([]);
    expect(s?.stale).toBe(false);
  });
  it('warns on low battery only when not charging, heat, low storage and boot', () => {
    const s = healthSummary({ ...base, batteryPercent: 10, charging: false, temperatureC: 47, storageFreeBytes: 500e6, bootCompleted: false }, now);
    expect(s?.warnings).toEqual(['battery low', 'running hot', 'storage nearly full', 'still booting']);
    expect(healthSummary({ ...base, batteryPercent: 10, charging: true }, now)?.warnings).toEqual([]);
  });
  it('leaves out unread fields and marks an old snapshot stale', () => {
    const s = healthSummary({ ...base, batteryPercent: null, temperatureC: null, storageFreeBytes: null, collectedAt: new Date(now - 10 * 60_000).toISOString() }, now);
    expect(s?.parts).toEqual([]);
    expect(s?.stale).toBe(true);
    expect(healthSummary(null, now)).toBeNull();
  });
});
