import * as fs from 'fs';
import * as path from 'path';
import { badReleases, downloadRelease, installReleaseFromTarball, writeJsonAtomic, type AgentRelease } from './release-install';

/**
 * Stages an offered release for the launcher: download, check its SHA256
 * and size, unpack and install it beside the running one, then record it in
 * pending.json. The caller then stops the agent with EXIT_FOR_UPDATE and the
 * launcher restarts into the new release on trial, rolling back if it dies
 * (agent-launcher.ts). A release that already failed a trial is refused.
 */
export async function stageRelease(root: string, hubUrl: string, token: string | undefined, release: AgentRelease): Promise<void> {
  if (badReleases(root).includes(release.version)) {
    throw new Error(`release ${release.version} failed its trial on this host before; not installing it again`);
  }
  const tarball = await downloadRelease(hubUrl, token, root, release);
  try {
    await installReleaseFromTarball(root, release, tarball);
  } finally {
    fs.rmSync(tarball, { force: true });
  }
  writeJsonAtomic(path.join(root, 'pending.json'), { version: release.version });
}
