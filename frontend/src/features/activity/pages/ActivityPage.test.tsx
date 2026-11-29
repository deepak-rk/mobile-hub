import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ActivityItem } from '../types';

const mutate = vi.fn();
let items: ActivityItem[] = [];
let seenAt: string | null = null;

vi.mock('../api/activity.api', () => ({
  useActivity: () => ({ data: items, isPending: false, error: null, refetch: vi.fn() }),
  useUnreadActivity: () => ({ data: { count: 1, seenAt } }),
  useMarkActivitySeen: () => ({ mutate, isPending: false }),
}));

import { ActivityPage } from './ActivityPage';

const item = (over: Partial<ActivityItem>): ActivityItem => ({
  _id: Math.random().toString(),
  kind: 'run_failed',
  severity: 'error',
  notify: true,
  title: 'Run failed: demo · smoke',
  detail: 'main on emulator-5554',
  link: '/execution/r1',
  machineId: 'host-a',
  deviceUdid: 'emulator-5554',
  actor: null,
  at: '2026-11-29T10:00:00.000Z',
  ...over,
});

describe('ActivityPage', () => {
  beforeEach(() => mutate.mockReset());

  it('lists events with a link to their subject and marks newer notifications as new', () => {
    seenAt = '2026-11-29T09:00:00.000Z';
    items = [item({}), item({ kind: 'device_locked', severity: 'info', notify: false, title: 'Pixel locked', link: '/devices', at: '2026-11-29T09:30:00.000Z' })];
    render(<MemoryRouter><ActivityPage /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Run failed: demo · smoke' })).toHaveAttribute('href', '/execution/r1');
    expect(screen.getAllByText('new')).toHaveLength(1);
    expect(mutate).toHaveBeenCalledWith('2026-11-29T10:00:00.000Z');
  });

  it('does not move the seen mark when nothing newer is shown', () => {
    seenAt = '2026-11-29T10:00:00.000Z';
    items = [item({})];
    render(<MemoryRouter><ActivityPage /></MemoryRouter>);
    expect(mutate).not.toHaveBeenCalled();
  });
});
