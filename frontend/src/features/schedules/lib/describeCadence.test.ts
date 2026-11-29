import { describe, it, expect } from 'vitest';
import { describeCadence } from './describeCadence';

describe('describeCadence', () => {
  it('names intervals in the largest whole unit', () => {
    expect(describeCadence({ kind: 'interval', everyMinutes: 45 })).toBe('Every 45 minutes');
    expect(describeCadence({ kind: 'interval', everyMinutes: 60 })).toBe('Every hour');
    expect(describeCadence({ kind: 'interval', everyMinutes: 120 })).toBe('Every 2 hours');
    expect(describeCadence({ kind: 'interval', everyMinutes: 1440 })).toBe('Every day');
  });
  it('names common day sets and lists the rest in week order', () => {
    expect(describeCadence({ kind: 'weekly', days: [5, 1, 2, 3, 4], at: '09:00', timeZone: 'UTC' })).toBe('Weekdays at 09:00 (UTC)');
    expect(describeCadence({ kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], at: '02:00', timeZone: 'UTC' })).toBe('Every day at 02:00 (UTC)');
    expect(describeCadence({ kind: 'weekly', days: [4, 1], at: '02:30', timeZone: 'Asia/Tokyo' })).toBe('Mon, Thu at 02:30 (Asia/Tokyo)');
  });
});
