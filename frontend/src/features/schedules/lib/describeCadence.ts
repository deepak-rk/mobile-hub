import type { Cadence } from '../types';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function minutes(n: number): string {
  if (n % 1440 === 0) return n === 1440 ? 'day' : `${n / 1440} days`;
  if (n % 60 === 0) return n === 60 ? 'hour' : `${n / 60} hours`;
  return `${n} minutes`;
}

/** "Every 2 hours", "Weekdays at 09:00 (Europe/Berlin)", "Mon, Thu at 02:30 (UTC)". */
export function describeCadence(c: Cadence): string {
  if (c.kind === 'interval') return `Every ${minutes(c.everyMinutes)}`;
  const days = [...c.days].sort((a, b) => a - b);
  const label =
    days.length === 7
      ? 'Every day'
      : days.join(',') === '1,2,3,4,5'
        ? 'Weekdays'
        : days.join(',') === '0,6'
          ? 'Weekends'
          : days.map((d) => DAY[d]).join(', ');
  return `${label} at ${c.at} (${c.timeZone})`;
}

export const WEEKDAY_LABELS = DAY;
