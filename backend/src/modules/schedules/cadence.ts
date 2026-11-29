import { z } from 'zod';

/**
 * When a schedule fires. Pure date maths, no database, so it is tested on its
 * own.
 *
 *  - `interval`: every N minutes from the previous fire (15 min to 7 days).
 *  - `weekly`: at HH:MM local time on the given weekdays (0 = Sunday), in an
 *    IANA time zone, so "09:00 on weekdays in Europe/Berlin" stays 09:00
 *    across daylight-saving changes.
 */
export const MIN_INTERVAL_MINUTES = 15;
export const MAX_INTERVAL_MINUTES = 7 * 24 * 60;

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const cadenceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('interval'),
    everyMinutes: z.number().int().min(MIN_INTERVAL_MINUTES).max(MAX_INTERVAL_MINUTES),
  }),
  z.object({
    kind: z.literal('weekly'),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)'),
    timeZone: z.string().min(1).refine(isTimeZone, 'Unknown time zone'),
  }),
]);

export type Cadence = z.infer<typeof cadenceSchema>;

const MINUTE = 60_000;

/** Local wall-clock parts of an instant in a time zone. */
function localParts(timeZone: string, utcMs: number) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month') - 1, day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

/** Offset of the zone from UTC at that instant, in ms (positive east of UTC). */
function zoneOffsetMs(timeZone: string, utcMs: number): number {
  const p = localParts(timeZone, utcMs);
  return Date.UTC(p.year, p.month, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000;
}

/** The instant a local wall-clock time occurs in the zone (a skipped DST hour resolves forward). */
function zonedToUtc(timeZone: string, year: number, month: number, day: number, hour: number, minute: number): number {
  const guess = Date.UTC(year, month, day, hour, minute);
  const first = guess - zoneOffsetMs(timeZone, guess);
  const second = guess - zoneOffsetMs(timeZone, first);
  return first === second ? first : Math.max(first, second);
}

function nextWeekly(cadence: Extract<Cadence, { kind: 'weekly' }>, afterMs: number): number {
  const [hh, mm] = cadence.at.split(':').map(Number);
  const today = localParts(cadence.timeZone, afterMs);
  for (let i = 0; i <= 8; i++) {
    const day = new Date(Date.UTC(today.year, today.month, today.day + i));
    if (!cadence.days.includes(day.getUTCDay())) continue;
    const at = zonedToUtc(cadence.timeZone, day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hh, mm);
    if (at > afterMs) return at;
  }
  // Unreachable with at least one weekday, but never loop forever on bad data.
  return afterMs + 7 * 24 * 60 * MINUTE;
}

/**
 * The first fire strictly after `afterMs`. For an interval, fires stay on the
 * grid set by `anchorMs` (the previous fire); fires missed while the hub was
 * down are skipped, not replayed, so a restart never starts a burst of runs.
 */
export function nextFireAfter(cadence: Cadence, afterMs: number, anchorMs?: number): number {
  if (cadence.kind === 'weekly') return nextWeekly(cadence, afterMs);
  const step = cadence.everyMinutes * MINUTE;
  if (anchorMs === undefined || anchorMs > afterMs) return anchorMs ?? afterMs + step;
  const steps = Math.floor((afterMs - anchorMs) / step) + 1;
  return anchorMs + steps * step;
}

/** Fires from `firstMs` (inclusive) up to `untilMs`, capped at `max`. */
export function upcomingFires(cadence: Cadence, firstMs: number, untilMs: number, max = 700): number[] {
  const out: number[] = [];
  let t = firstMs;
  while (t <= untilMs && out.length < max) {
    out.push(t);
    t = nextFireAfter(cadence, t, t);
  }
  return out;
}

/** The closest pair of fires between two sorted lists, as `[a, b]`, when they are under `windowMs` apart. */
export function closestClash(a: number[], b: number[], windowMs: number): [number, number] | null {
  let i = 0;
  let j = 0;
  let best: [number, number] | null = null;
  while (i < a.length && j < b.length) {
    const gap = Math.abs(a[i] - b[j]);
    if (gap < windowMs && (!best || gap < Math.abs(best[0] - best[1]))) best = [a[i], b[j]];
    if (a[i] < b[j]) i++;
    else j++;
  }
  return best;
}
