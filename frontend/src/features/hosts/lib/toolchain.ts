import type { Host } from '../types';

export type Toolchain = NonNullable<Host['toolchain']>;

/** One column per tool any host reports: adb, emulator, Appium, each driver, Xcode, iOS runtimes. */
export function toolColumns(
  hosts: Host[],
): Array<{ key: string; label: string; read: (t: Toolchain) => string | null }> {
  const drivers = [
    ...new Set(hosts.flatMap((h) => h.toolchain?.drivers.map((d) => d.name) ?? [])),
  ].sort();
  const columns: Array<{ key: string; label: string; read: (t: Toolchain) => string | null }> = [
    { key: 'adb', label: 'adb', read: (t) => t.adb },
    { key: 'emulator', label: 'emulator', read: (t) => t.emulator },
    { key: 'appium', label: 'Appium', read: (t) => t.appium },
    ...drivers.map((name) => ({
      key: `driver:${name}`,
      label: name,
      read: (t: Toolchain) => {
        const d = t.drivers.find((x) => x.name === name);
        return d ? (d.version ?? 'installed') : null;
      },
    })),
    { key: 'xcode', label: 'Xcode', read: (t) => t.xcode },
    {
      key: 'ios',
      label: 'iOS runtimes',
      read: (t) => (t.iosRuntimes.length ? t.iosRuntimes.join(', ') : null),
    },
  ];
  // A column nobody has is noise.
  return columns.filter((c) => hosts.some((h) => h.toolchain && c.read(h.toolchain) !== null));
}

/** The version most hosts that have the tool run; ties go to the first seen. Null when nobody has it. */
export function commonVersion(values: Array<string | null>): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  for (const [v, n] of counts) if (best === null || n > (counts.get(best) ?? 0)) best = v;
  return best;
}
