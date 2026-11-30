import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ToolchainTable } from './ToolchainTable';
import { commonVersion } from '../lib/toolchain';
import type { Host } from '../types';

const host = (
  id: string,
  adb: string | null,
  drivers: Array<{ name: string; version: string | null }> = [],
): Host =>
  ({
    _id: id,
    hostname: `host-${id}`,
    toolchain: {
      adb,
      emulator: null,
      appium: '2.11.2',
      drivers,
      xcode: null,
      iosRuntimes: [],
      collectedAt: '2026-11-30T00:00:00Z',
    },
  }) as unknown as Host;

describe('ToolchainTable', () => {
  it('picks the version most hosts run', () => {
    expect(commonVersion(['1', '2', '2', null])).toBe('2');
    expect(commonVersion([null, null])).toBeNull();
  });

  it('marks the host that differs from the fleet, and drops columns nobody has', () => {
    render(
      <ToolchainTable
        hosts={[
          host('a', '1.0.41', [{ name: 'uiautomator2', version: '4.2.9' }]),
          host('b', '1.0.41'),
          host('c', '1.0.39'),
        ]}
      />,
    );
    expect(screen.getByText('1/3 hosts differ from the fleet')).toBeInTheDocument();
    expect(screen.getByText('1.0.39 ≠')).toHaveAttribute('title', 'most hosts run 1.0.41');
    expect(screen.getByRole('columnheader', { name: 'uiautomator2' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Xcode' })).toBeNull();
  });

  it('stays hidden until two hosts report a toolchain', () => {
    const { container } = render(<ToolchainTable hosts={[host('a', '1')]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
