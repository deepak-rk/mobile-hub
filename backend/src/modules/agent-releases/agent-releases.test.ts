import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { agentUpdateFor, listReleases } from './agent-releases';
import { env } from '../../config/env';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('agent releases', () => {
  it('reads a valid manifest and treats a missing or malformed one as no releases', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'releases-'));
    dirs.push(dir);
    expect(listReleases(dir)).toEqual([]);
    const good = { version: '0.1.0+abc', file: 'agent-0.1.0+abc.tgz', sha256: 'a'.repeat(64), bytes: 10 };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify([good]));
    expect(listReleases(dir)).toEqual([good]);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify([{ ...good, file: '../../etc/passwd' }]));
    expect(listReleases(dir)).toEqual([]);
    expect(listReleases(undefined)).toEqual([]);
  });

  it('offers nothing, and asks the database nothing, when no releases are configured', async () => {
    const before = env.AGENT_RELEASES_DIR;
    env.AGENT_RELEASES_DIR = undefined;
    try {
      await expect(agentUpdateFor('host-a', '0.1.0')).resolves.toBeNull();
    } finally {
      env.AGENT_RELEASES_DIR = before;
    }
  });
});
