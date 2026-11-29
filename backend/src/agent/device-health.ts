import { execFile } from 'child_process';

/**
 * A pushed health snapshot per Android device: battery, temperature, free
 * storage, whether it finished booting and whether the screen is on. The
 * agent reads it once a minute and sends the latest with each device sync,
 * so the hub serves it from what was pushed rather than probing devices
 * through proxies when someone opens a page.
 *
 * Each field is null when it could not be read: unknown, never 0.
 */
export interface DeviceHealth {
  batteryPercent: number | null;
  charging: boolean | null;
  /** Battery temperature in °C. */
  temperatureC: number | null;
  storageFreeBytes: number | null;
  storageTotalBytes: number | null;
  bootCompleted: boolean | null;
  screenOn: boolean | null;
  collectedAt: string;
}

export type AdbShell = (udid: string, args: string[]) => Promise<string | null>;

const defaultShell: AdbShell = (udid, args) =>
  new Promise((resolve) => {
    execFile(process.env.ADB_PATH ?? 'adb', ['-s', udid, 'shell', ...args], { timeout: 10_000, windowsHide: true }, (err, stdout) =>
      resolve(err ? null : stdout),
    );
  });

const num = (text: string | null, rx: RegExp): number | null => {
  const m = text ? rx.exec(text) : null;
  return m ? Number(m[1]) : null;
};

/** `dumpsys battery`: level, status (2 = charging, 5 = full) and temperature in tenths of a degree. */
export function parseBattery(text: string | null): Pick<DeviceHealth, 'batteryPercent' | 'charging' | 'temperatureC'> {
  const level = num(text, /^\s*level:\s*(\d+)/m);
  const scale = num(text, /^\s*scale:\s*(\d+)/m) ?? 100;
  const status = num(text, /^\s*status:\s*(\d+)/m);
  const temp = num(text, /^\s*temperature:\s*(-?\d+)/m);
  return {
    batteryPercent: level === null || !scale ? null : Math.round((level / scale) * 100),
    charging: status === null ? null : status === 2 || status === 5,
    temperatureC: temp === null ? null : temp / 10,
  };
}

/** `df -k /data` (toybox): the last line's 1K-blocks and Available columns. */
export function parseDf(text: string | null): Pick<DeviceHealth, 'storageFreeBytes' | 'storageTotalBytes'> {
  const lines = (text ?? '').trim().split('\n').filter((l) => /\d/.test(l));
  const cols = lines.at(-1)?.trim().split(/\s+/) ?? [];
  // Filesystem 1K-blocks Used Available Use% Mounted-on
  const total = Number(cols[1]);
  const avail = Number(cols[3]);
  return {
    storageTotalBytes: Number.isFinite(total) && cols.length >= 4 ? total * 1024 : null,
    storageFreeBytes: Number.isFinite(avail) && cols.length >= 4 ? avail * 1024 : null,
  };
}

/** `dumpsys power`: `mWakefulness=Awake` (or Asleep / Dozing). */
export function parseScreenOn(text: string | null): boolean | null {
  const m = text ? /mWakefulness=(\w+)/.exec(text) : null;
  return m ? m[1] === 'Awake' : null;
}

export async function collectDeviceHealth(udid: string, shell: AdbShell = defaultShell): Promise<DeviceHealth> {
  const [battery, df, boot, power] = await Promise.all([
    shell(udid, ['dumpsys', 'battery']),
    shell(udid, ['df', '-k', '/data']),
    shell(udid, ['getprop', 'sys.boot_completed']),
    shell(udid, ['dumpsys', 'power']),
  ]);
  return {
    ...parseBattery(battery),
    ...parseDf(df),
    bootCompleted: boot === null ? null : boot.trim() === '1',
    screenOn: parseScreenOn(power),
    collectedAt: new Date().toISOString(),
  };
}
