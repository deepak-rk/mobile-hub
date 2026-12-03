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
import { downloadToFile, FETCH_TIMEOUT_MS } from './http-download';
import { provenanceFrom } from './provenance';
import { signS3Get, uriEncode, type AwsCredentials } from './sigv4';

export interface S3Settings {
  bucket?: string;
  region?: string;
  keyTemplate?: string;
  /** An S3-compatible endpoint (MinIO, Ceph, R2...), addressed path-style. Unset: AWS, virtual-hosted. */
  endpoint?: string;
}

const xmlUnescape = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** The fields ListObjectsV2 answers with that this reads. Exported for testing. */
export function parseListObjects(xml: string): { objects: { key: string; lastModified: string | null }[]; nextToken: string | null } {
  const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => ({
    key: xmlUnescape(/<Key>([\s\S]*?)<\/Key>/.exec(m[1])?.[1] ?? ''),
    lastModified: /<LastModified>([\s\S]*?)<\/LastModified>/.exec(m[1])?.[1] ?? null,
  }));
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const token = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1];
  return { objects: objects.filter((o) => o.key), nextToken: truncated && token ? xmlUnescape(token) : null };
}

/**
 * Builds from an S3 bucket (or an S3-compatible store): the artifact for a
 * version is the object at `keyTemplate`. Requests are signed with
 * AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (and AWS_SESSION_TOKEN) when
 * set; without them the bucket must allow anonymous reads.
 */
export class S3BuildProvider implements BuildProvider {
  readonly name = 's3' as const;

  constructor(
    private readonly settings: S3Settings,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private base() {
    const { bucket, region } = this.settings;
    if (!bucket || !region) throw new Error("BuildProvider 's3' needs build.s3.bucket and build.s3.region in the org config");
    return { bucket, region, template: this.settings.keyTemplate ?? DEFAULT_ARTIFACT_TEMPLATE };
  }

  /** The object URL (or the bucket URL for key ''). */
  private url(key: string): URL {
    const { bucket, region } = this.base();
    const encodedKey = uriEncode(key, true);
    if (this.settings.endpoint) return new URL(`${this.settings.endpoint.replace(/\/+$/, '')}/${bucket}/${encodedKey}`);
    return new URL(`https://${bucket}.s3.${region}.amazonaws.com/${encodedKey}`);
  }

  private creds(): AwsCredentials | null {
    if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) return null;
    return { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, sessionToken: env.AWS_SESSION_TOKEN };
  }

  private headersFor(url: URL): Record<string, string> {
    const creds = this.creds();
    return creds ? signS3Get(url, this.base().region, creds, this.now()) : {};
  }

  async fetch(ctx: BuildFetchContext, destPath: string, onProgress?: BuildFetchProgress): Promise<BuildFetchResult> {
    const { template } = this.base();
    const url = this.url(renderArtifactPath(template, ctx));
    const { sizeBytes, sourceTimestamp } = await downloadToFile(url.toString(), this.headersFor(url), destPath, onProgress);
    // The URL without credentials: it is stored on the build and shown to people.
    return { sourceUrl: url.toString(), sizeBytes, provenance: provenanceFrom({ sourceUrl: url.toString(), sourceTimestamp }) };
  }

  async listBuilds(ctx: BuildListContext, pagination?: BuildListPagination): Promise<BuildListPage> {
    const { template } = this.base();
    const url = this.url('');
    url.searchParams.set('list-type', '2');
    url.searchParams.set('prefix', listingPrefix(template, ctx.project, ctx.platform));
    if (pagination?.limit) url.searchParams.set('max-keys', String(Math.min(1000, pagination.limit * 4)));
    if (pagination?.cursor) url.searchParams.set('continuation-token', pagination.cursor);
    const res = await globalThis.fetch(url, { headers: this.headersFor(url), signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`S3 answered ${res.status} ${res.statusText} listing ${url.host}`);
    const { objects, nextToken } = parseListObjects(await res.text());
    const items = objects.flatMap((o) => {
      const version = versionFromPath(template, ctx.project, ctx.platform, o.key);
      if (!version) return [];
      const ts = o.lastModified && !Number.isNaN(Date.parse(o.lastModified)) ? new Date(o.lastModified) : null;
      const objectUrl = this.url(o.key).toString();
      return [{ version, artifactUrl: objectUrl, provenance: provenanceFrom({ sourceUrl: objectUrl, sourceTimestamp: ts }) }];
    });
    return { items: pagination?.limit ? items.slice(0, pagination.limit) : items, nextCursor: nextToken };
  }
}
