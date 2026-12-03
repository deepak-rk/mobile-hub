import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import Fastify, { type FastifyInstance } from 'fastify';
import * as service from './builds.service';
import { buildsRoutes } from './builds.routes';
import { parseByteRange } from './byte-range';

describe('parseByteRange', () => {
  it('reads open, closed and suffix ranges', () => {
    expect(parseByteRange('bytes=100-', 1000)).toEqual({ start: 100, end: 999 });
    expect(parseByteRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
  });
  it('answers whole-file for no header or a form it does not serve, and unsatisfiable past the end', () => {
    expect(parseByteRange(undefined, 1000)).toBeNull();
    expect(parseByteRange('bytes=0-1,5-9', 1000)).toBeNull();
    expect(parseByteRange('items=0-1', 1000)).toBeNull();
    expect(parseByteRange('bytes=1000-', 1000)).toBe('unsatisfiable');
    expect(parseByteRange('bytes=50-10', 1000)).toBe('unsatisfiable');
  });
});

/** AGENT_TOKEN is unset under vitest, so requireAgentToken runs in open mode. */
describe('GET /:id/artifact', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-route-'));
  const file = path.join(dir, 'app.apk');
  const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
  let app: FastifyInstance;

  beforeAll(async () => {
    fs.writeFileSync(file, bytes);
    app = Fastify();
    app.decorate('authenticate', vi.fn());
    app.decorate('requireRole', () => vi.fn());
    await app.register(buildsRoutes);
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const ready = (): void => {
    vi.spyOn(service, 'getBuild').mockResolvedValue({ id: 'b1', status: 'ready', artifactPath: file } as never);
  };

  it('serves the whole file and says it accepts ranges', async () => {
    ready();
    const res = await app.inject({ method: 'GET', url: '/b1/artifact' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-length']).toBe('1000');
    expect(res.rawPayload.equals(bytes)).toBe(true);
  });

  it('serves the rest of the file from a resume offset as 206', async () => {
    ready();
    const res = await app.inject({ method: 'GET', url: '/b1/artifact', headers: { range: 'bytes=600-' } });
    expect(res.statusCode).toBe(206);
    expect(res.headers['content-range']).toBe('bytes 600-999/1000');
    expect(res.headers['content-length']).toBe('400');
    expect(res.rawPayload.equals(bytes.subarray(600))).toBe(true);
  });

  it('answers 416 with the real size for a range past the end', async () => {
    ready();
    const res = await app.inject({ method: 'GET', url: '/b1/artifact', headers: { range: 'bytes=1000-' } });
    expect(res.statusCode).toBe(416);
    expect(res.headers['content-range']).toBe('bytes */1000');
  });
});

describe('POST / with a variant', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = Fastify();
    app.decorate('authenticate', vi.fn());
    app.decorate('requireRole', () => async () => undefined);
    app.decorate('config', { build: { provider: 'url' }, projects: { plain: { variants: [] }, branded: { variants: ['brand-a'] } } } as never);
    await app.register(buildsRoutes);
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const post = (project: string, variant: string) =>
    app.inject({ method: 'POST', url: '/', payload: { project, platform: 'android', version: '1.0.0', variant, artifactUrl: 'http://127.0.0.1:9/a.apk' } });

  it("is the caller's 400 for a variant the project lacks, never a failed fetch's 502", async () => {
    const fetch = vi.spyOn(service, 'triggerBuildFetch');
    const res = await post('plain', 'brand-a');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VARIANT_NOT_DECLARED' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('browses the configured build source: 400 without project and platform, 409 when the source cannot list', async () => {
    expect((await app.inject({ method: 'GET', url: '/available?project=plain' })).statusCode).toBe(400);
    const res = await app.inject({ method: 'GET', url: '/available?project=plain&platform=android' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'BUILD_SOURCE_LIST_FAILED' });
    const page = { items: [{ version: '2.0.0' }], nextCursor: null };
    const list = vi.spyOn(service, 'listAvailableBuilds').mockResolvedValue(page as never);
    const ok = await app.inject({ method: 'GET', url: '/available?project=plain&platform=android&limit=5&cursor=abc' });
    expect(ok.json()).toEqual(page);
    expect(list.mock.calls[0][1]).toEqual({ project: 'plain', platform: 'android', limit: 5, cursor: 'abc' });
  });

  it('says which kind of source is configured, nothing more', async () => {
    expect((await app.inject({ method: 'GET', url: '/source' })).json()).toEqual({ provider: 'url', canList: false });
  });

  it('fetches under the declared spelling', async () => {
    const fetch = vi.spyOn(service, 'triggerBuildFetch').mockResolvedValue({ id: 'b2' } as never);
    const res = await post('branded', 'Brand_A');
    expect(res.statusCode).toBe(201);
    expect(fetch.mock.calls[0][1]).toMatchObject({ variant: 'brand-a' });
  });
});
