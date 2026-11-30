import { DeviceDiscovery } from '../device-discovery';
import { AdbDeviceDiscovery } from './adb-discovery';
import { CombinedDiscovery, IosDeviceDiscovery } from './ios-discovery';
import { SyntheticDeviceDiscovery } from './synthetic-discovery';

/**
 * `synthetic`: fixture devices. `adb` / `ios`: one platform only. Unset: adb,
 * plus iOS (simulators and physical devices through xcrun) on a Mac.
 */
export function getDeviceDiscovery(kind = process.env.AGENT_DISCOVERY, platform = process.platform): DeviceDiscovery {
  if (kind === 'synthetic') return new SyntheticDeviceDiscovery();
  if (kind === 'ios') return new IosDeviceDiscovery();
  if (kind === 'adb' || platform !== 'darwin') return new AdbDeviceDiscovery();
  return new CombinedDiscovery([new AdbDeviceDiscovery(), new IosDeviceDiscovery()]);
}
