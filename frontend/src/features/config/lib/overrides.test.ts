import { describe, it, expect, beforeEach } from 'vitest';
import { applyOverrides, parseOverrideParam, readOverrides, writeOverrides } from './overrides';

describe('feature overrides', () => {
  beforeEach(() => localStorage.clear());

  it('parses on/off per known module and ignores the rest', () => {
    expect(parseOverrideParam('analytics:off, Builds:ON,nope:off,streaming:maybe')).toEqual({ analytics: false, builds: true });
    expect(parseOverrideParam('')).toEqual({});
  });

  it('round-trips through storage, and an empty set clears it', () => {
    writeOverrides({ analytics: false });
    expect(readOverrides()).toEqual({ analytics: false });
    writeOverrides({});
    expect(readOverrides()).toEqual({});
  });

  it('lays overrides over the server toggles', () => {
    const server = { builds: true, execution: true, analytics: true, streaming: false };
    expect(applyOverrides(server, { analytics: false, streaming: true })).toEqual({ builds: true, execution: true, analytics: false, streaming: true });
  });
});
