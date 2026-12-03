import type { BuildFetchContext } from '../build-provider';

/**
 * Where an artifact lives in a repository or bucket, as a template:
 * `{project}`, `{platform}`, `{version}`, `{variant}` and `{ext}` (apk or
 * ipa). Organisations lay their artifacts out differently; the layout is
 * config, not code.
 */
export const DEFAULT_ARTIFACT_TEMPLATE = '{project}/{platform}/{version}/{project}-{version}.{ext}';

const PLACEHOLDER = /\{(project|platform|version|variant|ext)\}/g;

export function extFor(platform: string): string {
  return platform === 'ios' ? 'ipa' : 'apk';
}

/** The artifact path for one build. A template naming `{variant}` needs one. */
export function renderArtifactPath(template: string, ctx: Pick<BuildFetchContext, 'project' | 'platform' | 'version' | 'variant'>): string {
  if (template.includes('{variant}') && !ctx.variant) {
    throw new Error('This build source keeps an artifact per variant ({variant} in its path template); name the variant.');
  }
  const values: Record<string, string> = {
    project: ctx.project,
    platform: ctx.platform,
    version: ctx.version,
    variant: ctx.variant ?? '',
    ext: extFor(ctx.platform),
  };
  return template.replace(PLACEHOLDER, (_m, name: string) => values[name]);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Reads the version back out of a listed path, for this project and
 * platform; null for a path that is not one of its artifacts.
 */
export function versionFromPath(template: string, project: string, platform: string, candidate: string): string | null {
  let pattern = '';
  let last = 0;
  for (const m of template.matchAll(PLACEHOLDER)) {
    pattern += escape(template.slice(last, m.index));
    const name = m[1];
    if (name === 'project') pattern += escape(project);
    else if (name === 'platform') pattern += escape(platform);
    else if (name === 'ext') pattern += escape(extFor(platform));
    else if (name === 'version') pattern += pattern.includes('(?<version>') ? '\\k<version>' : '(?<version>[^/]+)';
    else pattern += '[^/]+';
    last = (m.index ?? 0) + m[0].length;
  }
  pattern += escape(template.slice(last));
  const match = new RegExp(`^${pattern}$`).exec(candidate);
  return match?.groups?.version ?? null;
}

/** The fixed start of the template for this project and platform, to narrow a listing. */
export function listingPrefix(template: string, project: string, platform: string): string {
  const head = template.split(/\{(?:version|variant)\}/)[0];
  return head.replace('{project}', project).replace('{platform}', platform).replace('{ext}', extFor(platform)).replace(/\{project\}/g, project);
}
