import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import type { AddressInfo } from 'net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../../config/env';
import { NexusBuildProvider } from './nexus-build-provider';
import { S3BuildProvider, parseListObjects } from './s3-build-provider';
import { WebhookBuildProvider } from './webhook-build-provider';
import { listingPrefix, renderArtifactPath, versionFromPath } from './artifact-path';

/** One local HTTP server standing in for Nexus, S3 and a webhook service; it records every request. */
const seen: { url: string; auth: string | undefined; amzDate: string | undefined }[] = [];
const APK = Buffer.from('fake apk bytes');
let base = '';
let server: http.Server;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'providers-'));

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    seen.push({ url: req.url ?? '', auth: req.headers.authorization, amzDate: req.headers['x-amz-date'] as string | undefined });
    const send = (status: number, body: string | Buffer, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body), 'last-modified': 'Tue, 02 Dec 2026 10:00:00 GMT' });
      res.end(body);
    };
    // Nexus
    if (url.pathname === '/nexus/service/rest/v1/assets') {
      const second = url.searchParams.get('continuationToken') === 'page2';
      return send(
        200,
        JSON.stringify({
          items: second
            ? [{ path: 'shop/android/2.0.0/shop-2.0.0.apk', downloadUrl: `${base}/nexus/repository/apps/shop/android/2.0.0/shop-2.0.0.apk`, lastModified: '2026-12-01T00:00:00Z' }]
            : [
                { path: 'shop/android/1.0.0/shop-1.0.0.apk', downloadUrl: `${base}/nexus/repository/apps/shop/android/1.0.0/shop-1.0.0.apk` },
                { path: 'shop/ios/1.0.0/shop-1.0.0.ipa', downloadUrl: `${base}/nexus/repository/apps/shop/ios/1.0.0/shop-1.0.0.ipa` },
                { path: 'shop/android/1.0.0/notes.txt', downloadUrl: `${base}/nexus/repository/apps/shop/android/1.0.0/notes.txt` },
              ],
          continuationToken: second ? null : 'page2',
        }),
      );
    }
    if (url.pathname === '/nexus/repository/apps/shop/android/1.2.0/shop-1.2.0.apk') return send(200, APK, 'application/octet-stream');
    // S3, path-style
    if (url.pathname === '/bucket/' && url.searchParams.get('list-type') === '2') {
      return send(
        200,
        `<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok&amp;2</NextContinuationToken>` +
          `<Contents><Key>shop/android/3.1.0/shop-3.1.0.apk</Key><LastModified>2026-11-30T09:00:00.000Z</LastModified><Size>14</Size></Contents>` +
          `<Contents><Key>shop/android/3.1.0/readme.md</Key></Contents></ListBucketResult>`,
        'application/xml',
      );
    }
    if (url.pathname === '/bucket/shop/android/3.1.0/shop-3.1.0.apk') return send(200, APK, 'application/octet-stream');
    // Webhook
    if (url.pathname === '/hook/builds/resolve') {
      if (req.headers.authorization !== 'Bearer hook-secret') return send(401, '{}');
      return send(200, JSON.stringify({ artifactUrl: `${base}/cdn/shop-4.apk?sig=abc`, provenance: { buildNumber: '77', branch: 'main', commitSha: 'deadbeef' } }));
    }
    if (url.pathname === '/hook/builds') {
      return send(200, JSON.stringify({ items: [{ version: '4.0.0', artifactUrl: `${base}/cdn/shop-4.apk` }, { version: '3.9.0' }], nextCursor: 'c2' }));
    }
    if (url.pathname === '/cdn/shop-4.apk') return send(200, APK, 'application/octet-stream');
    send(404, '{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

const CRED_KEYS = ['NEXUS_USERNAME', 'NEXUS_PASSWORD', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'BUILD_WEBHOOK_TOKEN'] as const;
const saved = Object.fromEntries(CRED_KEYS.map((k) => [k, env[k]]));
afterEach(() => {
  // Each test starts with exactly the credentials it sets.
  for (const k of CRED_KEYS) env[k] = saved[k];
  seen.length = 0;
});

describe('artifact path templates', () => {
  const t = '{project}/{platform}/{variant}/{version}/{project}-{version}.{ext}';
  it('renders, reads the version back, and narrows a listing', () => {
    expect(renderArtifactPath(t, { project: 'shop', platform: 'ios', version: '1.2', variant: 'eu' })).toBe('shop/ios/eu/1.2/shop-1.2.ipa');
    expect(() => renderArtifactPath(t, { project: 'shop', platform: 'ios', version: '1.2' })).toThrow(/per variant/);
    expect(versionFromPath(t, 'shop', 'ios', 'shop/ios/eu/1.2/shop-1.2.ipa')).toBe('1.2');
    expect(versionFromPath(t, 'shop', 'ios', 'shop/ios/eu/1.2/shop-1.3.ipa')).toBeNull(); // both {version}s must agree
    expect(versionFromPath(t, 'shop', 'ios', 'shop/android/eu/1.2/shop-1.2.apk')).toBeNull();
    expect(listingPrefix(t, 'shop', 'ios')).toBe('shop/ios/');
  });
});

describe('Nexus', () => {
  it('downloads the templated path with basic auth', async () => {
    env.NEXUS_USERNAME = 'ci';
    env.NEXUS_PASSWORD = 'pw';
    const p = new NexusBuildProvider({ baseUrl: `${base}/nexus/`, repository: 'apps' });
    const dest = path.join(dir, 'nexus.apk');
    const got = await p.fetch({ project: 'shop', platform: 'android', version: '1.2.0' }, dest);
    expect(fs.readFileSync(dest)).toEqual(APK);
    expect(got.sizeBytes).toBe(APK.length);
    expect(got.sourceUrl).toBe(`${base}/nexus/repository/apps/shop/android/1.2.0/shop-1.2.0.apk`);
    expect(seen[0].auth).toBe(`Basic ${Buffer.from('ci:pw').toString('base64')}`);
  });

  it('lists only this project and platform, page by page', async () => {
    const p = new NexusBuildProvider({ baseUrl: `${base}/nexus`, repository: 'apps' });
    const first = await p.listBuilds({ project: 'shop', platform: 'android' });
    expect(first.items.map((i) => i.version)).toEqual(['1.0.0']);
    expect(first.nextCursor).toBe('page2');
    const second = await p.listBuilds({ project: 'shop', platform: 'android' }, { cursor: 'page2' });
    expect(second.items[0]).toMatchObject({ version: '2.0.0' });
    expect(second.items[0].provenance?.sourceTimestamp).toEqual(new Date('2026-12-01T00:00:00Z'));
    expect(second.nextCursor).toBeNull();
    expect(seen[0].auth).toBeUndefined(); // no credentials configured
  });
});

describe('S3', () => {
  it('signs a path-style GET when credentials are set, and lists by prefix', async () => {
    env.AWS_ACCESS_KEY_ID = 'AKIDEXAMPLE';
    env.AWS_SECRET_ACCESS_KEY = 'secret';
    const p = new S3BuildProvider({ bucket: 'bucket', region: 'eu-west-1', endpoint: base });
    const dest = path.join(dir, 's3.apk');
    await p.fetch({ project: 'shop', platform: 'android', version: '3.1.0' }, dest);
    expect(fs.readFileSync(dest)).toEqual(APK);
    expect(seen[0].auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/eu-west-1\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(seen[0].amzDate).toMatch(/^\d{8}T\d{6}Z$/);

    const page = await p.listBuilds({ project: 'shop', platform: 'android' });
    expect(page.items.map((i) => i.version)).toEqual(['3.1.0']);
    expect(page.nextCursor).toBe('tok&2');
    expect(new URL(seen[1].url, 'http://x').searchParams.get('prefix')).toBe('shop/android/');
  });

  it('reads a public bucket without signing', async () => {
    const p = new S3BuildProvider({ bucket: 'bucket', region: 'eu-west-1', endpoint: base });
    await p.fetch({ project: 'shop', platform: 'android', version: '3.1.0' }, path.join(dir, 's3b.apk'));
    expect(seen[0].auth).toBeUndefined();
  });

  it('parses an untruncated listing as the last page', () => {
    expect(parseListObjects('<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>a&amp;b</Key></Contents></ListBucketResult>')).toEqual({
      objects: [{ key: 'a&b', lastModified: null }],
      nextToken: null,
    });
  });
});

describe('webhook', () => {
  it('resolves with the token, then downloads without it', async () => {
    env.BUILD_WEBHOOK_TOKEN = 'hook-secret';
    const p = new WebhookBuildProvider({ endpoint: `${base}/hook/` });
    const dest = path.join(dir, 'hook.apk');
    const got = await p.fetch({ project: 'shop', platform: 'android', version: '4.0.0', variant: 'eu' }, dest);
    expect(fs.readFileSync(dest)).toEqual(APK);
    expect(got.provenance).toMatchObject({ buildNumber: '77', branch: 'main', commitSha: 'deadbeef' });
    const resolve = new URL(seen[0].url, 'http://x');
    expect(resolve.searchParams.get('variant')).toBe('eu');
    expect(seen[0].auth).toBe('Bearer hook-secret');
    expect(seen[1].url).toBe('/cdn/shop-4.apk?sig=abc');
    expect(seen[1].auth).toBeUndefined(); // the artifact host never sees the token
  });

  it('lists what the service answers', async () => {
    const page = await new WebhookBuildProvider({ endpoint: `${base}/hook` }).listBuilds({ project: 'shop', platform: 'android' }, { limit: 5 });
    expect(page.items.map((i) => i.version)).toEqual(['4.0.0', '3.9.0']);
    expect(page.nextCursor).toBe('c2');
  });

  it('refuses an answer that does not fit the contract', async () => {
    env.BUILD_WEBHOOK_TOKEN = undefined;
    await expect(new WebhookBuildProvider({ endpoint: `${base}/hook` }).fetch({ project: 'shop', platform: 'android', version: '4' }, path.join(dir, 'x.apk'))).rejects.toThrow(/401/);
  });
});
