import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RunFilterBar } from './RunFilterBar';

const base = { project: '', onProjectChange: vi.fn(), device: null, onClearDevice: vi.fn(), suite: '', onClearSuite: vi.fn() };

describe('RunFilterBar variant filter', () => {
  it('offers every declared variant and reports the choice', async () => {
    const onVariantChange = vi.fn();
    render(<RunFilterBar {...base} variant="" variants={['eu', 'us']} onVariantChange={onVariantChange} />);
    const select = screen.getByLabelText('Variant');
    expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual(['All variants', 'eu', 'us']);
    await userEvent.selectOptions(select, 'us');
    expect(onVariantChange).toHaveBeenCalledWith('us');
  });

  it('is hidden when no project declares variants', () => {
    render(<RunFilterBar {...base} variants={[]} onVariantChange={vi.fn()} />);
    expect(screen.queryByLabelText('Variant')).not.toBeInTheDocument();
  });
});
