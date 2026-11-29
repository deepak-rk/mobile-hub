import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Schedule } from '../types';

const mutate = vi.fn();
const schedules: Schedule[] = [
  {
    _id: 's1',
    name: 'nightly',
    enabled: true,
    createdBy: 'u1',
    target: { machineId: 'host-a', deviceUdid: 'emulator-5554', project: 'demo', branch: 'main', variant: null, suite: 'smoke', buildId: null },
    cadence: { kind: 'weekly', days: [1, 2, 3, 4, 5], at: '02:00', timeZone: 'UTC' },
    nextRunAt: new Date(Date.now() + 3_600_000).toISOString(),
    lastFiredAt: null,
    lastRunId: 'run-7',
    lastOutcome: { at: new Date().toISOString(), result: 'skipped', message: 'An identical run is already queued' },
    prewarm: null,
  },
];

vi.mock('../api/schedules.api', () => ({
  useSchedules: () => ({ data: schedules, isPending: false, error: null, refetch: vi.fn() }),
  useUpdateSchedule: () => ({ mutate, isPending: false, error: null }),
  useDeleteSchedule: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));
vi.mock('@/features/auth/useAuth', () => ({ useAuth: () => ({ can: () => true }) }));

import { SchedulesPanel } from './SchedulesPage';

describe('SchedulesPanel', () => {
  beforeEach(() => mutate.mockReset());

  it('lists a schedule with its cadence, last outcome and the reason it skipped', () => {
    render(<MemoryRouter><SchedulesPanel /></MemoryRouter>);
    expect(screen.getByText('nightly')).toBeInTheDocument();
    expect(screen.getByText('Weekdays at 02:00 (UTC)')).toBeInTheDocument();
    expect(screen.getByText(/skipped/)).toBeInTheDocument();
    expect(screen.getByText(/An identical run is already queued/)).toBeInTheDocument();
    expect(screen.getByText('No build')).toBeInTheDocument();
  });

  it('pauses a schedule through the edit route, sending only the enabled flag', () => {
    render(<MemoryRouter><SchedulesPanel /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(mutate).toHaveBeenCalledWith({ id: 's1', patch: { enabled: false } });
  });
});
