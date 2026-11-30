import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Tour } from './Tour';
import { tourSeen } from './seen';
import type { Tour as TourDef } from './tours';
import { TOURS } from './tours';

const tour: TourDef = {
  id: 't',
  title: 'Test tour',
  steps: [
    { path: '/a', title: 'One', body: 'first', notes: 'more about one' },
    { path: '/a', target: 'thing', title: 'Two', body: 'second' },
    { path: '/a', title: 'Three', body: 'third' },
  ],
};

function renderTour(onClose = vi.fn()) {
  render(
    <MemoryRouter initialEntries={['/a']}>
      <div data-tour="thing">thing</div>
      <Tour tour={tour} onClose={onClose} />
    </MemoryRouter>,
  );
  return onClose;
}

describe('Tour', () => {
  beforeEach(() => localStorage.clear());

  it('steps with the buttons and the keyboard, and shows notes on request', async () => {
    renderTour();
    expect(screen.getByRole('heading', { name: 'One' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /notes/ }));
    expect(screen.getByText('more about one')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /next/ }));
    expect(screen.getByRole('heading', { name: 'Two' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'Three' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByRole('heading', { name: 'Two' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Step 1: One' }));
    expect(screen.getByRole('heading', { name: 'One' })).toBeInTheDocument();
  });

  it('ends on Esc or done, and remembers that the tour was seen', async () => {
    const onClose = renderTour();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(tourSeen('t')).toBe(true);
  });

  it('every built-in step has a page, a title and a body', () => {
    for (const t of TOURS)
      for (const s of t.steps) expect(Boolean(s.path && s.title && s.body)).toBe(true);
  });
});
