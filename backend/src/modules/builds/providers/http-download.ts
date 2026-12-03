import * as fs from 'fs';
import * as path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import type { BuildFetchProgress } from '../build-provider';

export const FETCH_TIMEOUT_MS = 60_000;

/**
 * Streams an HTTP response body to `destPath`, reporting progress. Shared by
 * every provider that ends in "GET these bytes": the URL, Nexus, S3 and
 * webhook sources differ only in how they find and authorise the request.
 */
export async function downloadToFile(
  url: string,
  headers: Record<string, string>,
  destPath: string,
  onProgress?: BuildFetchProgress,
): Promise<{ sizeBytes: number; sourceTimestamp: Date | null }> {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const res = await globalThis.fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to fetch build artifact: ${res.status} ${res.statusText}`);
  }
  const header = res.headers.get('content-length');
  const totalBytes = header ? Number(header) : null;
  // Best-effort: an absent or unparseable Last-Modified must not fail a fetch
  // whose real job, getting the bytes, succeeded.
  const lastModified = res.headers.get('last-modified');
  const sourceTimestamp = lastModified && !Number.isNaN(Date.parse(lastModified)) ? new Date(lastModified) : null;
  let downloadedBytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      downloadedBytes += chunk.length;
      onProgress?.(downloadedBytes, Number.isFinite(totalBytes) ? totalBytes : null);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(destPath));
  return { sizeBytes: fs.statSync(destPath).size, sourceTimestamp };
}

/** A JSON GET with a timeout and a readable error. */
export async function getJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const res = await globalThis.fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}
