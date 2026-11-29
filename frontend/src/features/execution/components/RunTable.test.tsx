import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { RunTable } from './RunTable';
import type { ExecutionRun } from '../types';

const run = (id: string) =>
  ({
    _id: id,
    status: 'failed',
    project: 'p',
    suite: '@smoke',
    branch: 'main',
    deviceUdid: 'emulator-5554',
    startedAt: null,
    endedAt: null,
    createdAt: new Date().toISOString(),
    queuePosition: null,
  }) as unknown as ExecutionRun;

describe('RunTable selection', () => {
  it('has no checkboxes without a selection', () => {
    render(<RunTable runs={[run('a')]} />, { wrapper: MemoryRouter });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('toggles one run, and all runs from the header', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const onToggleAll = vi.fn();
    render(<RunTable runs={[run('a'), run('b')]} selection={{ selected: new Set(['a']), onToggle, onToggleAll }} />, {
      wrapper: MemoryRouter,
    });

    expect(screen.getByRole('checkbox', { name: 'Select run a' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Select run b' }));
    expect(onToggle).toHaveBeenCalledWith('b');
    await user.click(screen.getByRole('checkbox', { name: 'Select all runs' }));
    expect(onToggleAll).toHaveBeenCalledWith(['a', 'b'], true);
  });
});

describe('RunTable columns', () => {
  it('shows the short id, the failure reason, the result bar and the source', () => {
    const r = {
      ...run('6b0be819eb09872537e75737'),
      errorClass: 'test_assertion',
      stages: [{ name: 'execute', status: 'error', error: '1 test failed' }],
      testSummary: { total: 4, passed: 3, failed: 1, broken: 0, skipped: 0 },
      source: 'schedule',
    } as unknown as ExecutionRun;
    render(<RunTable runs={[r]} />, { wrapper: MemoryRouter });
    expect(screen.getByRole('link', { name: 'e75737' })).toHaveAttribute('href', '/execution/6b0be819eb09872537e75737');
    expect(screen.getByText('test assertion: 1 test failed')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '4 tests: 3 passed, 1 failed' })).toBeInTheDocument();
    expect(screen.getByText('3/4')).toBeInTheDocument();
    expect(screen.getByText('schedule')).toBeInTheDocument();
  });
});
