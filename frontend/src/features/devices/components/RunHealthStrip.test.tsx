import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { RunHealthStrip } from './RunHealthStrip';
import { failureRate } from '../lib/overview';

const r = (status: 'passed' | 'failed' | 'cancelled', id: string) => ({ runId: id, status, at: new Date().toISOString() });

describe('RunHealthStrip', () => {
  it('draws one linked dot per run, oldest first, and the failure share', () => {
    render(<MemoryRouter><RunHealthStrip runs={[r('failed', 'new'), r('passed', 'mid'), r('passed', 'old')]} /></MemoryRouter>);
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/execution/old', '/execution/mid', '/execution/new']);
    expect(screen.getByText('33% failed')).toBeInTheDocument();
    expect(screen.getByText('Last 3')).toBeInTheDocument();
  });
  it('says so when there is nothing to judge, rather than showing 0 %', () => {
    render(<MemoryRouter><RunHealthStrip runs={[]} /></MemoryRouter>);
    expect(screen.getByText('No finished runs yet')).toBeInTheDocument();
  });
});

describe('failureRate', () => {
  it('ignores cancelled runs and is unknown with none left', () => {
    expect(failureRate([r('cancelled', 'a')])).toBeNull();
    expect(failureRate([r('cancelled', 'a'), r('failed', 'b'), r('passed', 'c')])).toBe(0.5);
  });
});
