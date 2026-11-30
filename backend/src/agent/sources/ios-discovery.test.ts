import { describe, it, expect } from 'vitest';
import { CombinedDiscovery, parseDevicectlDevices, parseSimctlDevices, runtimeVersion, simulatorUdids } from './ios-discovery';
import { getDeviceDiscovery } from './get-discovery';
import type { DeviceDiscovery } from '../device-discovery';

const simctl = JSON.stringify({
  devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-18-1': [
      { udid: 'SIM-1', name: 'iPhone 16', state: 'Booted', isAvailable: true, deviceTypeIdentifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-16' },
      { udid: 'SIM-2', name: 'iPhone SE', state: 'Shutdown', isAvailable: true },
    ],
    'com.apple.CoreSimulator.SimRuntime.watchOS-11-0': [{ udid: 'W-1', name: 'Watch', state: 'Booted' }],
  },
});

const device = (over: Record<string, unknown>) => ({
  identifier: 'CORE-ID',
  connectionProperties: { transportType: 'wired', tunnelState: 'connected', pairingState: 'paired' },
  deviceProperties: { name: 'Lab iPhone', osVersionNumber: '17.5', developerModeStatus: 'enabled' },
  hardwareProperties: { udid: '00008110-000A', marketingName: 'iPhone 15', platform: 'iOS', reality: 'physical' },
  ...over,
});

describe('iOS discovery', () => {
  it('reads the iOS version off a simulator runtime id', () => {
    expect(runtimeVersion('com.apple.CoreSimulator.SimRuntime.iOS-18-1')).toBe('18.1');
    expect(runtimeVersion('com.apple.CoreSimulator.SimRuntime.tvOS-18-0')).toBeNull();
  });

  it('reports booted iOS simulators only', () => {
    expect(parseSimctlDevices(simctl)).toEqual([
      { udid: 'SIM-1', platform: 'ios', name: 'iPhone 16', osVersion: '18.1', model: 'iPhone 16', connectionType: 'simulator' },
    ]);
    expect([...simulatorUdids(simctl)]).toEqual(['SIM-1', 'SIM-2', 'W-1']);
  });

  it('reports a paired, attached, Developer Mode device by its hardware udid', () => {
    const json = JSON.stringify({ result: { devices: [device({})] } });
    expect(parseDevicectlDevices(json)).toEqual([
      { udid: '00008110-000A', platform: 'ios', name: 'Lab iPhone', osVersion: '17.5', model: 'iPhone 15', connectionType: 'usb' },
    ]);
  });

  it('leaves out a device that is unpaired, detached, not in Developer Mode, or not an iPhone/iPad', () => {
    const json = JSON.stringify({
      result: {
        devices: [
          device({ connectionProperties: { transportType: 'wired', tunnelState: 'connected', pairingState: 'unpaired' } }),
          device({ connectionProperties: { pairingState: 'paired', tunnelState: 'unavailable' } }),
          device({ deviceProperties: { name: 'x', developerModeStatus: 'disabled' } }),
          device({ hardwareProperties: { udid: 'w', platform: 'watchOS', reality: 'physical' } }),
        ],
      },
    });
    expect(parseDevicectlDevices(json)).toEqual([]);
  });

  it('a combined discovery keeps one platform when the other fails', async () => {
    const ok: DeviceDiscovery = { name: 'adb', isAvailable: async () => true, discover: async () => [{ udid: 'A', platform: 'android', name: 'a', osVersion: '14', model: 'm', connectionType: 'usb' }] };
    const broken: DeviceDiscovery = { name: 'xcrun', isAvailable: async () => true, discover: async () => { throw new Error('xcrun hung'); } };
    const missing: DeviceDiscovery = { name: 'x', isAvailable: async () => false, discover: async () => { throw new Error('never called'); } };
    const combined = new CombinedDiscovery([ok, broken, missing]);
    expect(await combined.isAvailable()).toBe(true);
    expect((await combined.discover()).map((d) => d.udid)).toEqual(['A']);
    const onlyBroken = new CombinedDiscovery([broken]);
    await onlyBroken.isAvailable();
    await expect(onlyBroken.discover()).rejects.toThrow('xcrun hung');
  });

  it('adds iOS discovery on a Mac only', () => {
    expect(getDeviceDiscovery(undefined, 'darwin').name).toBe('adb+xcrun');
    expect(getDeviceDiscovery(undefined, 'linux').name).toBe('adb');
    expect(getDeviceDiscovery('adb', 'darwin').name).toBe('adb');
    expect(getDeviceDiscovery('ios', 'linux').name).toBe('xcrun');
  });
});
