import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { resolvePresetDevice, useRunPresets, type RunPreset } from './useRunPresets';

const hub: { presets: Array<Record<string, unknown>>; failGet: boolean; failPut: boolean } = { presets: [], failGet: false, failPut: false };
vi.mock('@/services/api', () => ({
  api: {
    get: vi.fn(async () => {
      if (hub.failGet) throw new Error('offline');
      return { data: hub.presets };
    }),
    put: vi.fn(async (url: string, body: Record<string, unknown>) => {
      if (hub.failPut) throw new Error('forbidden');
      const name = decodeURIComponent(url.split('/').pop() ?? '');
      hub.presets = [...hub.presets.filter((p) => p.name !== name), { ...body, name, _id: name, updatedAt: new Date().toISOString() }];
      return { data: {} };
    }),
    delete: vi.fn(async (url: string) => {
      const name = decodeURIComponent(url.split('/').pop() ?? '');
      hub.presets = hub.presets.filter((p) => p.name !== name);
      return { data: undefined };
    }),
  },
}));

const KEY = 'mh_execution_presets';
const input = { name: 'nightly', project: 'demo', branch: 'main', suite: '@smoke', machineId: 'host-a', deviceUdid: 'emulator-5554', setupCmd: '', runCmd: '' };

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return createElement(QueryClientProvider, { client: qc }, children);
}

beforeEach(() => {
  hub.presets = [];
  hub.failGet = false;
  hub.failPut = false;
  localStorage.clear();
});

describe('useRunPresets (shared on the hub)', () => {
  it('saves to the hub, replaces under the same name, lists by name and deletes', async () => {
    const { result } = renderHook(() => useRunPresets(), { wrapper });
    act(() => result.current.savePreset(input));
    act(() => result.current.savePreset({ ...input, name: 'alpha' }));
    await waitFor(() => expect(result.current.presets.map((p) => p.name)).toEqual(['alpha', 'nightly']));
    act(() => result.current.savePreset({ ...input, suite: '@regression' }));
    await waitFor(() => expect(result.current.presets.find((p) => p.name === 'nightly')?.suite).toBe('@regression'));
    act(() => result.current.deletePreset('alpha'));
    await waitFor(() => expect(result.current.presets.map((p) => p.name)).toEqual(['nightly']));
  });

  it('uploads presets this browser saved before, once, then clears them locally', async () => {
    const legacy: RunPreset[] = [{ ...input, id: 'old', savedAt: '2026-01-01' }];
    localStorage.setItem(KEY, JSON.stringify(legacy));
    const { result } = renderHook(() => useRunPresets(), { wrapper });
    await waitFor(() => expect(hub.presets.map((p) => p.name)).toEqual(['nightly']));
    await waitFor(() => expect(localStorage.getItem(KEY)).toBeNull());
    expect(result.current.presets.map((p) => p.name)).toEqual(['nightly']);
  });

  it('keeps local presets, and shows them, when the hub cannot take them', async () => {
    hub.failPut = true;
    localStorage.setItem(KEY, JSON.stringify([{ ...input, id: 'old', savedAt: '2026-01-01' }]));
    const { result } = renderHook(() => useRunPresets(), { wrapper });
    await waitFor(() => expect(result.current.presets.map((p) => p.name)).toEqual(['nightly']));
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it('still shows local presets when the hub is unreachable', async () => {
    hub.failGet = true;
    localStorage.setItem(KEY, JSON.stringify([{ ...input, id: 'old', savedAt: '2026-01-01' }]));
    const { result } = renderHook(() => useRunPresets(), { wrapper });
    await waitFor(() => expect(result.current.presets.map((p) => p.name)).toEqual(['nightly']));
  });
});

describe('resolvePresetDevice', () => {
  const hostA = { machineId: 'host-a', udid: 'emulator-5554', name: 'A' };
  const hostB = { machineId: 'host-b', udid: 'emulator-5554', name: 'B' };
  const physical = { machineId: 'host-b', udid: 'R58N12345', name: 'Phone' };

  it('matches host + udid, not the same udid on another host', () => {
    expect(resolvePresetDevice({ machineId: 'host-b', deviceUdid: 'emulator-5554' }, [hostA, hostB])).toBe(hostB);
  });

  it('resolves nothing when the saved host no longer has that udid', () => {
    expect(resolvePresetDevice({ machineId: 'host-c', deviceUdid: 'emulator-5554' }, [hostA, hostB])).toBeUndefined();
  });

  it('resolves a legacy udid-only preset when exactly one device has that udid', () => {
    expect(resolvePresetDevice({ deviceUdid: 'R58N12345' }, [hostA, hostB, physical])).toBe(physical);
    expect(resolvePresetDevice({ machineId: '', deviceUdid: 'emulator-5554' }, [hostA])).toBe(hostA);
  });

  it('leaves a legacy udid-only preset unselected when the udid exists on more than one host', () => {
    expect(resolvePresetDevice({ deviceUdid: 'emulator-5554' }, [hostA, hostB])).toBeUndefined();
  });

  it('resolves nothing for a preset saved without a device', () => {
    expect(resolvePresetDevice({ machineId: '', deviceUdid: '' }, [hostA])).toBeUndefined();
  });
});

describe('legacy presets', () => {
  it('still load when saved before presets carried a machineId, and upload without one', async () => {
    const legacy: Record<string, unknown> = { ...input, id: 'old', savedAt: '2026-01-01T00:00:00.000Z' };
    delete legacy.machineId;
    localStorage.setItem(KEY, JSON.stringify([legacy]));
    const { result } = renderHook(() => useRunPresets(), { wrapper });
    await waitFor(() => expect(hub.presets).toHaveLength(1));
    expect(hub.presets[0].machineId).toBeNull();
    await waitFor(() => expect(result.current.presets).toHaveLength(1));
    expect(result.current.presets[0].machineId).toBeUndefined();
    expect(result.current.presets[0].deviceUdid).toBe('emulator-5554');
  });
});
