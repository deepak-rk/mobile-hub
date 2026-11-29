import { describe, it, expect, vi, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import { HubClient } from './hub-client';

/**
 * `downloadArtifact`'s byte counting, which exists because the progress it
 * feeds was previously a lie: the response was piped straight to disk with no
 * counting, so `InstallTarget.progress` only ever carried 0 and 100 while the
 * UI rendered a determinate bar from it.
 */
afterEach(() => {
  vi.restoreAllMocks();
});

function mockArtifactResponse(body: Buffer, headers: Record<string, string>) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      body: Readable.toWeb(Readable.from([body.subarray(0, 40), body.subarray(40)])),
      headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    }),
  );
}

/** Retries off: these mocks serve one body once; retry behaviour is tested in resumable-download.test.ts. */
function client(url: string, token?: string) {
  const c = new HubClient(url, token);
  c.downloadOptions = { retries: 0, sleep: async () => {} };
  return c;
}

describe('HubClient.downloadArtifact', () => {
  const dest = path.join(os.tmpdir(), `mh-artifact-${Date.now()}.bin`);

  afterEach(() => {
    fs.rmSync(dest, { force: true });
  });

  it('writes the artifact and reports cumulative bytes against the total', async () => {
    const body = Buffer.alloc(100, 7);
    mockArtifactResponse(body, { 'content-length': '100' });
    const seen: Array<[number, number | null]> = [];

    await client('http://hub', 'tok').downloadArtifact('build-1', dest, (got, total) =>
      seen.push([got, total]),
    );

    expect(fs.statSync(dest).size).toBe(100);
    // Cumulative, not per-chunk, and monotonic — a bar that goes backwards is
    // as wrong as one that never moves.
    expect(seen).toEqual([
      [40, 100],
      [100, 100],
    ]);
  });

  it('reports a null total when the server sends no Content-Length', async () => {
    // The caller must then leave progress alone rather than inventing a
    // percentage it cannot compute.
    mockArtifactResponse(Buffer.alloc(60, 1), {});
    const totals: Array<number | null> = [];

    await client('http://hub').downloadArtifact('build-1', dest, (_got, total) => totals.push(total));

    expect(totals.every((t) => t === null)).toBe(true);
    expect(fs.statSync(dest).size).toBe(60);
  });

  it('still downloads correctly with no progress callback supplied', async () => {
    mockArtifactResponse(Buffer.alloc(75, 3), { 'content-length': '75' });

    await client('http://hub').downloadArtifact('build-1', dest);

    expect(fs.statSync(dest).size).toBe(75);
  });

  it('rejects a truncated download, leaves no file at the destination, and keeps the part to resume', async () => {
    // Server claims 100 bytes but the body only actually carries 40 — the
    // shape of a connection that closes early without erroring the stream.
    mockArtifactResponse(Buffer.alloc(40, 5), { 'content-length': '100' });

    await expect(client('http://hub').downloadArtifact('build-1', dest)).rejects.toThrow(/closed at 40 of 100/i);

    expect(fs.existsSync(dest)).toBe(false);
    // Kept on purpose: the next attempt asks for bytes 40- instead of starting over.
    expect(fs.statSync(`${dest}.part`).size).toBe(40);
    fs.rmSync(`${dest}.part`, { force: true });
  });

  it('rejects an empty download and leaves no file at the destination', async () => {
    mockArtifactResponse(Buffer.alloc(0), { 'content-length': '0' });

    await expect(client('http://hub').downloadArtifact('build-1', dest)).rejects.toThrow(/empty/i);

    expect(fs.existsSync(dest)).toBe(false);
    expect(fs.existsSync(`${dest}.part`)).toBe(false);
  });
});

/**
 * `downloadArtifactDirect` shares its download path with `downloadArtifact`
 * above (`resumable-download.ts`) — these tests exist to confirm that
 * sharing actually holds, not to re-prove byte counting from scratch.
 */
describe('HubClient.downloadArtifactDirect', () => {
  const dest = path.join(os.tmpdir(), `mh-artifact-direct-${Date.now()}.bin`);

  afterEach(() => {
    fs.rmSync(dest, { force: true });
  });

  it('fetches straight from the given origin URL, no Authorization header', async () => {
    const body = Buffer.alloc(50, 9);
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      body: Readable.toWeb(Readable.from([body])),
      headers: { get: (k: string) => (k.toLowerCase() === 'content-length' ? '50' : null) },
    });
    vi.stubGlobal('fetch', fetchSpy);

    await client('http://hub', 'tok').downloadArtifactDirect('https://origin.example/app.apk', dest);

    expect(fs.statSync(dest).size).toBe(50);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://origin.example/app.apk',
      expect.objectContaining({ signal: expect.anything() as AbortSignal }),
    );
    // No agent token sent to an external origin — it isn't this hub.
    const [, opts] = fetchSpy.mock.calls[0] as [string, RequestInit | undefined];
    expect(opts?.headers ?? {}).not.toHaveProperty('Authorization');
  });

  it('rejects a truncated direct download the same way the via-hub path does', async () => {
    mockArtifactResponse(Buffer.alloc(10, 1), { 'content-length': '100' });

    await expect(
      client('http://hub').downloadArtifactDirect('https://origin.example/app.apk', dest),
    ).rejects.toThrow(/closed at 10 of 100/i);

    expect(fs.existsSync(dest)).toBe(false);
    fs.rmSync(`${dest}.part`, { force: true });
  });
});

describe('HubClient.postStreamFrame', () => {
  it('POSTs the frame as a raw octet-stream body with the routing key in the query string', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, text: () => Promise.resolve('') });
    vi.stubGlobal('fetch', fetchSpy);

    await new HubClient('http://hub', 'tok').postStreamFrame('host-1', 'device-1', 'mjpeg', Buffer.from('frame-bytes'));

    const [url, opts] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://hub/api/hosts/stream-frame?machineId=host-1&deviceUdid=device-1&protocol=mjpeg');
    expect(opts.method).toBe('POST');
    expect(opts.body).toEqual(Buffer.from('frame-bytes'));
    expect((opts.headers as Record<string, string>)['Content-Type']).toBe('application/octet-stream');
    expect((opts.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('throws a HubError on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, text: () => Promise.resolve('oops') }));

    await expect(
      new HubClient('http://hub').postStreamFrame('host-1', 'device-1', 'mjpeg', Buffer.from('x')),
    ).rejects.toThrow(/stream-frame/);
  });
});

describe('HubClient.postStreamError', () => {
  it('POSTs a JSON body via the shared post() helper', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) });
    vi.stubGlobal('fetch', fetchSpy);

    await new HubClient('http://hub', 'tok').postStreamError('host-1', 'device-1', 'mjpeg', 'device offline');

    const [url, opts] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://hub/api/hosts/stream-error?machineId=host-1');
    expect(JSON.parse(opts.body as string)).toEqual({
      deviceUdid: 'device-1',
      protocol: 'mjpeg',
      message: 'device offline',
    });
  });
});

describe('HubClient target reports carry the host', () => {
  it('appends machineId so the hub can tell same-udid targets apart', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
    vi.stubGlobal('fetch', fetchSpy);
    await new HubClient('http://hub', 'tok', 'host b').reportInstallProgress('run1', 'emulator-5554', { status: 'done' });
    await new HubClient('http://hub', 'tok', 'host b').reportUninstallProgress('run2', 'emulator-5554', { status: 'done' });
    expect((fetchSpy.mock.calls as unknown[][])[0][0]).toBe('http://hub/api/device-installs/run1/targets/emulator-5554/report?machineId=host%20b');
    expect((fetchSpy.mock.calls as unknown[][])[1][0]).toBe('http://hub/api/device-installs/uninstalls/run2/targets/emulator-5554/report?machineId=host%20b');
    vi.unstubAllGlobals();
  });
});

describe('HubClient identity headers', () => {
  it('sends the machine fingerprint on posts and polls, and nothing when there is none', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 204, json: () => Promise.resolve({}) });
    vi.stubGlobal('fetch', fetchSpy);
    const fp = 'c'.repeat(32);
    const client = new HubClient('http://hub', 'tok', 'host-1', fp);
    await client.syncDevices('host-1', []);
    await client.nextDeviceJob('host-1', 0);
    await new HubClient('http://hub', 'tok', 'host-1', null).syncDevices('host-1', []);
    const headers = (fetchSpy.mock.calls as [string, RequestInit][]).map(([, o]) => o.headers as Record<string, string>);
    expect(headers[0]['x-agent-fingerprint']).toBe(fp);
    expect(headers[1]['x-agent-fingerprint']).toBe(fp);
    expect(headers[1].Authorization).toBe('Bearer tok');
    expect(headers[2]).not.toHaveProperty('x-agent-fingerprint');
    vi.unstubAllGlobals();
  });
});
