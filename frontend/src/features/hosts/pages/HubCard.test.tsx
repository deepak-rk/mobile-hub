import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HubCard } from './HostsPage';
import type { HubHost } from '../types';

const hub: HubHost = {
  machineId: 'hub-box',
  version: '0.1.0',
  protocolVersion: 1,
  os: 'linux',
  startedAt: new Date().toISOString(),
  diagnostics: {
    diskFreeBytes: 50e9,
    diskTotalBytes: 100e9,
    nodeVersion: 'v22.0.0',
    cpuPercent: 12,
    cpuCount: 8,
    memTotalBytes: 16e9,
    memFreeBytes: 4e9,
  },
  activity: { runs: 2 },
};

describe('HubCard', () => {
  it('shows the hub as a host: version, protocol, its runs and its load', () => {
    render(<HubCard hub={hub} />);
    expect(screen.getByText('Hub')).toBeInTheDocument();
    expect(screen.getByText('version 0.1.0')).toBeInTheDocument();
    expect(screen.getByText('protocol 1')).toBeInTheDocument();
    expect(screen.getByText('2 runs on the hub')).toBeInTheDocument();
    expect(screen.getByText(/CPU 12% of 8 cores/)).toBeInTheDocument();
    expect(screen.getByText('hub-box')).toBeInTheDocument();
  });
  it('shows no run chip when the hub is idle', () => {
    render(<HubCard hub={{ ...hub, activity: { runs: 0 } }} />);
    expect(screen.queryByText(/on the hub/)).not.toBeInTheDocument();
  });
});
