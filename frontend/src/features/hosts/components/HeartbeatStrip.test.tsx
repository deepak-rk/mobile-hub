import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HeartbeatStrip } from './HeartbeatStrip';
import { heartbeatCells } from '../lib/fleet';

describe('heartbeatCells', () => {
  it('marks full, partial and missed minutes, and never calls the current minute missed', () => {
    expect(heartbeatCells([6, 5, 2, 0, 0])).toEqual(['full', 'full', 'partial', 'none', 'partial']);
  });
});

describe('HeartbeatStrip', () => {
  it('says how many minutes had no heartbeat', () => {
    const history = new Array<number>(60).fill(6);
    history[10] = 0;
    history[11] = 0;
    render(<HeartbeatStrip history={history} />);
    expect(screen.getByRole('img', { name: '2 of the last 60 minutes had no heartbeat' })).toBeInTheDocument();
    expect(screen.getByText('2 min missed')).toBeInTheDocument();
  });
  it('renders nothing for a hub that sends no history', () => {
    const { container } = render(<HeartbeatStrip history={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
