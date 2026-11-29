import { describe, it, expect } from 'vitest';
import { fleetHealth } from '../lib/fleet';

describe('fleetHealth', () => {
  it('counts online agents, leaving out hosts removed from the lab', () => {
    expect(fleetHealth([{ status: 'online' }, { status: 'offline' }, { status: 'offline', blocked: { at: 'x' } }])).toEqual({ online: 1, total: 2 });
  });
  it('is unknown until the list loads', () => {
    expect(fleetHealth(undefined)).toBeNull();
  });
});
