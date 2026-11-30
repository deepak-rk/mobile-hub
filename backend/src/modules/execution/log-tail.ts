import * as fs from 'fs';

/**
 * The last `lines` non-empty lines of a file, reading at most `maxBytes` from
 * its end: a run log is unbounded, and the list asks for a tail of every
 * running run every few seconds. A line cut by the read window is dropped
 * rather than shown half.
 */
export function tailLines(file: string, lines: number, maxBytes = 64 * 1024): string[] {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    let all = buf.toString('utf8').split(/\r?\n|\r/);
    if (start > 0) all = all.slice(1);
    return all.filter((l) => l.trim() !== '').slice(-lines);
  } finally {
    fs.closeSync(fd);
  }
}
