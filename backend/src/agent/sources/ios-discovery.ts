import { execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DeviceDiscovery, DiscoveredDevice } from '../device-discovery';

const run = promisify(execFile);
const XCRUN_TIMEOUT_MS = 30_000;

/** `com.apple.CoreSimulator.SimRuntime.iOS-18-1` → `18.1`; null for anything not iOS. */
export function runtimeVersion(runtime: string): string | null {
  const m = /SimRuntime\.iOS-(\d+(?:-\d+)*)$/.exec(runtime);
  return m ? m[1].replace(/-/g, '.') : null;
}

/**
 * `xcrun simctl list devices -j` → the booted iOS simulators. Shut-down ones
 * are left out the same way an offline adb device is: a run handed one would
 * fail on the first command. watchOS/tvOS runtimes are skipped.
 */
export function parseSimctlDevices(json: string): DiscoveredDevice[] {
  const parsed = JSON.parse(json) as {
    devices?: Record<string, Array<{ udid: string; name: string; state: string; isAvailable?: boolean; deviceTypeIdentifier?: string }>>;
  };
  const out: DiscoveredDevice[] = [];
  for (const [runtime, devices] of Object.entries(parsed.devices ?? {})) {
    const osVersion = runtimeVersion(runtime);
    if (!osVersion) continue;
    for (const d of devices) {
      if (d.state !== 'Booted' || d.isAvailable === false) continue;
      const type = d.deviceTypeIdentifier?.split('.').pop()?.replace(/-/g, ' ');
      out.push({ udid: d.udid, platform: 'ios', name: d.name, osVersion, model: type ?? d.name, connectionType: 'simulator' });
    }
  }
  return out;
}

/** The simulator udids `simctl` knows, booted or not: tells a simulator from a physical device. */
export function simulatorUdids(json: string): Set<string> {
  const parsed = JSON.parse(json) as { devices?: Record<string, Array<{ udid: string }>> };
  return new Set(Object.values(parsed.devices ?? {}).flatMap((list) => list.map((d) => d.udid)));
}

interface DevicectlDevice {
  identifier?: string;
  connectionProperties?: { transportType?: string; tunnelState?: string; pairingState?: string };
  deviceProperties?: { name?: string; osVersionNumber?: string; developerModeStatus?: string };
  hardwareProperties?: { udid?: string; marketingName?: string; productType?: string; platform?: string; reality?: string };
}

/**
 * `xcrun devicectl list devices --json-output <file>` (Xcode 15+) → the
 * physical iPhones and iPads a run can use now. Usable means paired, attached
 * (USB or the local network), and in Developer Mode: without Developer Mode
 * iOS refuses to launch a development-signed app, so such a device is left
 * out rather than offered and failed later.
 */
export function parseDevicectlDevices(json: string): DiscoveredDevice[] {
  const parsed = JSON.parse(json) as { result?: { devices?: DevicectlDevice[] } };
  const out: DiscoveredDevice[] = [];
  for (const d of parsed.result?.devices ?? []) {
    const hw = d.hardwareProperties ?? {};
    const conn = d.connectionProperties ?? {};
    const props = d.deviceProperties ?? {};
    if (hw.reality && hw.reality !== 'physical') continue;
    if (hw.platform && hw.platform !== 'iOS') continue;
    if (conn.pairingState !== 'paired' || !conn.transportType || conn.tunnelState === 'unavailable') continue;
    if (props.developerModeStatus && props.developerModeStatus !== 'enabled') continue;
    // Appium/XCUITest and every other tool address a device by its hardware udid.
    const udid = hw.udid ?? d.identifier;
    if (!udid) continue;
    out.push({
      udid,
      platform: 'ios',
      name: props.name ?? hw.marketingName ?? udid,
      osVersion: props.osVersionNumber ?? 'unknown',
      model: hw.marketingName ?? hw.productType ?? 'iOS device',
      connectionType: conn.transportType === 'wired' ? 'usb' : 'network',
    });
  }
  return out;
}

/** Runs `devicectl list devices` and returns its JSON (it writes JSON only to a file). */
export async function devicectlDevicesJson(): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-devicectl-'));
  const file = path.join(dir, 'devices.json');
  try {
    await run('xcrun', ['devicectl', 'list', 'devices', '--json-output', file], { timeout: XCRUN_TIMEOUT_MS });
    return fs.readFileSync(file, 'utf8');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * iOS on a Mac: booted simulators from `simctl`, physical devices from
 * `devicectl`. An older Xcode without `devicectl` still reports simulators.
 */
export class IosDeviceDiscovery implements DeviceDiscovery {
  readonly name = 'xcrun';

  async isAvailable(): Promise<boolean> {
    if (process.platform !== 'darwin') return false;
    try {
      await run('xcrun', ['simctl', 'help'], { timeout: XCRUN_TIMEOUT_MS });
      return true;
    } catch {
      return false;
    }
  }

  async discover(): Promise<DiscoveredDevice[]> {
    const { stdout } = await run('xcrun', ['simctl', 'list', 'devices', '-j'], { timeout: XCRUN_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 });
    const sims = parseSimctlDevices(stdout);
    let physical: DiscoveredDevice[] = [];
    try {
      physical = parseDevicectlDevices(await devicectlDevicesJson());
    } catch {
      // No devicectl (Xcode < 15) or it failed: simulators still count.
    }
    return [...sims, ...physical];
  }
}

/**
 * Several discoveries as one: adb and xcrun on a Mac that drives both. Only
 * the available ones run, and one failing does not hide the other's devices.
 */
export class CombinedDiscovery implements DeviceDiscovery {
  readonly name: string;
  private active: DeviceDiscovery[] = [];

  constructor(private readonly parts: DeviceDiscovery[]) {
    this.name = parts.map((p) => p.name).join('+');
  }

  async isAvailable(): Promise<boolean> {
    const flags = await Promise.all(this.parts.map((p) => p.isAvailable().catch(() => false)));
    this.active = this.parts.filter((_, i) => flags[i]);
    return this.active.length > 0;
  }

  async discover(): Promise<DiscoveredDevice[]> {
    const results = await Promise.allSettled(this.active.map((p) => p.discover()));
    const ok = results.filter((r): r is PromiseFulfilledResult<DiscoveredDevice[]> => r.status === 'fulfilled');
    if (ok.length === 0 && results.length > 0) throw (results[0] as PromiseRejectedResult).reason;
    return ok.flatMap((r) => r.value);
  }
}
