import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import type { AddressInfo } from 'net';
import { downloadResumable, DownloadError } from './resumable-download';

/**
 * Against a real local HTTP server that can drop the connection mid-file,
 * stall, ignore Range, or fail with a status: the behaviours a flaky lab
 * network actually produces.
 */
const FILE = Buffer.from(Array.from({ length: 256 * 1024 }, (_, i) => i % 251));

type Mode = { dropAfter?: number; stallAfter?: number; ignoreRange?: boolean; status?: number; failTimes?: number; slowChunks?: number };
let mode: Mode = {};
let requests: Array<{ range: string | undefined }> = [];
let server: http.Server;
let base = '';
let dir = '';

beforeAll(async () => {
  server = http.createServer((req, res) => {
    requests.push({ range: req.headers.range });
    if (mode.status && (mode.failTimes ?? Infinity) > 0) {
      mode.failTimes = (mode.failTimes ?? Infinity) - 1;
      res.statusCode = mode.status;
      res.end('nope');
      return;
    }
    let start = 0;
    const m = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
    if (m && !mode.ignoreRange) {
      start = Number(m[1]);
      if (start >= FILE.length) {
        res.statusCode = 416;
        res.end();
        return;
      }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${FILE.length - 1}/${FILE.length}`);
    }
    res.setHeader('Content-Length', FILE.length - start);
    const body = FILE.subarray(start);
    if (mode.slowChunks) {
      // Steady but slow: a chunk every 100 ms, so the whole body takes far
      // longer than the stall window while no single gap reaches it.
      const n = mode.slowChunks;
      mode = {};
      const size = Math.ceil(body.length / n);
      let i = 0;
      const tick = () => {
        if (i >= n) return void res.end();
        res.write(body.subarray(i * size, (i + 1) * size));
        i++;
        setTimeout(tick, 100);
      };
      tick();
      return;
    }
    const cut = mode.dropAfter ?? mode.stallAfter;
    if (cut !== undefined) {
      const first = mode.dropAfter !== undefined ? mode.dropAfter : mode.stallAfter!;
      const isDrop = mode.dropAfter !== undefined;
      mode = {}; // only the first attempt misbehaves
      res.write(body.subarray(0, first));
      if (isDrop) setTimeout(() => res.destroy(), 20);
      // A stall just never writes again; the client must give up on its own.
      return;
    }
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/build`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  mode = {};
  requests = [];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resumable-'));
});

const noWait = async () => {};

describe('downloadResumable', () => {
  it('downloads a whole file and leaves no part behind', async () => {
    const dest = path.join(dir, 'app.apk');
    await downloadResumable(base, dest, { sleep: noWait });
    expect(fs.readFileSync(dest).equals(FILE)).toBe(true);
    expect(fs.existsSync(`${dest}.part`)).toBe(false);
  });

  it('resumes from the bytes it has after the connection drops, instead of starting over', async () => {
    mode = { dropAfter: 100_000 };
    const dest = path.join(dir, 'app.apk');
    const retries: number[] = [];
    await downloadResumable(base, dest, { sleep: noWait, onRetry: (_n, _r, from) => retries.push(from) });
    expect(fs.readFileSync(dest).equals(FILE)).toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[1].range).toBe(`bytes=${retries[0]}-`);
    expect(retries[0]).toBeGreaterThan(0);
  });

  it('gives up on a stalled transfer after the stall window and resumes it', async () => {
    mode = { stallAfter: 50_000 };
    const dest = path.join(dir, 'app.apk');
    await downloadResumable(base, dest, { sleep: noWait, stallMs: 300 });
    expect(fs.readFileSync(dest).equals(FILE)).toBe(true);
    expect(requests[1].range).toMatch(/^bytes=\d+-$/);
  });

  it('does not count a slow but steady transfer as stalled, however long it takes overall', async () => {
    mode = { slowChunks: 8 };
    const dest = path.join(dir, 'app.apk');
    await downloadResumable(base, dest, { sleep: noWait, stallMs: 300 });
    expect(fs.readFileSync(dest).equals(FILE)).toBe(true);
    expect(requests).toHaveLength(1);
  });

  it('starts over cleanly when the server ignores the range', async () => {
    const dest = path.join(dir, 'app.apk');
    fs.writeFileSync(`${dest}.part`, FILE.subarray(0, 1000));
    mode = { ignoreRange: true };
    await downloadResumable(base, dest, { sleep: noWait });
    expect(fs.readFileSync(dest).equals(FILE)).toBe(true);
  });

  it('drops an unusable part on 416 and downloads again', async () => {
    const dest = path.join(dir, 'app.apk');
    fs.writeFileSync(`${dest}.part`, Buffer.alloc(FILE.length + 10));
    await downloadResumable(base, dest, { sleep: noWait });
    expect(fs.readFileSync(dest).equals(FILE)).toBe(true);
  });

  it('retries a 503 and succeeds; a 404 is final and not retried', async () => {
    mode = { status: 503, failTimes: 2 };
    const dest = path.join(dir, 'app.apk');
    await downloadResumable(base, dest, { sleep: noWait });
    expect(requests).toHaveLength(3);

    requests = [];
    mode = { status: 404 };
    const err = await downloadResumable(base, path.join(dir, 'b.apk'), { sleep: noWait }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DownloadError);
    expect((err as DownloadError).status).toBe(404);
    expect(requests).toHaveLength(1);
  });

  it('stops after the retry budget and keeps the part for the next attempt to resume', async () => {
    mode = { status: 503 };
    const dest = path.join(dir, 'app.apk');
    fs.writeFileSync(`${dest}.part`, FILE.subarray(0, 5000));
    await expect(downloadResumable(base, dest, { sleep: noWait, retries: 2 })).rejects.toBeInstanceOf(DownloadError);
    expect(requests).toHaveLength(3);
    expect(fs.existsSync(dest)).toBe(false);
    expect(fs.statSync(`${dest}.part`).size).toBe(5000);

    mode = {};
    await downloadResumable(base, dest, { sleep: noWait });
    expect(fs.readFileSync(dest).equals(FILE)).toBe(true);
    expect(requests.at(-1)?.range).toBe('bytes=5000-');
  });

  it('backs off between retries', async () => {
    mode = { status: 503, failTimes: 3 };
    const waits: number[] = [];
    await downloadResumable(base, path.join(dir, 'app.apk'), { sleep: async (ms) => void waits.push(ms) });
    expect(waits).toHaveLength(3);
    expect(waits[0]).toBeGreaterThanOrEqual(1000);
    expect(waits[1]).toBeGreaterThanOrEqual(2000);
    expect(waits[2]).toBeGreaterThanOrEqual(4000);
  });
});
