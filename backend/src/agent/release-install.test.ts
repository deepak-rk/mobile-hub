import { describe, it, expect, afterEach } from 'vitest';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { assertSafeVersion, installReleaseFromTarball, releaseDir, serviceDefinition, writeJsonAtomic, readJson } from './release-install';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-'));
  dirs.push(d);
  return d;
};

describe('release install', () => {
  it('refuses a version that could leave the releases folder', () => {
    for (const bad of ['../x', 'a/b', '..', '', 'a b', '.hidden']) expect(() => assertSafeVersion(bad)).toThrow();
    expect(() => assertSafeVersion('0.1.0+13aa213')).not.toThrow();
    expect(releaseDir('/r', '1.2.3')).toBe(path.join('/r', 'releases', '1.2.3'));
  });

  it('refuses a tarball whose size or SHA256 does not match, before unpacking anything', async () => {
    const root = tmp();
    const file = path.join(root, 'agent-1.tgz');
    fs.writeFileSync(file, 'not really a tarball');
    const sha256 = createHash('sha256').update('not really a tarball').digest('hex');
    await expect(installReleaseFromTarball(root, { version: '1', file: 'agent-1.tgz', sha256, bytes: 3 }, file)).rejects.toThrow(/bytes/);
    await expect(
      installReleaseFromTarball(root, { version: '1', file: 'agent-1.tgz', sha256: '0'.repeat(64), bytes: fs.statSync(file).size }, file),
    ).rejects.toThrow(/SHA256 mismatch/);
    expect(fs.existsSync(path.join(root, 'releases'))).toBe(false);
  });

  it('writes pointers whole', () => {
    const f = path.join(tmp(), 'current.json');
    writeJsonAtomic(f, { version: 'a', previous: null });
    expect(readJson(f, null)).toEqual({ version: 'a', previous: null });
    expect(readJson(path.join(path.dirname(f), 'missing.json'), 'fallback')).toBe('fallback');
  });

  it('describes a login service for each OS without running anything', () => {
    expect(serviceDefinition('/opt/agent', 'linux').activate).toContain('systemctl --user');
    expect(serviceDefinition('/opt/agent', 'linux').content).toContain('Restart=always');
    expect(serviceDefinition('/opt/agent', 'darwin').content).toContain('<key>KeepAlive</key><true/>');
    expect(serviceDefinition('C:\\agent', 'win32').activate).toContain('schtasks /Create');
  });
});
