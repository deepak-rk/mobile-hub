import { describe, it, expect } from 'vitest';
import { collectDeviceHealth, parseBattery, parseDf, parseScreenOn } from './device-health';

// As an Android 14 emulator printed them.
const BATTERY = `Current Battery Service state:
  AC powered: true
  USB powered: false
  status: 2
  health: 2
  present: true
  level: 87
  scale: 100
  voltage: 5000
  temperature: 250
  technology: Li-ion
`;
const DF = `Filesystem      1K-blocks    Used Available Use% Mounted on
/dev/block/dm-48  6082968 3164320   2902264  53% /data
`;
const POWER = 'Power Manager State:\n  mWakefulness=Awake\n  mWakefulnessChanging=false\n';

describe('device health parsers', () => {
  it('reads battery level, charging and temperature', () => {
    expect(parseBattery(BATTERY)).toEqual({ batteryPercent: 87, charging: true, temperatureC: 25 });
  });
  it('reads /data total and free from df', () => {
    expect(parseDf(DF)).toEqual({ storageTotalBytes: 6082968 * 1024, storageFreeBytes: 2902264 * 1024 });
  });
  it('reads the screen state', () => {
    expect(parseScreenOn(POWER)).toBe(true);
    expect(parseScreenOn('mWakefulness=Asleep')).toBe(false);
  });
  it('leaves what it cannot read as null, never 0', () => {
    expect(parseBattery(null)).toEqual({ batteryPercent: null, charging: null, temperatureC: null });
    expect(parseDf('garbage')).toEqual({ storageTotalBytes: null, storageFreeBytes: null });
    expect(parseScreenOn(null)).toBeNull();
  });
});

describe('collectDeviceHealth', () => {
  it('combines the four probes, and a probe that fails stays unknown', async () => {
    const answers: Record<string, string | null> = {
      'dumpsys battery': BATTERY,
      'df -k /data': DF,
      'getprop sys.boot_completed': '1\n',
      'dumpsys power': null,
    };
    const h = await collectDeviceHealth('d1', async (_u, args) => answers[args.join(' ')] ?? null);
    expect(h).toMatchObject({ batteryPercent: 87, charging: true, temperatureC: 25, bootCompleted: true, screenOn: null });
    expect(h.storageFreeBytes).toBe(2902264 * 1024);
  });
});
