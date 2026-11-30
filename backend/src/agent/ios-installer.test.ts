import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runIosInstall, installedBundleId, type Runner } from './ios-installer';
import { runUninstall } from './uninstaller';
import type { HubClient, PendingInstall } from './hub-client';

const pending: PendingInstall = { installRunId: 'r1', deviceUdid: 'SIM-1', buildId: 'b1', platform: 'ios', sizeBytes: 3, artifactUrl: null, grantPermissions: false };
const simJson = JSON.stringify({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-18-1': [{ udid: 'SIM-1' }] } });

function hub() {
  const reports: Array<Record<string, unknown>> = [];
  const client = {
    reportInstallProgress: async (_r: string, _d: string, body: Record<string, unknown>) => void reports.push(body),
    reportUninstallProgress: async (_r: string, _d: string, body: Record<string, unknown>) => void reports.push(body),
  } as unknown as HubClient;
  return { client, reports };
}

function artifact(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-ios-test-'));
  const file = path.join(dir, 'b1.apk');
  fs.writeFileSync(file, 'ipa');
  return file;
}

describe('iOS install', () => {
  it('a simulator: extracts the .app from the .ipa, installs it, and checks the bundle is there', async () => {
    const calls: string[][] = [];
    const runFn: Runner = async (cmd, args) => {
      calls.push([cmd, ...args]);
      if (args[0] === 'simctl' && args[1] === 'list') return { stdout: simJson, stderr: '' };
      if (cmd === 'ditto') {
        const app = path.join(args[3], 'Payload', 'Lab.app');
        fs.mkdirSync(app, { recursive: true });
        fs.writeFileSync(path.join(app, 'Info.plist'), '');
      }
      if (cmd.endsWith('PlistBuddy')) return { stdout: 'org.example.lab\n', stderr: '' };
      return { stdout: '', stderr: '' };
    };
    const { client, reports } = hub();
    await runIosInstall(client, pending, async () => artifact(), runFn, 'darwin');
    expect(calls.find((c) => c[1] === 'simctl' && c[2] === 'install')?.at(-1)).toBe(path.join(path.dirname(String(calls.find((c) => c[0] === 'ditto')?.[4])), 'app', 'Payload', 'Lab.app'));
    expect(calls.at(-1)).toEqual(['xcrun', 'simctl', 'get_app_container', 'SIM-1', 'org.example.lab']);
    expect(reports.at(-1)).toEqual({ status: 'done', progress: 100, packageName: 'org.example.lab' });
  });

  it('a physical device: hands devicectl a file named .ipa and records the bundle id it reports', async () => {
    const calls: string[][] = [];
    const runFn: Runner = async (cmd, args) => {
      calls.push([cmd, ...args]);
      if (args[1] === 'list') return { stdout: simJson, stderr: '' };
      if (args[0] === 'devicectl') {
        expect(fs.existsSync(args[6])).toBe(true);
        fs.writeFileSync(args[8], JSON.stringify({ result: { installedApplications: [{ bundleID: 'org.example.lab' }] } }));
      }
      return { stdout: '', stderr: '' };
    };
    const { client, reports } = hub();
    await runIosInstall(client, { ...pending, deviceUdid: '00008110-000A' }, async () => artifact(), runFn, 'darwin');
    const dc = calls.find((c) => c[1] === 'devicectl') as string[];
    expect(dc.slice(0, 7)).toEqual(['xcrun', 'devicectl', 'device', 'install', 'app', '--device', '00008110-000A']);
    expect(dc[7]).toMatch(/\.ipa$/);
    expect(reports.at(-1)).toMatchObject({ status: 'done', packageName: 'org.example.lab' });
  });

  it('passes the tool failure back, and refuses off a Mac', async () => {
    const failing: Runner = async (_cmd, args) => {
      if (args[1] === 'list') return { stdout: simJson, stderr: '' };
      throw new Error('Command failed: devicectl: the app is not signed for this device');
    };
    const a = hub();
    await runIosInstall(a.client, { ...pending, deviceUdid: 'PHYS' }, async () => artifact(), failing, 'darwin');
    expect(a.reports.at(-1)).toEqual({ status: 'error', error: 'Command failed: devicectl: the app is not signed for this device' });
    const b = hub();
    await runIosInstall(b.client, pending, async () => artifact(), failing, 'win32');
    expect(b.reports).toHaveLength(1);
    expect(String(b.reports[0].error)).toContain('macOS host with Xcode');
  });

  it('reads the installed bundle id defensively', () => {
    expect(installedBundleId('not json')).toBeNull();
    expect(installedBundleId('{"result":{}}')).toBeNull();
  });

  it('uninstalls from a simulator with simctl and from a device with devicectl', async () => {
    const calls: string[][] = [];
    const runFn = async (cmd: string, args: string[]) => {
      calls.push([cmd, ...args]);
      return { stdout: args[1] === 'list' ? simJson : '', stderr: '' };
    };
    const { client, reports } = hub();
    await runUninstall(client, { uninstallRunId: 'u', deviceUdid: 'SIM-1', packageName: 'org.example.lab' }, 'adb', 'ios', runFn);
    await runUninstall(client, { uninstallRunId: 'u', deviceUdid: 'PHYS', packageName: 'org.example.lab' }, 'adb', 'ios', runFn);
    expect(calls.filter((c) => c[1] !== 'simctl' || c[2] !== 'list')).toEqual([
      ['xcrun', 'simctl', 'uninstall', 'SIM-1', 'org.example.lab'],
      ['xcrun', 'devicectl', 'device', 'uninstall', 'app', '--device', 'PHYS', 'org.example.lab'],
    ]);
    expect(reports.filter((r) => r.status === 'done')).toHaveLength(2);
  });
});
