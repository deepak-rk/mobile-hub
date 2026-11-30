// Builds an agent release the hub can roll out:
//
//   node scripts/pack-agent.mjs [--out <dir>] [--version <v>]
//
// Compiles the backend (the agent ships from it), packs dist/ + package.json
// + release.json into agent-<version>.tgz in --out (default:
// AGENT_RELEASES_DIR, else ./agent-releases), and records the file with its
// SHA256 and size in that folder's manifest.json, which the hub serves.
// The version defaults to <package version>+<git short sha>, so every build
// of a changed tree is a distinct release.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backend = path.join(repo, 'backend');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const pkg = JSON.parse(readFileSync(path.join(backend, 'package.json'), 'utf8'));
const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo }).toString().trim();
const version = arg('version') ?? `${pkg.version}+${sha}`;
if (!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/.test(version) || version.includes('..')) throw new Error(`Bad version '${version}'`);
const out = path.resolve(arg('out') ?? process.env.AGENT_RELEASES_DIR ?? path.join(repo, 'agent-releases'));
mkdirSync(out, { recursive: true });

console.log(`Building the backend for agent ${version}…`);
execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: backend, stdio: 'inherit', shell: process.platform === 'win32' });

// Windows' own tar (bsdtar): a GNU tar first on PATH (Git Bash) reads `C:` as a remote host.
const tarCommand = () => {
  const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  return process.platform === 'win32' && existsSync(system) ? system : 'tar';
};

const stage = mkdtempSync(path.join(tmpdir(), 'mh-agent-pack-'));
try {
  cpSync(path.join(backend, 'dist'), path.join(stage, 'dist'), {
    recursive: true,
    // Tests and their helpers are not shipped.
    filter: (src) => !/(\.test|test-mongo)\.(js|d\.ts)(\.map)?$/.test(src),
  });
  // Only what an install needs: runtime dependencies, no scripts or dev tooling.
  const shipped = { name: pkg.name, version: pkg.version, private: true, main: 'dist/agent/main.js', dependencies: pkg.dependencies };
  writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify(shipped, null, 2)}\n`);
  writeFileSync(path.join(stage, 'release.json'), `${JSON.stringify({ version, commit: sha, builtAt: new Date().toISOString() }, null, 2)}\n`);

  const file = `agent-${version}.tgz`;
  const dest = path.join(out, file);
  execFileSync(tarCommand(), ['-czf', `${dest}.part`, '-C', stage, '.'], { stdio: 'inherit' });
  renameSync(`${dest}.part`, dest);

  const sha256 = createHash('sha256').update(readFileSync(dest)).digest('hex');
  const bytes = statSync(dest).size;
  const manifestFile = path.join(out, 'manifest.json');
  const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : [];
  const next = manifest.filter((r) => r.version !== version);
  next.push({ version, file, sha256, bytes, builtAt: new Date().toISOString() });
  writeFileSync(`${manifestFile}.tmp`, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(`${manifestFile}.tmp`, manifestFile);
  console.log(`${file}: ${bytes} bytes, sha256 ${sha256}\nRecorded in ${manifestFile}.`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
