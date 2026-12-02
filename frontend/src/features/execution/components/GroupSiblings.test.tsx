import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GroupSiblings } from './GroupSiblings';
import { RunFilterBar } from './RunFilterBar';
import { isVariantGroup } from '../api/execution.api';

const get = vi.fn(async (_url: string, _config?: unknown) => ({
  data: [
    { _id: 'r2', variant: 'us', status: 'running' },
    { _id: 'r1', variant: 'eu', status: 'passed' },
  ],
}));
vi.mock('@/services/api', () => ({ api: { get: (url: string, config?: unknown) => get(url, config) } }));

describe('GroupSiblings', () => {
  it('lists the runs of the group by variant, linking the others, asking only for that group', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <GroupSiblings groupId="g1" currentId="r1" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('eu (this run)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'us' })).toHaveAttribute('href', '/execution/r2');
    expect(get).toHaveBeenCalledWith('/execution', { params: { group: 'g1' } });
  });
});

describe('group filter and trigger answer', () => {
  it('shows the group being viewed and clears it', async () => {
    const onClearGroup = vi.fn();
    render(
      <RunFilterBar project="" onProjectChange={vi.fn()} device={null} onClearDevice={vi.fn()} suite="" onClearSuite={vi.fn()} group="g1" onClearGroup={onClearGroup} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Show all runs' }));
    expect(onClearGroup).toHaveBeenCalled();
  });

  it('tells a group answer from a single run', () => {
    expect(isVariantGroup({ groupId: 'g', runs: [], failed: [] })).toBe(true);
    expect(isVariantGroup({ _id: 'r' } as never)).toBe(false);
  });
});
