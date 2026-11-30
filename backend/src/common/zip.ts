import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import * as zlib from 'zlib';

/**
 * A streaming ZIP writer: files on disk in, a ZIP byte stream out, nothing
 * buffered whole. Written here rather than pulled in as a dependency (the
 * usual archiver package brings its own audit findings), and small because it
 * needs only the plain format: deflate, data descriptors after each file (so
 * nothing is read twice), UTF-8 names. No ZIP64, so the total is refused up
 * front past 4 GiB or 65 535 files rather than written corrupt.
 */
export interface ZipEntry {
  /** Name inside the archive, with `/` separators. */
  name: string;
  /** File on disk. */
  file: string;
}

const LIMIT = 0xffffffff;
const MAX_ENTRIES = 0xffff;
const FLAGS = 0x0808; // bit 3: sizes in a data descriptor; bit 11: UTF-8 names.

function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export class ZipTooLargeError extends Error {}

/** Every file under `dir`, named relative to it (with `prefix`), sorted. Missing dir: none. */
export function filesUnder(dir: string, prefix = ''): ZipEntry[] {
  if (!fs.existsSync(dir)) return [];
  const out: ZipEntry[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const e of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const a = path.join(abs, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(a, r);
      else if (e.isFile()) out.push({ name: prefix + r, file: a });
    }
  };
  walk(dir, '');
  return out;
}

/** Throws ZipTooLargeError when the entries cannot fit a plain (non-ZIP64) archive. */
export function assertZipFits(entries: ZipEntry[]): void {
  if (entries.length > MAX_ENTRIES) throw new ZipTooLargeError(`${entries.length} files is more than a ZIP can hold here`);
  const total = entries.reduce((n, e) => n + fs.statSync(e.file).size, 0);
  if (total >= LIMIT) throw new ZipTooLargeError('These files are larger than 4 GiB together');
}

export function zipStream(entries: ZipEntry[]): Readable {
  async function* generate(): AsyncGenerator<Buffer> {
    const central: Buffer[] = [];
    let offset = 0;
    for (const entry of entries) {
      const name = Buffer.from(entry.name, 'utf8');
      const { time, date } = dosTime(fs.statSync(entry.file).mtime);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(FLAGS, 6);
      local.writeUInt16LE(8, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      // crc and sizes (14..25) stay 0: they follow in the data descriptor.
      local.writeUInt16LE(name.length, 26);
      yield local;
      yield name;

      let crc = 0;
      let size = 0;
      let compressed = 0;
      const input = fs.createReadStream(entry.file);
      const deflate = zlib.createDeflateRaw();
      input.on('data', (chunk) => {
        const b = chunk as Buffer;
        crc = zlib.crc32(b, crc);
        size += b.length;
      });
      input.on('error', (err) => deflate.destroy(err));
      input.pipe(deflate);
      for await (const out of deflate) {
        compressed += (out as Buffer).length;
        yield out as Buffer;
      }

      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(crc >>> 0, 4);
      descriptor.writeUInt32LE(compressed, 8);
      descriptor.writeUInt32LE(size, 12);
      yield descriptor;

      const record = Buffer.alloc(46);
      record.writeUInt32LE(0x02014b50, 0);
      record.writeUInt16LE(20, 4);
      record.writeUInt16LE(20, 6);
      record.writeUInt16LE(FLAGS, 8);
      record.writeUInt16LE(8, 10);
      record.writeUInt16LE(time, 12);
      record.writeUInt16LE(date, 14);
      record.writeUInt32LE(crc >>> 0, 16);
      record.writeUInt32LE(compressed, 20);
      record.writeUInt32LE(size, 24);
      record.writeUInt16LE(name.length, 28);
      record.writeUInt32LE(offset, 42);
      central.push(record, name);
      offset += 30 + name.length + compressed + 16;
      if (offset >= LIMIT) throw new ZipTooLargeError('The archive grew past 4 GiB');
    }
    const cd = Buffer.concat(central);
    yield cd;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cd.length, 12);
    end.writeUInt32LE(offset, 16);
    yield end;
  }
  return Readable.from(generate());
}
