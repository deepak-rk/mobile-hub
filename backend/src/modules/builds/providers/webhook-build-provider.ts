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
import { downloadToFile, getJson } from './http-download';
import { provenanceFrom } from './provenance';

export interface WebhookSettings {
  endpoint?: string;
}

const provenanceShape = z
  .object({
    buildNumber: z.string().nullish(),
    branch: z.string().nullish(),
    commitSha: z.string().nullish(),
    commitTitle: z.string().nullish(),
    sourceTimestamp: z.string().nullish(),
  })
  .partial()
  .nullish();

const resolved = z.object({ artifactUrl: z.string().url(), provenance: provenanceShape });
const listed = z.object({
  items: z.array(z.object({ version: z.string().min(1), artifactUrl: z.string().url().nullish(), provenance: provenanceShape })),
  nextCursor: z.string().nullish(),
});

function toProvenance(p: z.infer<typeof provenanceShape>, sourceUrl: string, fallbackTs: Date | null) {
  const ts = p?.sourceTimestamp && !Number.isNaN(Date.parse(p.sourceTimestamp)) ? new Date(p.sourceTimestamp) : fallbackTs;
  return provenanceFrom({
    sourceUrl,
    sourceTimestamp: ts,
    buildNumber: p?.buildNumber ?? null,
    branch: p?.branch ?? null,
    commitSha: p?.commitSha ?? null,
    commitTitle: p?.commitTitle ?? null,
  });
}

/**
 * A team's own build service, behind a small contract (docs/modules/builds-webhook.md):
 *
 *   GET {endpoint}/builds?project=&platform=[&cursor=&limit=]
 *     -> { items: [{ version, artifactUrl?, provenance? }], nextCursor }
 *   GET {endpoint}/builds/resolve?project=&platform=&version=[&variant=]
 *     -> { artifactUrl, provenance? }
 *
 * Both carry `Authorization: Bearer BUILD_WEBHOOK_TOKEN` when it is set. The
 * artifact itself is downloaded from `artifactUrl` without that token: it is
 * often a pre-signed link on another host, which must not receive it.
 */
export class WebhookBuildProvider implements BuildProvider {
  readonly name = 'webhook' as const;

  constructor(private readonly settings: WebhookSettings) {}

  private endpoint(): string {
    if (!this.settings.endpoint) throw new Error("BuildProvider 'webhook' needs build.webhook.endpoint in the org config");
    return this.settings.endpoint.replace(/\/+$/, '');
  }

  private headers(): Record<string, string> {
    return env.BUILD_WEBHOOK_TOKEN ? { authorization: `Bearer ${env.BUILD_WEBHOOK_TOKEN}` } : {};
  }

  async fetch(ctx: BuildFetchContext, destPath: string, onProgress?: BuildFetchProgress): Promise<BuildFetchResult> {
    const url = new URL(`${this.endpoint()}/builds/resolve`);
    url.searchParams.set('project', ctx.project);
    url.searchParams.set('platform', ctx.platform);
    url.searchParams.set('version', ctx.version);
    if (ctx.variant) url.searchParams.set('variant', ctx.variant);
    const answer = resolved.parse(await getJson(url.toString(), this.headers()));
    const { sizeBytes, sourceTimestamp } = await downloadToFile(answer.artifactUrl, {}, destPath, onProgress);
    return { sourceUrl: answer.artifactUrl, sizeBytes, provenance: toProvenance(answer.provenance, answer.artifactUrl, sourceTimestamp) };
  }

  async listBuilds(ctx: BuildListContext, pagination?: BuildListPagination): Promise<BuildListPage> {
    const url = new URL(`${this.endpoint()}/builds`);
    url.searchParams.set('project', ctx.project);
    url.searchParams.set('platform', ctx.platform);
    if (pagination?.cursor) url.searchParams.set('cursor', pagination.cursor);
    if (pagination?.limit) url.searchParams.set('limit', String(pagination.limit));
    const page = listed.parse(await getJson(url.toString(), this.headers()));
    return {
      items: page.items.map((i) => ({
        version: i.version,
        ...(i.artifactUrl ? { artifactUrl: i.artifactUrl } : {}),
        provenance: toProvenance(i.provenance, i.artifactUrl ?? '', null),
      })),
      nextCursor: page.nextCursor ?? null,
    };
  }
}
