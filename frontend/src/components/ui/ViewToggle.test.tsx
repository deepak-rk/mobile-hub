import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, renderHook, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ViewToggle } from './ViewToggle';
import { useViewPreference } from '@/lib/useViewPreference';

describe('ViewToggle', () => {
  it('marks the current view pressed and reports a change', async () => {
    const onChange = vi.fn();
    render(<ViewToggle mode="cards" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(onChange).toHaveBeenCalledWith('table');
  });
});

describe('useViewPreference', () => {
  beforeEach(() => window.localStorage.clear());

  it('defaults to cards and remembers the choice per screen', () => {
    const { result } = renderHook(() => useViewPreference('devices'));
    expect(result.current[0]).toBe('cards');
    act(() => result.current[1]('table'));
    expect(renderHook(() => useViewPreference('devices')).result.current[0]).toBe('table');
    expect(renderHook(() => useViewPreference('board')).result.current[0]).toBe('cards');
  });

  it('still works when storage throws (private windows)', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { result } = renderHook(() => useViewPreference('devices'));
    expect(result.current[0]).toBe('cards');
    act(() => result.current[1]('table'));
    expect(result.current[0]).toBe('table');
    get.mockRestore();
    set.mockRestore();
  });
});
