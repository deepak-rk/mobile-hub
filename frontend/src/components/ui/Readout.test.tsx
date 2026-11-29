import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Readout } from './Readout';

describe('Readout', () => {
  it('pairs each figure with its label, and shows an unknown value as a dash', () => {
    render(<Readout items={[{ value: 18, of: '/24', label: 'reachable' }, { value: null, label: 'median claim' }]} />);
    expect(screen.getByText('reachable').nextSibling?.textContent ?? screen.getByText('reachable').parentElement?.textContent).toContain('18');
    expect(screen.getByText('/24')).toBeInTheDocument();
    expect(screen.getByText('median claim').parentElement?.textContent).toContain('—');
  });

  it('colours a figure only when it is not zero', () => {
    render(<Readout items={[{ value: 0, label: 'stale', tone: 'bad' }, { value: 2, label: 'failed', tone: 'bad' }]} />);
    expect(screen.getByText('stale').parentElement?.querySelector('dd')?.className).not.toMatch(/bad/);
    expect(screen.getByText('failed').parentElement?.querySelector('dd')?.className).toMatch(/bad/);
  });
});
