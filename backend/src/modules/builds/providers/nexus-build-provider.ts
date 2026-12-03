import { z } from 'zod';
import { env } from '../../../config/env';
import type {
  BuildFetchContext,
  BuildFetchProgress,
  BuildFetchResult,
  BuildListContext,
  BuildListPage,
  BuildListPagination,
  BuildProvider,
} from '../build-provider';
import { DEFAULT_ARTIFACT_TEMPLATE, listingPrefix, renderArtifactPath, versionFromPath } from './artifact-path';
import { downloadToFile, getJson } from './http-download';
import { provenanceFrom } from './provenance';

export interface NexusSettings {
  baseUrl?: string;
  repository?: string;
  pathTemplate?: string;
}

/** The part of Nexus's `GET /service/rest/v1/assets` answer this reads; anything else is ignored. */
const assetPage = z.object({
  items: z.array(
    z.object({
      path: z.string(),
      downloadUrl: z.string().url(),
      lastModified: z.string().nullish(),
      checksum: z.object({ sha256: z.string().nullish() }).partial().nullish(),
    }),
  ),
  continuationToken: z.string().nullish(),
});

/**
 * Builds from a Sonatype Nexus Repository 3 raw (or any path-addressed)
 * repository: the artifact for a version is at `pathTemplate`, fetched with
 * basic auth from NEXUS_USERNAME / NEXUS_PASSWORD when set. Listing reads
 * the repository's assets API and keeps the paths that match the template
 * for the project and platform asked about.
 */
export class NexusBuildProvider implements BuildProvider {
  readonly name = 'nexus' as const;

  constructor(private readonly settings: NexusSettings) {}

  private base(): { baseUrl: string; repository: string; template: string } {
    const { baseUrl, repository } = this.settings;
    if (!baseUrl || !repository) {
      throw new Error("BuildProvider 'nexus' needs build.nexus.baseUrl and build.nexus.repository in the org config");
    }
    return { baseUrl: baseUrl.replace(/\/+$/, ''), repository, template: this.settings.pathTemplate ?? DEFAULT_ARTIFACT_TEMPLATE };
  }

  private headers(): Record<string, string> {
    if (!env.NEXUS_USERNAME) return {};
    return { authorization: `Basic ${Buffer.from(`${env.NEXUS_USERNAME}:${env.NEXUS_PASSWORD ?? ''}`).toString('base64')}` };
  }

  async fetch(ctx: BuildFetchContext, destPath: string, onProgress?: BuildFetchProgress): Promise<BuildFetchResult> {
    const { baseUrl, repository, template } = this.base();
    const artifactPath = renderArtifactPath(template, ctx);
    const url = `${baseUrl}/repository/${encodeURIComponent(repository)}/${artifactPath.split('/').map(encodeURIComponent).join('/')}`;
    const { sizeBytes, sourceTimestamp } = await downloadToFile(url, this.headers(), destPath, onProgress);
    return { sourceUrl: url, sizeBytes, provenance: provenanceFrom({ sourceUrl: url, sourceTimestamp }) };
  }

  async listBuilds(ctx: BuildListContext, pagination?: BuildListPagination): Promise<BuildListPage> {
    const { baseUrl, repository, template } = this.base();
    const url = new URL(`${baseUrl}/service/rest/v1/assets`);
    url.searchParams.set('repository', repository);
    if (pagination?.cursor) url.searchParams.set('continuationToken', pagination.cursor);
    const page = assetPage.parse(await getJson(url.toString(), this.headers()));
    const prefix = listingPrefix(template, ctx.project, ctx.platform);
    const items = page.items
      .map((a) => ({ a, path: a.path.replace(/^\//, '') }))
      .filter(({ path }) => path.startsWith(prefix))
      .flatMap(({ a, path }) => {
        const version = versionFromPath(template, ctx.project, ctx.platform, path);
        if (!version) return [];
        const ts = a.lastModified && !Number.isNaN(Date.parse(a.lastModified)) ? new Date(a.lastModified) : null;
        return [{ version, artifactUrl: a.downloadUrl, provenance: provenanceFrom({ sourceUrl: a.downloadUrl, sourceTimestamp: ts }) }];
      });
    return { items: pagination?.limit ? items.slice(0, pagination.limit) : items, nextCursor: page.continuationToken ?? null };
  }
}
