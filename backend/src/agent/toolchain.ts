import * as path from 'path';
import * as supervisor from '../common/process-supervisor';

/**
 * What this host can actually drive, by name and version: adb, the Android
 * emulator, Appium and its installed drivers, and on macOS Xcode and the iOS
 * simulator runtimes. Sent with the heartbeat so the Hosts page can say
 * "Xcode 16.1 · XCUITest 9.2 · iOS 18.0" instead of a bare "iOS: yes".
 *
 * Every probe is best effort with a timeout: a tool that is missing or slow
 * is reported as null (unknown or absent), never as an error, and never
 * blocks the heartbeat — the agent sends the last result it has.
 */
export interface Toolchain {
  adb: string | null;
  emulator: string | null;
  appium: string | null;
  drivers: Array<{ name: string; version: string | null }>;
  xcode: string | null;
  iosRuntimes: string[];
  collectedAt: string;
}

export type ToolRunner = (command: string, args: string[], timeoutMs: number) => Promise<string | null>;

/**
 * stdout (or stderr, for tools that print their version there), or null when
 * the command is missing, fails or times out. Through the process supervisor,
 * which kills the whole tree on timeout: on Windows a `.cmd` shim runs under
 * a shell, and killing only the shell left the tool running.
 */
export const runTool: ToolRunner = async (command, args, timeoutMs) => {
  let stdout = '';
  let stderr = '';
  try {
    const managed = supervisor.run({
      command,
      args,
      cwd: process.cwd(),
      // Only what the tools need to find themselves; see RunOptions.env.
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        APPDATA: process.env.APPDATA,
        USERPROFILE: process.env.USERPROFILE,
        ANDROID_HOME: process.env.ANDROID_HOME,
        ANDROID_SDK_ROOT: process.env.ANDROID_SDK_ROOT,
        APPIUM_HOME: process.env.APPIUM_HOME,
        DEVELOPER_DIR: process.env.DEVELOPER_DIR,
        SystemRoot: process.env.SystemRoot,
      },
      timeoutMs,
      onStdout: (c) => {
        if (stdout.length < 200_000) stdout += c.toString();
      },
      onStderr: (c) => {
        if (stderr.length < 20_000) stderr += c.toString();
      },
    });
    if (!supervisor.isSuccess(await managed.result)) return null;
  } catch {
    return null;
  }
  // JSON output is on stdout with progress on stderr.
  return stdout.trim() ? stdout : stderr;
};

const firstMatch = (text: string | null, rx: RegExp): string | null => {
  const m = text ? rx.exec(text) : null;
  return m ? m[1] : null;
};

/** `appium driver list --installed --json` → name and version per driver. */
export function parseDriverList(json: string | null): Toolchain['drivers'] {
  if (!json) return [];
  const start = json.indexOf('{');
  const end = json.lastIndexOf('}');
  if (start < 0 || end < start) return [];
  try {
    const parsed = JSON.parse(json.slice(start, end + 1)) as Record<string, { version?: string; installed?: boolean }>;
    return Object.entries(parsed)
      .filter(([, d]) => d.installed !== false)
      .map(([name, d]) => ({ name, version: d.version ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** `xcrun simctl list runtimes -j` → names of the available runtimes ("iOS 18.0"). */
export function parseRuntimes(json: string | null): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as { runtimes?: Array<{ name?: string; isAvailable?: boolean }> };
    return (parsed.runtimes ?? []).filter((r) => r.isAvailable !== false && r.name).map((r) => r.name as string);
  } catch {
    return [];
  }
}

/** The SDK's emulator binary: often not on PATH even where adb is. */
function emulatorCommand(sdkRoot: string | null, platform: NodeJS.Platform): string {
  if (!sdkRoot) return 'emulator';
  return path.join(sdkRoot, 'emulator', platform === 'win32' ? 'emulator.exe' : 'emulator');
}

export async function collectToolchain(
  platform: NodeJS.Platform = process.platform,
  run: ToolRunner = runTool,
  // null means "no SDK root": an explicit `undefined` would fall back to the environment.
  sdkRoot: string | null = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? null,
): Promise<Toolchain> {
  const [adb, emulator, appium, drivers] = await Promise.all([
    run('adb', ['version'], 10_000),
    run(emulatorCommand(sdkRoot, platform), ['-version'], 15_000),
    run('appium', ['-v'], 30_000),
    run('appium', ['driver', 'list', '--installed', '--json'], 60_000),
  ]);
  const mac = platform === 'darwin';
  const [xcode, runtimes] = mac
    ? await Promise.all([run('xcodebuild', ['-version'], 20_000), run('xcrun', ['simctl', 'list', 'runtimes', '-j'], 30_000)])
    : [null, null];
  return {
    adb: firstMatch(adb, /Android Debug Bridge version ([\d.]+)/) ?? firstMatch(adb, /Version ([\d.]+)/),
    emulator: firstMatch(emulator, /emulator version ([\d.]+)/i),
    appium: firstMatch(appium, /^\s*(\d+\.\d+\.\d+\S*)/m),
    drivers: parseDriverList(drivers),
    xcode: firstMatch(xcode, /Xcode ([\d.]+)/),
    iosRuntimes: parseRuntimes(runtimes),
    collectedAt: new Date().toISOString(),
  };
}
