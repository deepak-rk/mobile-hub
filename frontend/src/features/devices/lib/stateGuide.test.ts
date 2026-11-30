import { describe, it, expect } from 'vitest';
import { groupByState, STATE_GUIDE } from './stateGuide';
import type { Device } from '../types';

const d = (id: string, status: Device['status']) => ({ _id: id, status }) as Device;

describe('state guide', () => {
  it('groups devices by state in guide order, leaving empty states out', () => {
    const groups = groupByState([d('a', 'in-use'), d('b', 'idle'), d('c', 'idle')]);
    expect(groups.map((g) => [g.label, g.devices.map((x) => x._id)])).toEqual([
      ['Available', ['b', 'c']],
      ['In use', ['a']],
    ]);
  });

  it('names an action for every device state', () => {
    const states: Device['status'][] = ['idle', 'smoke', 'in-use', 'offline', 'unreachable'];
    expect(STATE_GUIDE.map((g) => g.state).sort()).toEqual([...states].sort());
    expect(STATE_GUIDE.every((g) => g.action.length > 0)).toBe(true);
  });
});
