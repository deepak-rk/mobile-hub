import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let frames: Array<{ name: string; at: number }> | undefined = [];
vi.mock('../api/execution.api', () => ({ useRunFrames: () => ({ data: frames }) }));

import { CinemaPanel } from './CinemaPanel';
import { offsetLabel } from '../lib/runPresentation';

const url = (n: string) => `/api/execution/r1/frames/${n}`;

describe('CinemaPanel', () => {
  it('is hidden without frames', () => {
    frames = [];
    const { container } = render(<CinemaPanel runId="r1" live={false} frameUrl={url} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('steps through the frames with their time from the start', async () => {
    frames = [
      { name: '1000.png', at: 1000 },
      { name: '6000.png', at: 6000 },
      { name: '66000.png', at: 66000 },
    ];
    render(<CinemaPanel runId="r1" live={false} frameUrl={url} />);
    expect(screen.getByRole('img')).toHaveAttribute('src', '/api/execution/r1/frames/1000.png');
    expect(screen.getByText('frame 1/3 · t+0s')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /next/ }));
    expect(screen.getByText('frame 2/3 · t+5s')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /next/ }));
    expect(screen.getByText('frame 3/3 · t+1m05s')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next/ })).toBeDisabled();
  });

  it('formats offsets', () => {
    expect(offsetLabel(0)).toBe('t+0s');
    expect(offsetLabel(59_400)).toBe('t+59s');
    expect(offsetLabel(125_000)).toBe('t+2m05s');
  });
});
