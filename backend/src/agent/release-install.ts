/**
 * Installs an agent release into a host's install root, and is the agent's
 * installer when run directly:
 *
 *   node install-agent.js --hub https://hub.example --root /opt/mobile-hub-agent [--service]
 *   (AGENT_TOKEN in the environment when the hub requires one)
 *
 * Self-contained on purpose (Node built-ins only, no relative imports): the
 * hub serves this one compiled file to a host that has nothing installed yet.
 * The agent's self-update reuses the same functions.
 *
 * Layout under the root:
 *   releases/<version>/   each installed release (a built agent + its node_modules)
 *   current.json          which release runs; swapped by an atomic rename, not a
 *                         symlink, because a Windows symlink needs admin rights
 *   pending.json          a release staged by self-update, applied by the launcher
 *   bad.json              releases that failed their trial; never installed again
 *   launcher.js           runs current, applies pending, rolls back (agent-launcher.ts)
 *   .env                  the agent's settings (HUB_URL, AGENT_TOKEN, AGENT_INSTALL_ROOT)
 */
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface AgentRelease {
  version: string;
  /** File name on the hub, `agent-<version>.tgz`. */
  file: string;
  sha256: string;
  bytes: number;
}

export interface CurrentPointer {
  version: string;
  previous: string | null;
  /** Set while a newly applied release is on trial (epoch ms the trial ends). */
  trialUntil?: number | null;
}

const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/;

/** A version names a folder: refuse anything that could leave `releases/`. */
export function assertSafeVersion(version: string): void {
  if (!VERSION_RE.test(version) || version.includes('..')) throw new Error(`Refusing release version '${version}'.`);
}

export function releaseDir(root: string, version: string): string {
  assertSafeVersion(version);
  return path.join(root, 'releases', version);
}

/** Writes JSON by write-then-rename, so a reader never sees half a file. */
export function writeJsonAtomic(file: string, value: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export function badReleases(root: string): string[] {
  return readJson<string[]>(path.join(root, 'bad.json'), []);
}

export function readCurrent(root: string): CurrentPointer | null {
  return readJson<CurrentPointer | null>(path.join(root, 'current.json'), null);
}

export async function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** Runs a command to completion; rejects on a nonzero exit with the output tail. */
function exec(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    // npm is npm.cmd on Windows, which only runs through a shell.
    const child = spawn(command, args, { cwd, env, shell: process.platform === 'win32', windowsHide: true });
    let tail = '';
    const keep = (b: Buffer) => {
      tail = (tail + b.toString()).slice(-2000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited ${String(code)}: ${tail.trim()}`))));
  });
}

/** What npm needs to install, and none of the agent's own settings (its token included). */
function installEnv(): NodeJS.ProcessEnv {
  const keep = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'ComSpec', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'npm_config_registry', 'NPM_CONFIG_REGISTRY', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY'];
  return Object.fromEntries(keep.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
}

/**
 * Verifies a downloaded tarball against the release's SHA256 and size, then
 * unpacks it into releases/<version> and installs its production
 * dependencies. Built in `<version>.part` and renamed at the end, so a
 * half-installed release is never mistaken for a whole one.
 */
export async function installReleaseFromTarball(root: string, release: AgentRelease, tarball: string): Promise<string> {
  assertSafeVersion(release.version);
  const size = fs.statSync(tarball).size;
  if (size !== release.bytes) throw new Error(`Release ${release.version}: got ${size} bytes, expected ${release.bytes}.`);
  const digest = await sha256File(tarball);
  if (digest !== release.sha256.toLowerCase()) {
    throw new Error(`Release ${release.version}: SHA256 mismatch (got ${digest}). Not installed.`);
  }

  const dest = releaseDir(root, release.version);
  if (fs.existsSync(path.join(dest, 'release.json'))) return dest; // already installed and whole
  const part = `${dest}.part`;
  fs.rmSync(part, { recursive: true, force: true });
  fs.mkdirSync(part, { recursive: true });
  // tar ships with macOS, Linux and Windows 10+. On Windows, its own bsdtar by
  // full path: a GNU tar earlier on PATH (Git Bash) reads `C:` as a remote host.
  const systemTar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const tar = process.platform === 'win32' && fs.existsSync(systemTar) ? systemTar : 'tar';
  await exec(tar, ['-xzf', tarball, '-C', part], part, installEnv());
  const meta = readJson<{ version?: string } | null>(path.join(part, 'release.json'), null);
  if (meta?.version !== release.version) {
    fs.rmSync(part, { recursive: true, force: true });
    throw new Error(`Release ${release.version}: the archive says it is ${String(meta?.version)}.`);
  }
  await exec('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], part, installEnv());
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(part, dest);
  return dest;
}

async function fetchOk(url: string, token: string | undefined): Promise<Response> {
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

/** Downloads a release from the hub into root/downloads (whole file, then checked). */
export async function downloadRelease(hubUrl: string, token: string | undefined, root: string, release: AgentRelease): Promise<string> {
  assertSafeVersion(release.version);
  const dir = path.join(root, 'downloads');
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `agent-${release.version}.tgz`);
  const res = await fetchOk(`${hubUrl.replace(/\/+$/, '')}/api/agent-releases/files/${encodeURIComponent(release.file)}`, token);
  const tmp = `${dest}.part`;
  await fs.promises.writeFile(tmp, Buffer.from(await res.arrayBuffer()));
  fs.renameSync(tmp, dest);
  return dest;
}

/** The service definition for this OS, and the command that turns it on. Written, never run. */
export function serviceDefinition(root: string, platform: NodeJS.Platform = process.platform): { file: string; content: string; activate: string } {
  const node = process.execPath;
  const launcher = path.join(root, 'launcher.js');
  if (platform === 'darwin') {
    const file = path.join(os.homedir(), 'Library', 'LaunchAgents', 'org.mobilehub.agent.plist');
    const content = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>org.mobilehub.agent</string>
  <key>ProgramArguments</key><array><string>${node}</string><string>${launcher}</string></array>
  <key>WorkingDirectory</key><string>${root}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${path.join(root, 'agent.log')}</string>
  <key>StandardErrorPath</key><string>${path.join(root, 'agent.log')}</string>
</dict></plist>
`;
    return { file, content, activate: `launchctl bootstrap gui/$(id -u) "${file}"` };
  }
  if (platform === 'linux') {
    const file = path.join(os.homedir(), '.config', 'systemd', 'user', 'mobile-hub-agent.service');
    const content = `[Unit]
Description=Mobile Hub device agent
After=network-online.target

[Service]
WorkingDirectory=${root}
ExecStart=${node} ${launcher}
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`;
    return { file, content, activate: 'systemctl --user daemon-reload && systemctl --user enable --now mobile-hub-agent && loginctl enable-linger "$USER"' };
  }
  // Windows: a logon task (USB devices need the user's session, not a service account).
  const file = path.join(root, 'mobile-hub-agent.cmd');
  const content = `@echo off\r\ncd /d "${root}"\r\n"${node}" "${launcher}" >> "${path.join(root, 'agent.log')}" 2>&1\r\n`;
  return { file, content, activate: `schtasks /Create /TN "Mobile Hub Agent" /SC ONLOGON /RL LIMITED /TR "\\"${file}\\"" /F` };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** `node install-agent.js --hub URL --root DIR [--version V] [--service]` */
async function installMain(): Promise<void> {
  const hub = arg('hub');
  const root = path.resolve(arg('root') ?? path.join(os.homedir(), 'mobile-hub-agent'));
  const token = process.env.AGENT_TOKEN || undefined;
  if (!hub) throw new Error('Usage: node install-agent.js --hub <hub url> [--root <dir>] [--version <v>] [--service]');

  const listing = (await (await fetchOk(`${hub.replace(/\/+$/, '')}/api/agent-releases`, token)).json()) as { releases: AgentRelease[]; desired: string | null };
  const wanted = arg('version') ?? listing.desired ?? listing.releases.at(-1)?.version;
  const release = listing.releases.find((r) => r.version === wanted);
  if (!release) throw new Error(`The hub has no agent release ${String(wanted)}.`);

  fs.mkdirSync(path.join(root, 'releases'), { recursive: true });
  console.log(`Installing agent ${release.version} into ${root}`);
  const tarball = await downloadRelease(hub, token, root, release);
  const dir = await installReleaseFromTarball(root, release, tarball);
  fs.copyFileSync(path.join(dir, 'dist', 'agent', 'agent-launcher.js'), path.join(root, 'launcher.js'));
  const previous = readCurrent(root);
  writeJsonAtomic(path.join(root, 'current.json'), { version: release.version, previous: previous?.version ?? null, trialUntil: null });

  const envFile = path.join(root, '.env');
  if (!fs.existsSync(envFile)) {
    const lines = [`HUB_URL=${hub}`, `AGENT_INSTALL_ROOT=${root}`, ...(token ? [`AGENT_TOKEN=${token}`] : [])];
    fs.writeFileSync(envFile, `${lines.join('\n')}\n`, { mode: 0o600 });
  }
  console.log(`Installed. Run it with: node "${path.join(root, 'launcher.js')}"`);

  if (process.argv.includes('--service')) {
    const svc = serviceDefinition(root);
    fs.mkdirSync(path.dirname(svc.file), { recursive: true });
    fs.writeFileSync(svc.file, svc.content);
    console.log(`Service definition written to ${svc.file}. To start it at login, run:\n  ${svc.activate}`);
  }
}

if (require.main === module) {
  installMain().catch((err: unknown) => {
    console.error(`Install failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
