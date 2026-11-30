import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { assertZipFits, filesUnder, zipStream, ZipTooLargeError } from './zip';

/** Reads an archive back through its central directory, checking each file's CRC. */
function unzip(buf: Buffer): Map<string, Buffer> {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const crc = buf.readUInt32LE(at + 16);
    const csize = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = zlib.inflateRawSync(buf.subarray(dataAt, dataAt + csize));
    expect(data.length).toBe(size);
    expect(zlib.crc32(data) >>> 0).toBe(crc);
    out.set(name, data);
    at += 46 + nameLen;
  }
  return out;
}

async function collect(s: NodeJS.ReadableStream): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const c of s) parts.push(c as Buffer);
  return Buffer.concat(parts);
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('zipStream', () => {
  it('writes an archive whose files read back byte for byte, nested names included', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-'));
    dirs.push(dir);
    fs.mkdirSync(path.join(dir, 'frames'));
    fs.writeFileSync(path.join(dir, 'run.log'), 'line\n'.repeat(5000));
    fs.writeFileSync(path.join(dir, 'frames', '1.png'), Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256)));
    fs.writeFileSync(path.join(dir, 'empty.txt'), '');
    fs.writeFileSync(path.join(dir, 'ünï.txt'), 'utf8 name');

    const entries = filesUnder(dir, 'run/');
    expect(entries.map((e) => e.name)).toEqual(['run/empty.txt', 'run/frames/1.png', 'run/run.log', 'run/ünï.txt']);
    const files = unzip(await collect(zipStream(entries)));
    expect(files.get('run/run.log')?.toString()).toBe('line\n'.repeat(5000));
    expect(files.get('run/frames/1.png')?.equals(fs.readFileSync(path.join(dir, 'frames', '1.png')))).toBe(true);
    expect(files.get('run/empty.txt')?.length).toBe(0);
    expect(files.get('run/ünï.txt')?.toString()).toBe('utf8 name');
  });

  it('an empty list is a valid empty archive; a missing folder lists nothing', async () => {
    expect(unzip(await collect(zipStream([]))).size).toBe(0);
    expect(filesUnder(path.join(os.tmpdir(), 'no-such-dir-zip-test'))).toEqual([]);
  });

  it('refuses more files than a plain ZIP holds', () => {
    const many = Array.from({ length: 70_000 }, (_, i) => ({ name: String(i), file: 'x' }));
    expect(() => assertZipFits(many)).toThrow(ZipTooLargeError);
  });
});
