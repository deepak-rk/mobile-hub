import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { DeviceTable } from './DeviceTable';
import type { Device } from '../types';
import type { DeviceOverview } from '../lib/overview';

const dev = (over: Partial<Device>): Device =>
  ({
    _id: over.udid ?? 'x',
    udid: 'emulator-5554',
    machineId: 'host-a',
    platform: 'android',
    name: 'Pixel',
    osVersion: '14',
    model: 'sdk_gphone64_x86_64',
    connectionType: 'emulator',
    status: 'idle',
    lock: null,
    isLocallyReachable: true,
    lastSeenAt: new Date().toISOString(),
    ...over,
  }) as Device;

function names() {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('link')[0].textContent);
}

describe('DeviceTable', () => {
  it('sorts by status order then name by default', () => {
    const devices = [
      dev({ udid: 'a', name: 'Zed', status: 'offline' }),
      dev({ udid: 'b', name: 'Busy', status: 'in-use' }),
      dev({ udid: 'c', name: 'Beta', status: 'idle' }),
      dev({ udid: 'd', name: 'Alpha', status: 'idle' }),
    ];
    render(<MemoryRouter><DeviceTable devices={devices} overviewByKey={new Map()} staleHosts={new Set()} /></MemoryRouter>);
    expect(names()).toEqual(['Alpha', 'Beta', 'Busy', 'Zed']);
  });

  it('keeps the card detail: builds, run health, claim, health, Appium, stale host; unknown reads as a dash', () => {
    const d = dev({
      lock: { heldBy: 'u1', sessionId: 's', acquiredAt: new Date().toISOString(), reason: 'execution:6b0be819eb09872537e75737' },
      status: 'in-use',
      appiumHealth: { ok: true, latencyMs: 81, checkedAt: new Date().toISOString() },
      health: { batteryPercent: 12, charging: false, temperatureC: 30, storageFreeBytes: 5e9, storageTotalBytes: 6e9, bootCompleted: true, screenOn: true, collectedAt: new Date().toISOString() },
    });
    const overview: DeviceOverview = {
      machineId: 'host-a',
      udid: 'emulator-5554',
      runHealth: [{ runId: 'r1', status: 'failed', at: new Date().toISOString() }],
      installed: [
        { buildId: 'b1', project: 'app', platform: 'android', version: '1.1', installedAt: null },
        { buildId: 'b2', project: 'two', platform: 'android', version: null, installedAt: null },
        { buildId: 'b3', project: 'three', platform: 'android', version: null, installedAt: null },
      ],
    };
    render(
      <MemoryRouter>
        <DeviceTable devices={[d, dev({ udid: 'other', name: 'Bare', machineId: 'host-b' })]} overviewByKey={new Map([['host-a/emulator-5554', overview]])} staleHosts={new Set(['host-b'])} />
      </MemoryRouter>,
    );
    expect(screen.getByText('app 1.1')).toBeInTheDocument();
    expect(screen.getByText('+1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'run e75737' })).toHaveAttribute('href', '/execution/6b0be819eb09872537e75737');
    expect(screen.getByText('battery low')).toBeInTheDocument();
    expect(screen.getByText('81 ms')).toBeInTheDocument();
    expect(screen.getByText('· stale', { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('offers selection for multi-view, never for an offline device', async () => {
    const onToggle = vi.fn();
    render(
      <MemoryRouter>
        <DeviceTable
          devices={[dev({ udid: 'on', name: 'On' }), dev({ udid: 'off', name: 'Off', status: 'offline' })]}
          overviewByKey={new Map()}
          staleHosts={new Set()}
          selection={{ selected: [], full: false, onToggle }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('checkbox', { name: 'Select Off for multi-view' })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select On for multi-view' }));
    expect(onToggle).toHaveBeenCalledWith('host-a/on');
  });
});
