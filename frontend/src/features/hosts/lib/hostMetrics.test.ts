import { describe, it, expect } from 'vitest';
import { memoryUse, protocolState, versionState } from './hostMetrics';

const diag = { diskFreeBytes: null, diskTotalBytes: null, nodeVersion: null };

describe('memoryUse', () => {
  it('computes used percent from total and free', () => {
    expect(memoryUse({ ...diag, memTotalBytes: 8e9, memFreeBytes: 2e9 }).usedPercent).toBe(75);
  });
  it('is unknown, not 0 %, when either number is missing', () => {
    expect(memoryUse(diag).usedPercent).toBeNull();
    expect(memoryUse({ ...diag, memTotalBytes: 8e9, memFreeBytes: null }).usedPercent).toBeNull();
    expect(memoryUse({ ...diag, memTotalBytes: 0, memFreeBytes: 0 }).usedPercent).toBeNull();
  });
});

describe('protocolState', () => {
  it('compares agent and hub versions', () => {
    expect(protocolState(1, 1)).toBe('match');
    expect(protocolState(1, 2)).toBe('agent-older');
    expect(protocolState(3, 2)).toBe('agent-newer');
  });
  it('is unknown when either side did not report one', () => {
    expect(protocolState(null, 1)).toBe('unknown');
    expect(protocolState(undefined, 1)).toBe('unknown');
    expect(protocolState(1, undefined)).toBe('unknown');
  });
});

describe('versionState', () => {
  it('compares x.y.z numerically, not as text', () => {
    expect(versionState('0.1.0', '0.1.0')).toBe('match');
    expect(versionState('0.9.0', '0.10.0')).toBe('agent-older');
    expect(versionState('1.0.0', '0.10.3')).toBe('agent-newer');
    expect(versionState('v0.2.0', '0.2.0')).toBe('match');
  });
  it('is unknown when either side is missing or not a version', () => {
    expect(versionState(undefined, '0.1.0')).toBe('unknown');
    expect(versionState('0.1.0', undefined)).toBe('unknown');
    expect(versionState('unknown', '0.1.0')).toBe('unknown');
  });
});
