import { describe, it, expect } from 'vitest';
import { cadenceSchema, closestClash, nextFireAfter, upcomingFires } from './cadence';

const MIN = 60_000;
const at = (iso: string) => Date.parse(iso);

describe('nextFireAfter: interval', () => {
  const every30 = { kind: 'interval' as const, everyMinutes: 30 };

  it('steps from the previous fire, not from now', () => {
    expect(nextFireAfter(every30, at('2026-11-29T10:05:00Z'), at('2026-11-29T10:00:00Z'))).toBe(at('2026-11-29T10:30:00Z'));
  });
  it('skips fires missed while the hub was down instead of replaying them', () => {
    // Down from 10:00 to 12:10: next is 12:30, not 10:30.
    expect(nextFireAfter(every30, at('2026-11-29T12:10:00Z'), at('2026-11-29T10:00:00Z'))).toBe(at('2026-11-29T12:30:00Z'));
  });
  it('lands exactly one step on when asked at the fire itself', () => {
    expect(nextFireAfter(every30, at('2026-11-29T10:00:00Z'), at('2026-11-29T10:00:00Z'))).toBe(at('2026-11-29T10:30:00Z'));
  });
});

describe('nextFireAfter: weekly', () => {
  const weekdays9 = { kind: 'weekly' as const, days: [1, 2, 3, 4, 5], at: '09:00', timeZone: 'UTC' };

  it('fires later the same day when the time has not passed', () => {
    // 2026-11-30 is a Monday.
    expect(nextFireAfter(weekdays9, at('2026-11-30T08:00:00Z'))).toBe(at('2026-11-30T09:00:00Z'));
  });
  it('skips the weekend', () => {
    // Friday 10:00 -> Monday 09:00.
    expect(nextFireAfter(weekdays9, at('2026-12-04T10:00:00Z'))).toBe(at('2026-12-07T09:00:00Z'));
  });
  it('keeps local time across a daylight-saving change', () => {
    const berlin = { kind: 'weekly' as const, days: [0, 1, 2, 3, 4, 5, 6], at: '09:00', timeZone: 'Europe/Berlin' };
    // Before the 2027-03-28 change Berlin is UTC+1, after it UTC+2.
    expect(nextFireAfter(berlin, at('2027-03-27T00:00:00Z'))).toBe(at('2027-03-27T08:00:00Z'));
    expect(nextFireAfter(berlin, at('2027-03-28T00:00:00Z'))).toBe(at('2027-03-28T07:00:00Z'));
  });
  it('uses the zone, not UTC, to decide which day it is', () => {
    const tokyo = { kind: 'weekly' as const, days: [1], at: '08:00', timeZone: 'Asia/Tokyo' };
    // Sunday 23:30 UTC is already Monday 08:30 in Tokyo, past 08:00: next Monday.
    expect(nextFireAfter(tokyo, at('2026-11-29T23:30:00Z'))).toBe(at('2026-12-06T23:00:00Z'));
  });
});

describe('cadenceSchema', () => {
  it('refuses intervals under 15 minutes, bad times and unknown zones', () => {
    expect(cadenceSchema.safeParse({ kind: 'interval', everyMinutes: 5 }).success).toBe(false);
    expect(cadenceSchema.safeParse({ kind: 'weekly', days: [1], at: '24:00', timeZone: 'UTC' }).success).toBe(false);
    expect(cadenceSchema.safeParse({ kind: 'weekly', days: [1], at: '09:00', timeZone: 'Mars/Base' }).success).toBe(false);
    expect(cadenceSchema.safeParse({ kind: 'weekly', days: [], at: '09:00', timeZone: 'UTC' }).success).toBe(false);
    expect(cadenceSchema.safeParse({ kind: 'weekly', days: [1], at: '09:00', timeZone: 'UTC' }).success).toBe(true);
  });
});

describe('upcomingFires and closestClash', () => {
  it('lists fires in order up to the horizon', () => {
    const fires = upcomingFires({ kind: 'interval', everyMinutes: 60 }, at('2026-11-29T10:00:00Z'), at('2026-11-29T13:00:00Z'));
    expect(fires).toEqual([10, 11, 12, 13].map((h) => at(`2026-11-29T${h}:00:00Z`)));
  });
  it('finds the closest pair under the window, and nothing when all are far apart', () => {
    const a = [at('2026-11-29T09:00:00Z'), at('2026-11-30T09:00:00Z')];
    const b = [at('2026-11-29T09:20:00Z'), at('2026-11-29T15:00:00Z')];
    expect(closestClash(a, b, 30 * MIN)).toEqual([a[0], b[0]]);
    expect(closestClash(a, [at('2026-11-29T10:00:00Z')], 30 * MIN)).toBeNull();
  });
});
