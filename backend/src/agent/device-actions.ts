import { execFile } from 'child_process';
import { promisify } from 'util';
import { parseScreenState, ANDROID_KEYCODES, type DeviceAction } from '../common/device-actions';
import { parsePackageList } from './installer';

const run = promisify(execFile);
type Runner = (command: string, args: string[], options: { timeout: number }) => Promise<{ stdout: string; stderr: string }>;

const SHELL_TIMEOUT_MS = 10_000;
const REBOOT_TIMEOUT_MS = 30_000;
/** How long a rotation may take to show on the display before it counts as not applied. */
const ROTATE_SETTLE_MS = 6_000;
const ROTATE_POLL_MS = 500;

export interface ActionOutcome {
  status: 'succeeded' | 'failed';
  output?: string;
  error?: string;
}

export interface ActionDeps {
  runFn?: Runner;
  /** Binary stdout (a screenshot). */
  runBinaryFn?: (command: string, args: string[], options: { timeout: number }) => Promise<Buffer>;
  /** Sends a captured file to the hub for this job. */
  uploadArtifact?: (bytes: Buffer) => Promise<void>;
  adbPath?: string;
  sleep?: (ms: number) => Promise<void>;
}

const SCREENSHOT_TIMEOUT_MS = 20_000;
const RECONNECT_WAIT_MS = 30_000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const runBinary = (command: string, args: string[], options: { timeout: number }): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    execFile(command, args, { timeout: options.timeout, encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }, (err, stdout) =>
      err ? reject(err) : resolve(stdout),
    );
  });

/** Whether `cmd uimode night` says night mode is on: "Night mode: yes". Null when unreadable. Exported for testing. */
export function parseNightMode(out: string): boolean | null {
  const m = /Night mode:\s*(yes|no)/i.exec(out);
  return m ? m[1].toLowerCase() === 'yes' : null;
}

/** Width and height from a PNG's IHDR chunk. */
export function pngSize(png: Buffer): { width: number; height: number } | null {
  if (png.length < 24 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/**
 * Quotes text for the phone's shell. `adb shell` joins its arguments into one
 * command line, so the text is single-quoted (a `'` inside becomes `'\''`),
 * and spaces become `%s`, which is how `input text` spells a space.
 */
export function quoteForInputText(text: string): string {
  return `'${text.replace(/ /g, '%s').replace(/'/g, `'\\''`)}'`;
}

/** `cur=1080x2220` in `dumpsys window displays`: the size in the current orientation. */
export function parseCurrentSize(dumpsys: string): { width: number; height: number } | null {
  const m = /cur=(\d+)x(\d+)/.exec(dumpsys);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

/** `mCurrentRotation=ROTATION_90` → 1. */
export function parseCurrentRotation(dumpsys: string): number | null {
  const m = /mCurrentRotation=ROTATION_(0|90|180|270)\b/.exec(dumpsys);
  return m ? Number(m[1]) / 90 : null;
}

/**
 * Runs one action on an Android phone with adb. Each outcome is what the
 * phone showed, not what was asked: a rotation is read back from the display
 * itself (the setting reads back as changed even when the app on screen
 * holds its orientation and nothing turned).
 */
export async function runDeviceAction(udid: string, action: DeviceAction, deps: ActionDeps = {}): Promise<ActionOutcome> {
  const runFn = deps.runFn ?? run;
  const adb = deps.adbPath ?? process.env.ADB_PATH ?? 'adb';
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const shell = async (...args: string[]): Promise<string> =>
    (await runFn(adb, ['-s', udid, 'shell', ...args], { timeout: SHELL_TIMEOUT_MS })).stdout;
  const displays = (): Promise<string> => shell('dumpsys', 'window', 'displays');

  try {
    switch (action.kind) {
      case 'key':
        await shell('input', 'keyevent', String(ANDROID_KEYCODES[action.key]));
        return { status: 'succeeded' };
      case 'tap':
      case 'swipe': {
        const size = parseCurrentSize(await displays());
        if (!size) return { status: 'failed', error: "Could not read the phone's screen size." };
        const px = (f: number, extent: number): string => String(Math.round(f * (extent - 1)));
        if (action.kind === 'tap') {
          await shell('input', 'tap', px(action.x, size.width), px(action.y, size.height));
        } else {
          await shell(
            'input',
            'swipe',
            px(action.x1, size.width),
            px(action.y1, size.height),
            px(action.x2, size.width),
            px(action.y2, size.height),
            String(action.durationMs),
          );
        }
        return { status: 'succeeded', output: `screen ${size.width}x${size.height}` };
      }
      case 'text':
        await shell('input', 'text', quoteForInputText(action.text));
        return { status: 'succeeded' };
      case 'rotate': {
        await shell('settings', 'put', 'system', 'accelerometer_rotation', '0');
        await shell('settings', 'put', 'system', 'user_rotation', String(action.rotation));
        let seen: number | null = null;
        for (let waited = 0; waited <= ROTATE_SETTLE_MS; waited += ROTATE_POLL_MS) {
          seen = parseCurrentRotation(await displays());
          if (seen === action.rotation) return { status: 'succeeded', output: `display at ${seen * 90}°` };
          await sleep(ROTATE_POLL_MS);
        }
        return {
          status: 'failed',
          error:
            seen === null
              ? "Rotation was set, but the display's rotation could not be read back to confirm it."
              : `The display stayed at ${seen * 90}°. The app on screen may fix its own orientation.`,
        };
      }
      case 'reboot':
        await runFn(adb, ['-s', udid, 'reboot'], { timeout: REBOOT_TIMEOUT_MS });
        return { status: 'succeeded', output: 'reboot started; the phone reconnects in a minute or two' };
      case 'screenshot': {
        if (!deps.uploadArtifact) return { status: 'failed', error: 'This agent cannot upload screenshots.' };
        const png = await (deps.runBinaryFn ?? runBinary)(adb, ['-s', udid, 'exec-out', 'screencap', '-p'], { timeout: SCREENSHOT_TIMEOUT_MS });
        const size = pngSize(png);
        // A locked secure screen or a failed capture comes back empty or as text, never as a picture.
        if (!size) return { status: 'failed', error: 'The phone did not return a PNG (screen off, or capture blocked by a secure window).' };
        await deps.uploadArtifact(png);
        return { status: 'succeeded', output: `screenshot ${size.width}x${size.height}, ${Math.round(png.length / 1024)} KB` };
      }
      case 'reconnect': {
        const started = Date.now();
        await runFn(adb, ['-s', udid, 'reconnect'], { timeout: SHELL_TIMEOUT_MS });
        for (let waited = 0; waited <= RECONNECT_WAIT_MS; waited += 1000) {
          const state = await runFn(adb, ['-s', udid, 'get-state'], { timeout: SHELL_TIMEOUT_MS })
            .then((r) => r.stdout.trim())
            .catch(() => '');
          if (state === 'device') return { status: 'succeeded', output: `reconnected in ${Math.round((Date.now() - started) / 1000)} s` };
          await sleep(1000);
        }
        return { status: 'failed', error: `The device did not come back within ${RECONNECT_WAIT_MS / 1000} s of reconnecting.` };
      }
      case 'screen_state': {
        return { status: 'succeeded', output: JSON.stringify(parseScreenState(await shell('dumpsys', 'window'))) };
      }
      case 'list_packages': {
        // -3: apps a user installed, not the system image. A failure here is
        // "unknown", never "nothing installed" (the job fails with the reason).
        const out = await shell('pm', 'list', 'packages', '-3', '--show-versioncode');
        const packages = [...parsePackageList(out)].map(([packageName, versionCode]) => ({ packageName, versionCode }));
        return { status: 'succeeded', output: JSON.stringify(packages) };
      }
      case 'appearance': {
        await shell('cmd', 'uimode', 'night', action.mode === 'dark' ? 'yes' : 'no');
        const night = parseNightMode(await shell('cmd', 'uimode', 'night'));
        if (night === (action.mode === 'dark')) return { status: 'succeeded', output: `${action.mode} mode` };
        return {
          status: 'failed',
          error: night === null ? 'Set, but the phone did not say which mode it is in.' : `The phone stayed in ${night ? 'dark' : 'light'} mode.`,
        };
      }
      case 'font_scale': {
        await shell('settings', 'put', 'system', 'font_scale', String(action.scale));
        const seen = Number((await shell('settings', 'get', 'system', 'font_scale')).trim());
        if (Math.abs(seen - action.scale) < 0.001) return { status: 'succeeded', output: `text size ${seen}x` };
        return { status: 'failed', error: `The phone reports text size ${Number.isFinite(seen) ? `${seen}x` : 'unknown'}.` };
      }
      case 'location': {
        // `adb emu` talks to the emulator console; a real phone has none.
        if (!udid.startsWith('emulator-')) {
          return { status: 'failed', error: 'Only an emulator takes a location from adb; a real phone needs a mock-location app.' };
        }
        // The console takes longitude first.
        const out = (await runFn(adb, ['-s', udid, 'emu', 'geo', 'fix', String(action.longitude), String(action.latitude)], { timeout: SHELL_TIMEOUT_MS })).stdout;
        if (/KO/.test(out)) return { status: 'failed', error: `The emulator refused the fix: ${out.trim().slice(0, 200)}` };
        return { status: 'succeeded', output: `GPS fix sent: ${action.latitude}, ${action.longitude}` };
      }
      case 'clear_app': {
        // Newer Android exits non-zero on failure, older exits 0; either way the answer is on stdout.
        const out = (
          await shell('pm', 'clear', action.packageName).catch((err: { stdout?: string; stderr?: string }) => `${err.stdout ?? ''}${err.stderr ?? ''}`)
        ).trim();
        // `pm clear` prints Success, or Failed (an unknown package prints that too, with exit 0).
        if (/^Success\b/m.test(out)) return { status: 'succeeded', output: `cleared ${action.packageName}` };
        return {
          status: 'failed',
          error: `Could not clear ${action.packageName}: not installed on this phone, or the system refused (pm clear said: ${out.slice(0, 200) || 'nothing'}).`,
        };
      }
    }
  } catch (err) {
    const e = err as { stderr?: string; message?: string };
    return { status: 'failed', error: (e.stderr?.trim() || e.message || String(err)).slice(0, 500) };
  }
}
