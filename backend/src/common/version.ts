import * as fs from 'fs';
import * as path from 'path';

/**
 * The backend package version. The hub and the agent both ship from this
 * package, so this is the hub's version and the agent's. Read from
 * package.json (two levels up from both src/common and dist/common) rather
 * than `npm_package_version`, which is only set when started through npm.
 */
function readPackageVersion(): string {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8')) as { version?: unknown };
    return typeof meta.version === 'string' ? meta.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * An installed agent release carries release.json (written by
 * scripts/pack-agent.mjs) with a version unique to that build; the package
 * version alone does not change between builds.
 */
function readReleaseVersion(): string | null {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'release.json'), 'utf8')) as { version?: unknown };
    return typeof meta.version === 'string' ? meta.version : null;
  } catch {
    return null;
  }
}

export const PACKAGE_VERSION = readReleaseVersion() ?? readPackageVersion();
