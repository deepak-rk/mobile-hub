import * as fs from 'fs';

/**
 * Downloads a build artifact so that a dropped connection or a stalled
 * transfer costs a retry, not the whole file:
 *
 *  - bytes go to `<dest>.part`; a retry asks for the rest with
 *    `Range: bytes=<have>-` and appends. A server that ignores the range
 *    (200 instead of 206) restarts the file from zero; 416 means the part is
 *    unusable, so it is dropped and the download restarts.
 *  - a transfer with no bytes for `stallMs` is aborted and retried; there is
 *    no fixed total timeout, which used to kill large builds on slow links.
 *  - retries back off (1 s, 2 s, 4 s ... plus jitter) on network errors,
 *    stalls, 5xx, 408 and 429. Other 4xx answers are final.
 *  - the file is only renamed into place once its size equals the total the
 *    server declared; an empty or short result is an error, never a build.
 *  - a part left after the last retry is kept, so the next attempt (or the
 *    next agent start) resumes it.
 */
export class DownloadError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retriable: boolean,
  ) {
    super(message);
  }
}

export interface ResumableDownloadOptions {
  headers?: Record<string, string>;
  onProgress?: (downloadedBytes: number, totalBytes: number | null) => void;
  /** Attempts after the first. Default 5. */
  retries?: number;
  /** Abort a transfer that delivers no bytes for this long. Default 60 s. */
  stallMs?: number;
  /** Hard cap on the whole download, retries included. Default 2 h. */
  maxTotalMs?: number;
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Told about each retry (the agent logs it). */
  onRetry?: (attempt: number, reason: string, resumeFrom: number) => void;
}

const RETRIABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

function partSize(partPath: string): number {
  try {
    return fs.statSync(partPath).size;
  } catch {
    return 0;
  }
}

/** Total size from `Content-Range: bytes a-b/total`, or offset + Content-Length. */
function totalFrom(res: Response, offset: number): number | null {
  const range = res.headers.get('content-range');
  const m = range ? /\/(\d+)\s*$/.exec(range) : null;
  if (m) return Number(m[1]);
  const len = res.headers.get('content-length');
  return len !== null && Number.isFinite(Number(len)) ? offset + Number(len) : null;
}

async function attempt(url: string, partPath: string, opts: Required<Pick<ResumableDownloadOptions, 'stallMs'>> & ResumableDownloadOptions) {
  const have = partSize(partPath);
  const controller = new AbortController();
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, opts.stallMs);
  };
  arm();
  try {
    const res = await (opts.fetchFn ?? fetch)(url, {
      headers: { ...(opts.headers ?? {}), ...(have > 0 ? { Range: `bytes=${have}-` } : {}) },
      signal: controller.signal,
    });
    if (res.status === 416) {
      // The part is longer than the file, or the file changed: start over.
      await fs.promises.rm(partPath, { force: true });
      throw new DownloadError('Server refused the resume range; restarting the download.', 416, true);
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      throw new DownloadError(`${res.status} ${text || res.statusText}`.trim(), res.status, RETRIABLE_STATUS.has(res.status));
    }
    const resumed = res.status === 206 && have > 0;
    const offset = resumed ? have : 0;
    const total = totalFrom(res, offset);
    const out = fs.createWriteStream(partPath, { flags: resumed ? 'a' : 'w' });
    let written = offset;
    try {
      const reader = (res.body as ReadableStream<Uint8Array>).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        arm();
        written += value.byteLength;
        if (!out.write(value)) await new Promise<void>((resolve) => out.once('drain', resolve));
        opts.onProgress?.(written, total);
      }
    } finally {
      await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
    }
    return { written, total };
  } catch (err) {
    if (err instanceof DownloadError) throw err;
    if (stalled) throw new DownloadError(`No data for ${opts.stallMs / 1000} s; the transfer stalled.`, null, true);
    throw new DownloadError(err instanceof Error ? err.message : String(err), null, true);
  } finally {
    clearTimeout(timer);
  }
}

export async function downloadResumable(url: string, destPath: string, options: ResumableDownloadOptions = {}): Promise<void> {
  const retries = options.retries ?? 5;
  const stallMs = options.stallMs ?? 60_000;
  const maxTotalMs = options.maxTotalMs ?? 2 * 60 * 60_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const partPath = `${destPath}.part`;
  const started = Date.now();

  for (let n = 0; ; n++) {
    try {
      const { written, total } = await attempt(url, partPath, { ...options, stallMs });
      if (written === 0) {
        await fs.promises.rm(partPath, { force: true });
        throw new DownloadError('Download produced an empty file.', null, false);
      }
      if (total !== null && written !== total) {
        if (written < total) throw new DownloadError(`Connection closed at ${written} of ${total} bytes.`, null, true);
        await fs.promises.rm(partPath, { force: true });
        throw new DownloadError(`Got ${written} bytes but the server declared ${total}.`, null, false);
      }
      await fs.promises.rename(partPath, destPath);
      return;
    } catch (err) {
      const e = err instanceof DownloadError ? err : new DownloadError(String(err), null, false);
      if (!e.retriable || n >= retries || Date.now() - started > maxTotalMs) throw e;
      const delay = Math.min(30_000, 1000 * 2 ** n) + Math.floor(Math.random() * 250);
      options.onRetry?.(n + 1, e.message, partSize(partPath));
      await sleep(delay);
    }
  }
}
