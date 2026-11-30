import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { HubClient, PendingInstall } from './hub-client';
import { simulatorUdids } from './sources/ios-discovery';

export type Runner = (
  command: string,
  args: string[],
  options: { timeout: number; maxBuffer?: number },
) => Promise<{ stdout: string; stderr: string }>;

const XCRUN_TIMEOUT_MS = 30_000;
const IOS_INSTALL_TIMEOUT_MS = 300_000;

/** The `.app` bundle in an extracted archive: at its root, or under `Payload/` (an `.ipa`). */
export function findAppBundle(dir: string): string | null {
  for (const base of [dir, path.join(dir, 'Payload')]) {
    if (!fs.existsSync(base)) continue;
    const app = fs.readdirSync(base).find((n) => n.endsWith('.app'));
    if (app) return path.join(base, app);
  }
  return null;
}

/** `devicectl device install app --json-output` → the bundle id it installed, or null if it did not say. */
export function installedBundleId(json: string): string | null {
  try {
    const parsed = JSON.parse(json) as { result?: { installedApplications?: Array<{ bundleID?: string }> } };
    return parsed.result?.installedApplications?.[0]?.bundleID ?? null;
  } catch {
    return null;
  }
}

/**
 * Installs an iOS build onto a simulator (`simctl install`, which needs the
 * `.app` bundle, so a zipped `.app` or an `.ipa` is extracted with `ditto`
 * first) or a physical device (`devicectl device install app`, Xcode 15+,
 * which takes the `.ipa` as is). macOS only: both tools ship with Xcode.
 *
 * A physical install needs an `.ipa` signed for that device (development or
 * ad hoc, with its UDID in the profile); iOS refuses anything else and
 * devicectl's message is passed back to the hub unchanged.
 *
 * Progress: download (bytes, via the shared cache), then `installing`, which
 * neither tool reports progress for.
 */
export async function runIosInstall(
  hub: HubClient,
  pending: PendingInstall,
  cachedPath: () => Promise<string>,
  runFn: Runner,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const { installRunId, deviceUdid } = pending;
  if (platform !== 'darwin') {
    await hub.reportInstallProgress(installRunId, deviceUdid, {
      status: 'error',
      error: 'iOS installs need a macOS host with Xcode (simctl / devicectl); this agent runs on ' + platform + '.',
    });
    return;
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-ios-install-'));
  try {
    const artifact = await cachedPath();
    await hub.reportInstallProgress(installRunId, deviceUdid, { status: 'installing', progress: 100 });

    const { stdout: simJson } = await runFn('xcrun', ['simctl', 'list', 'devices', '-j'], {
      timeout: XCRUN_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
    let bundleId: string | null;
    if (simulatorUdids(simJson).has(deviceUdid)) {
      const extracted = path.join(work, 'app');
      await runFn('ditto', ['-x', '-k', artifact, extracted], { timeout: IOS_INSTALL_TIMEOUT_MS });
      const app = findAppBundle(extracted);
      if (!app) throw new Error('The build has no .app bundle (expected a zipped .app or an .ipa with Payload/<name>.app).');
      await runFn('xcrun', ['simctl', 'install', deviceUdid, app], { timeout: IOS_INSTALL_TIMEOUT_MS });
      const { stdout } = await runFn('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', path.join(app, 'Info.plist')], {
        timeout: XCRUN_TIMEOUT_MS,
      });
      bundleId = stdout.trim() || null;
      // Same rule as Android: only a positively identified app is checked, and the check is real.
      if (bundleId) await runFn('xcrun', ['simctl', 'get_app_container', deviceUdid, bundleId], { timeout: XCRUN_TIMEOUT_MS });
    } else {
      // devicectl decides by extension, and the cache names every build `.apk`.
      const ipa = path.join(work, 'build.ipa');
      try {
        fs.linkSync(artifact, ipa);
      } catch {
        fs.copyFileSync(artifact, ipa);
      }
      const out = path.join(work, 'install.json');
      await runFn('xcrun', ['devicectl', 'device', 'install', 'app', '--device', deviceUdid, ipa, '--json-output', out], {
        timeout: IOS_INSTALL_TIMEOUT_MS,
      });
      bundleId = fs.existsSync(out) ? installedBundleId(fs.readFileSync(out, 'utf8')) : null;
    }
    await hub.reportInstallProgress(installRunId, deviceUdid, {
      status: 'done',
      progress: 100,
      ...(bundleId ? { packageName: bundleId } : { error: 'Installed, but the bundle id could not be read, so the install was not verified.' }),
    });
  } catch (err) {
    await hub.reportInstallProgress(installRunId, deviceUdid, {
      status: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
