import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Device } from '../types';

const state: { data?: unknown; error?: unknown; isPending: boolean; mutate: ReturnType<typeof vi.fn> } = { isPending: false, mutate: vi.fn() };
vi.mock('../api/devices.api', () => ({ useDeviceAction: () => state }));

import { InstalledOnDevice } from './InstalledOnDevice';
import { parsePackages } from '../lib/packages';

const device = { udid: 'emulator-5554', machineId: 'host-a', name: 'Pixel' } as Device;

describe('InstalledOnDevice', () => {
  it('asks the device with a read-only action', async () => {
    state.data = undefined;
    render(<InstalledOnDevice device={device} />);
    await userEvent.click(screen.getByRole('button', { name: 'Check installed apps' }));
    expect(state.mutate).toHaveBeenCalledWith({ kind: 'list_packages' });
  });

  it('lists what the device reported', () => {
    state.data = { status: 'succeeded', output: JSON.stringify([{ packageName: 'com.example.app', versionCode: '42' }]), action: { kind: 'list_packages' } };
    render(<InstalledOnDevice device={device} />);
    expect(screen.getByText('com.example.app')).toBeInTheDocument();
    expect(screen.getByText('v42')).toBeInTheDocument();
  });

  it('says unknown, not empty, when the device could not be asked', () => {
    state.data = { status: 'failed', output: null, error: 'device offline', action: { kind: 'list_packages' } };
    render(<InstalledOnDevice device={device} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Unknown: the device could not be asked (device offline).');
    expect(screen.queryByText(/no apps installed/)).not.toBeInTheDocument();
  });

  it('reads anything that is not the expected list as unknown', () => {
    expect(parsePackages('not json')).toBeNull();
    expect(parsePackages('{"a":1}')).toBeNull();
    expect(parsePackages('[]')).toEqual([]);
  });
});
