import { describe, it, expect } from 'vitest';
import * as path from 'path';
import { collectToolchain, parseDriverList, parseRuntimes, type ToolRunner } from './toolchain';

const outputs: Record<string, string | null> = {
  'adb version': 'Android Debug Bridge version 1.0.41\nVersion 35.0.2-12147458\n',
  'emulator -version': 'INFO | Android emulator version 35.2.10.0 (build_id 12414864)\n',
  'appium -v': '2.11.2\n',
  'appium driver list --installed --json':
    '- Listing installed drivers\n{"uiautomator2":{"version":"3.8.0","installed":true},"xcuitest":{"version":"7.27.0","installed":true}}',
  'xcodebuild -version': 'Xcode 16.1\nBuild version 16B40\n',
  'xcrun simctl list runtimes -j': JSON.stringify({
    runtimes: [
      { name: 'iOS 18.1', isAvailable: true },
      { name: 'iOS 17.5', isAvailable: false },
    ],
  }),
};
const fake: ToolRunner = async (cmd, args) => outputs[[cmd, ...args].join(' ')] ?? null;

describe('collectToolchain', () => {
  it('reads every tool on macOS, including Xcode and available runtimes only', async () => {
    // null, not undefined: undefined would pick up ANDROID_HOME from the machine running the tests (CI runners set it).
    const t = await collectToolchain('darwin', fake, null);
    expect(t).toMatchObject({
      adb: '1.0.41',
      emulator: '35.2.10.0',
      appium: '2.11.2',
      drivers: [
        { name: 'uiautomator2', version: '3.8.0' },
        { name: 'xcuitest', version: '7.27.0' },
      ],
      xcode: '16.1',
      iosRuntimes: ['iOS 18.1'],
    });
  });

  it('never probes Xcode off macOS, and reports a missing tool as null rather than failing', async () => {
    const calls: string[] = [];
    const t = await collectToolchain(
      'linux',
      async (cmd, args) => {
        calls.push([cmd, ...args].join(' '));
        return cmd === 'adb' ? outputs['adb version'] : null;
      },
      '/opt/android',
    );
    expect(calls).toContain(`${['', 'opt', 'android', 'emulator', 'emulator'].join(path.sep)} -version`);
    expect(calls.some((c) => c.startsWith('xc'))).toBe(false);
    expect(t).toMatchObject({ adb: '1.0.41', emulator: null, appium: null, drivers: [], xcode: null, iosRuntimes: [] });
  });
});

describe('parsers', () => {
  it('tolerate junk', () => {
    expect(parseDriverList('not json')).toEqual([]);
    expect(parseDriverList(null)).toEqual([]);
    expect(parseRuntimes('{')).toEqual([]);
  });
});
