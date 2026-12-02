import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ScenarioList } from './ScenarioList';

const scenarios = [
  {
    id: 'h1',
    title: 'The app opens on the home screen',
    feature: 'App launch',
    status: 'passed',
    start: 1,
    durationMs: 1722,
    tags: ['@smoke'],
    description: null,
    parameters: [{ name: 'device', value: 'Pixel 3a' }],
    error: null,
    steps: [
      { name: 'isElementDisplayed', status: 'passed', durationMs: 139, error: null, images: [], steps: [] },
      { name: 'Given the app is launched', status: 'passed', durationMs: 335, error: null, images: [], steps: [
        { name: 'findElement', status: 'passed', durationMs: 212, error: null, images: [], steps: [] },
      ] },
    ],
    images: [],
    retries: 0,
    mergedExamples: 0,
  },
  {
    id: 'h2',
    title: 'Signs in',
    feature: 'Login',
    status: 'failed',
    start: 2,
    durationMs: 3000,
    tags: [],
    description: null,
    parameters: [],
    error: { message: 'Element not found', trace: 'at step' },
    steps: [
      { name: 'When I sign in', status: 'failed', durationMs: 2500, error: 'Element not found', images: ['0a1b-attachment.png'], steps: [] },
    ],
    images: [],
    retries: 1,
    mergedExamples: 3,
  },
];

vi.mock('@/services/api', () => ({ api: { get: vi.fn(async () => ({ data: scenarios })) } }));

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('ScenarioList', () => {
  it('lists every scenario, opens the failed one at its failing step, and filters', async () => {
    wrap(<ScenarioList runId="r1" live={false} attachmentUrl={(f) => `/att/${f}`} />);
    const failed = (await screen.findByText('Signs in')).closest('details') as HTMLDetailsElement;
    const passed = screen.getByText('The app opens on the home screen').closest('details') as HTMLDetailsElement;
    expect(failed.open).toBe(true);
    expect(passed.open).toBe(false);
    expect(within(failed).getByText('retried 1×')).toBeInTheDocument();
    expect(within(failed).getByText('3 example rows merged')).toBeInTheDocument();
    expect(within(failed).getByText(/ran 3 example rows under one name/)).toBeInTheDocument();
    expect(within(passed).queryByText(/example rows merged/)).toBeNull();
    expect(within(failed).getAllByText('Element not found').length).toBeGreaterThan(0);
    expect(within(failed).getByRole('img', { name: 'Screenshot from When I sign in' })).toHaveAttribute('src', '/att/0a1b-attachment.png');
    // Gherkin keyword set apart from the step text
    expect(within(failed).getByText('When').tagName).toBe('STRONG');
    expect(within(passed).getByText('1 command')).toBeInTheDocument();
    // a hook's command before the first Gherkin step is folded away as setup
    expect(within(passed).getByText('Setup: 1 command')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Failed/ }));
    expect(screen.queryByText('The app opens on the home screen')).toBeNull();
    expect(screen.getByText('Signs in')).toBeInTheDocument();
    // no skipped scenarios: no Skipped filter
    expect(screen.queryByRole('button', { name: /Skipped/ })).toBeNull();
  });
});
