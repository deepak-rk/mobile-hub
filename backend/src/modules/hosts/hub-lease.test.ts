import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { testMongoUri } from '../../common/test-mongo';
import {
  acquireHubLease,
  HUB_LEASE_MS,
  HubLease,
  releaseHubLease,
  renewHubLease,
  tryAcquireHubLease,
  type LeaseDeps,
} from './hub-lease';

/** Against a real MongoDB (MONGO_TEST_URI); skipped without one. CI runs it. */
const uri = testMongoUri('hub_lease');

function deps(over: Partial<LeaseDeps> & { clock?: { t: number } } = {}): LeaseDeps {
  const clock = over.clock ?? { t: 1_000_000 };
  return {
    now: () => clock.t,
    hostname: 'hub-a',
    pid: 100,
    pidAlive: () => true,
    sleep: async (ms) => {
      clock.t += ms;
    },
    ...over,
  };
}

describe.runIf(Boolean(uri))('hub lease (MongoDB)', () => {
  beforeAll(async () => {
    await mongoose.connect(uri as string);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    await HubLease.deleteMany({});
  });

  it('refuses a second hub while the first keeps renewing, and names the holder', async () => {
    const clock = { t: 1_000_000 };
    expect((await tryAcquireHubLease('first', deps({ clock }))).ok).toBe(true);
    // The first hub keeps renewing while the second one waits.
    const second = deps({
      clock,
      hostname: 'hub-b',
      pid: 200,
      sleep: async (ms) => {
        clock.t += ms;
        await renewHubLease('first', deps({ clock }));
      },
    });
    const logs: string[] = [];
    const res = await acquireHubLease((m) => logs.push(m), second);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.holder).toMatchObject({ instanceId: 'first', hostname: 'hub-a', pid: 100 });
    expect(logs[0]).toMatch(/Another hub holds this database \(host hub-a, pid 100/);
  });

  it('takes over a lease that lapsed (a hub that died without letting go)', async () => {
    const clock = { t: 1_000_000 };
    await tryAcquireHubLease('dead', deps({ clock }));
    const res = await acquireHubLease(() => undefined, deps({ clock, hostname: 'hub-b', pid: 200 }));
    expect(res.ok).toBe(true);
    expect(clock.t - 1_000_000).toBeGreaterThan(HUB_LEASE_MS);
    // The old holder notices on its next renewal.
    expect(await renewHubLease('dead', deps({ clock }))).toBe(false);
  });

  it('takes over at once from a dead process on this same machine', async () => {
    const clock = { t: 1_000_000 };
    await tryAcquireHubLease('crashed', deps({ clock, pid: 100 }));
    const res = await tryAcquireHubLease('restarted', deps({ clock, pid: 101, pidAlive: (pid) => pid !== 100 }));
    expect(res.ok).toBe(true);
    // ...but not from a live one.
    const again = await tryAcquireHubLease('third', deps({ clock, pid: 102 }));
    expect(again.ok).toBe(false);
  });

  it('lets two hubs starting together have exactly one winner', async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => tryAcquireHubLease(`h${i}`, deps({ hostname: `box-${i}`, pid: i + 1 }))),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it('a clean shutdown lets the next hub in straight away; it only removes its own lease', async () => {
    await tryAcquireHubLease('a', deps());
    await releaseHubLease('someone-else');
    expect((await tryAcquireHubLease('b', deps({ hostname: 'hub-b' }))).ok).toBe(false);
    await releaseHubLease('a');
    expect((await tryAcquireHubLease('b', deps({ hostname: 'hub-b' }))).ok).toBe(true);
  });
});
