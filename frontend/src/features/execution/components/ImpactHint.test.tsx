import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/services/api';
import { ImpactHint } from './ImpactHint';

function renderHint(props: Partial<Parameters<typeof ImpactHint>[0]> = {}) {
  const onPick = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImpactHint project="shop" branch="feature/x" defaultBranch="main" suiteIds={['test/features/a.feature']} onPick={onPick} {...props} />
    </QueryClientProvider>,
  );
  return onPick;
}

describe('ImpactHint', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists the changed tests, makes a known suite one click, and warns when shared code changed', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: { base: 'main', branch: 'feature/x', changed: ['test/features/a.feature', 'test/features/new.feature', 'test/steps/s.ts'], specs: ['test/features/a.feature', 'test/features/new.feature'], support: ['test/steps/s.ts'], fullSuiteAdvised: true },
    });
    const onPick = renderHint();
    expect(await screen.findByText(/Changed since main: 2 test files, 1 other code file/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'test/features/a.feature' }));
    expect(onPick).toHaveBeenCalledWith('test/features/a.feature');
    expect(screen.queryByRole('button', { name: 'test/features/new.feature' })).toBeNull();
    expect(screen.getByText(/run the full suite/)).toBeInTheDocument();
  });

  it('asks nothing on the default branch', () => {
    const get = vi.spyOn(api, 'get');
    renderHint({ branch: 'main' });
    expect(get).not.toHaveBeenCalled();
  });
});
