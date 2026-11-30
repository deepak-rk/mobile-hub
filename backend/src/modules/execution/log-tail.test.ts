import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { tailLines } from './log-tail';

describe('tailLines', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mh-tail-')), 'run.log');

  it('returns the last non-empty lines', () => {
    fs.writeFileSync(file, 'one\r\ntwo\n\nthree\nfour\n');
    expect(tailLines(file, 2)).toEqual(['three', 'four']);
    expect(tailLines(file, 10)).toEqual(['one', 'two', 'three', 'four']);
  });

  it('reads only the end of a big file and drops the line the window cut', () => {
    fs.writeFileSync(file, 'x'.repeat(100) + '\nfirst-whole\nlast\n');
    // The last 20 bytes are "xx", "first-whole", "last" (newline-separated): the cut "xx" is dropped.
    expect(tailLines(file, 5, 20)).toEqual(['first-whole', 'last']);
    // The last 15 start inside "first-whole", so only "last" is whole.
    expect(tailLines(file, 5, 15)).toEqual(['last']);
  });
});
