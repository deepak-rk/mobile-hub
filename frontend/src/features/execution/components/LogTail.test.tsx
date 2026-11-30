import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/services/api';
import { LogTail } from './LogTail';

describe('LogTail', () => {
  it('asks for the last lines and shows them without colour codes', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { lines: ['\u001b[32m✓ login\u001b[0m', 'step 2'] } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LogTail runId="r1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByLabelText('Latest log lines')).toHaveTextContent('✓ login step 2');
    expect(screen.getByLabelText('Latest log lines').textContent).not.toContain('[32m');
    expect(get).toHaveBeenCalledWith('/execution/r1/logs', { params: { tail: 3 } });
    get.mockRestore();
  });
});
