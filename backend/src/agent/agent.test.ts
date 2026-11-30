import { describe, it, expect, vi } from 'vitest';
import { DeviceAgent } from './agent';
import { AGENT_PROTOCOL_VERSION } from '../common/agent-protocol';
import { SyntheticDeviceDiscovery } from './sources/synthetic-discovery';
import type { HubClient } from './hub-client';
import type { DeviceDiscovery } from './device-discovery';

function fakeHub(overrides: Partial<HubClient> = {}) {
  return {
    heartbeat: vi.fn().mockResolvedValue({
      pendingInstalls: [],
      pendingUninstalls: [],
      pendingAppiumRequests: [],
      desiredStreamCaptures: [],
    }),
    syncDevices: vi.fn().mockResolvedValue({ upserted: 0, markedOffline: 0 }),
    ...overrides,
  } as unknown as HubClient & { heartbeat: ReturnType<typeof vi.fn>; syncDevices: ReturnType<typeof vi.fn> };
}

function makeAgent(discovery: DeviceDiscovery, hub: ReturnType<typeof fakeHub>) {
  return new DeviceAgent({
    machineId: 'host-1',
    hostname: 'host-1',
    os: 'linux',
    agentVersion: '0.1.0',
    capabilities: { maxDevices: 4, androidSupport: true, iosSupport: false },
    pollIntervalMs: 10_000,
    discovery,
    hub,
    appiumHost: '127.0.0.1',
    appiumBasePort: 4823,
    log: () => {}, // keep test output clean
  });
}

describe('DeviceAgent.tick', () => {
  it('pre-stages each build the hub suggests once, in the background', async () => {
    const suggestion = { buildId: 'b1', sizeBytes: 10, artifactUrl: null };
    const hub = fakeHub({
      heartbeat: vi.fn().mockResolvedValue({
        pendingInstalls: [],
        pendingUninstalls: [],
        pendingAppiumRequests: [],
        desiredStreamCaptures: [],
        prestageBuilds: [suggestion],
      }) as never,
    });
    const prestage = vi.fn().mockResolvedValue('/cache/b1.apk');
    const agent = new DeviceAgent({
      machineId: 'host-1',
      hostname: 'host-1',
      os: 'linux',
      agentVersion: '0.1.0',
      capabilities: { maxDevices: 4, androidSupport: true, iosSupport: false },
      pollIntervalMs: 10_000,
      discovery: new SyntheticDeviceDiscovery(),
      hub,
      appiumHost: '127.0.0.1',
      appiumBasePort: 4823,
      log: () => {},
      prestageBuild: prestage,
    });
    await agent.tick();
    await agent.tick();
    expect(prestage).toHaveBeenCalledTimes(1);
    expect(prestage).toHaveBeenCalledWith(hub, suggestion);
  });

  it('sends the health of each device once collected, and forgets a device that left', async () => {
    const hub = fakeHub();
    const health = { batteryPercent: 80, charging: false, temperatureC: 30, storageFreeBytes: 1, storageTotalBytes: 2, bootCompleted: true, screenOn: true, collectedAt: '2026-11-29T10:00:00.000Z' };
    const collect = vi.fn().mockResolvedValue(health);
    let present = true;
    const discovery = {
      name: 'fake',
      isAvailable: async () => true,
      discover: async () =>
        present ? [{ udid: 'emulator-5554', platform: 'android' as const, name: 'P', osVersion: '14', model: 'm', connectionType: 'emulator' as const }] : [],
    };
    const agent = new DeviceAgent({
      machineId: 'host-1',
      hostname: 'host-1',
      os: 'linux',
      agentVersion: '0.1.0',
      capabilities: { maxDevices: 4, androidSupport: true, iosSupport: false },
      pollIntervalMs: 10_000,
      discovery,
      hub,
      appiumHost: '127.0.0.1',
      appiumBasePort: 4823,
      log: () => {},
      collectDeviceHealth: collect,
    });

    const sent = (i: number) => (hub.syncDevices.mock.calls.at(i) as [string, Array<Record<string, unknown>>])[1][0];
    await agent.tick();
    expect(sent(0)).not.toHaveProperty('health'); // not collected yet
    await vi.waitFor(async () => {
      await agent.tick();
      expect(sent(-1)).toMatchObject({ health });
    });
    expect(collect).toHaveBeenCalledTimes(1); // fresh for a minute

    present = false;
    await agent.tick();
    present = true;
    await agent.tick();
    expect(sent(-1)).not.toHaveProperty('health'); // forgotten, not re-sent stale
  });

  it('sends the toolchain once collected, never waits for it, and does not re-collect every beat', async () => {
    const hub = fakeHub();
    const toolchain = { adb: '1.0.41', emulator: null, appium: '2.11.2', drivers: [], xcode: null, iosRuntimes: [], collectedAt: '2026-11-29T10:00:00.000Z' };
    let release: () => void = () => {};
    const collect = vi.fn(() => new Promise<typeof toolchain>((resolve) => (release = () => resolve(toolchain))));
    const agent = new DeviceAgent({
      machineId: 'host-1',
      hostname: 'host-1',
      os: 'linux',
      agentVersion: '0.1.0',
      capabilities: { maxDevices: 4, androidSupport: true, iosSupport: false },
      pollIntervalMs: 10_000,
      discovery: new SyntheticDeviceDiscovery(),
      hub,
      appiumHost: '127.0.0.1',
      appiumBasePort: 4823,
      log: () => {},
      collectToolchain: collect,
    });

    await agent.tick(); // collection starts, still pending
    await agent.tick(); // heartbeat not held up by it
    expect(hub.heartbeat.mock.calls[0][0]).not.toHaveProperty('toolchain');
    expect(hub.heartbeat.mock.calls[1][0]).not.toHaveProperty('toolchain');
    expect(collect).toHaveBeenCalledTimes(1); // in flight: not started twice

    release();
    await vi.waitFor(async () => {
      await agent.tick();
      expect(hub.heartbeat.mock.calls.at(-1)?.[0]).toMatchObject({ toolchain });
    });
    expect(collect).toHaveBeenCalledTimes(1); // fresh for 10 min
  });

  it('reports discovered devices to the hub', async () => {
    const hub = fakeHub();
    const agent = makeAgent(new SyntheticDeviceDiscovery(), hub);

    const result = await agent.tick();

    expect(result.devices).toHaveLength(3);
    expect(hub.syncDevices).toHaveBeenCalledWith('host-1', result.devices);
  });

  it('heartbeats even when the host has no devices attached', async () => {
    // An empty lab must still show the host as online — otherwise it is
    // indistinguishable from a dead agent.
    const hub = fakeHub();
    const agent = makeAgent(new SyntheticDeviceDiscovery([]), hub);

    const result = await agent.tick();

    expect(result.devices).toEqual([]);
    expect(hub.heartbeat).toHaveBeenCalledOnce();
    expect(hub.syncDevices).toHaveBeenCalledWith('host-1', []);
  });

  it('sends the host identity and capabilities with every heartbeat', async () => {
    const hub = fakeHub();
    await makeAgent(new SyntheticDeviceDiscovery(), hub).tick();

    expect(hub.heartbeat).toHaveBeenCalledWith({
      machineId: 'host-1',
      hostname: 'host-1',
      os: 'linux',
      agentVersion: '0.1.0',
      capabilities: { maxDevices: 4, androidSupport: true, iosSupport: false },
      // Real, best-effort host stats (see diagnostics.ts) — asserted by shape,
      // not exact values, since disk numbers vary by whatever machine runs this.
      diagnostics: {
        diskFreeBytes: expect.any(Number) as number,
        diskTotalBytes: expect.any(Number) as number,
        nodeVersion: process.version,
        // First heartbeat: no previous sample, so unknown rather than a since-boot average.
        cpuPercent: null,
        cpuCount: expect.any(Number) as number,
        memTotalBytes: expect.any(Number) as number,
        memFreeBytes: expect.any(Number) as number,
      },
      protocolVersion: AGENT_PROTOCOL_VERSION,
    });
  });

  it('reports a measured CPU figure from the second heartbeat on', async () => {
    const hub = fakeHub();
    const agent = makeAgent(new SyntheticDeviceDiscovery(), hub);
    await agent.tick();
    await agent.tick();
    const second = (hub.heartbeat.mock.calls[1] as [{ diagnostics: { cpuPercent: number | null } }])[0];
    expect(second.diagnostics.cpuPercent === null || (second.diagnostics.cpuPercent >= 0 && second.diagnostics.cpuPercent <= 100)).toBe(true);
  });

  it('warns once when the hub speaks a different protocol version', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hub = fakeHub({
      heartbeat: vi.fn().mockResolvedValue({
        hubProtocolVersion: AGENT_PROTOCOL_VERSION + 1,
        pendingInstalls: [],
        pendingUninstalls: [],
        pendingAppiumRequests: [],
        desiredStreamCaptures: [],
      }) as never,
    });
    const agent = makeAgent(new SyntheticDeviceDiscovery([]), hub);
    await agent.tick();
    await agent.tick();
    const mismatch = warn.mock.calls.filter(([m]) => String(m).includes('Protocol mismatch'));
    expect(mismatch).toHaveLength(1);
    expect(String(mismatch[0][0])).toContain('this agent is older');
    warn.mockRestore();
  });

  it('does not warn when the protocol matches or the hub does not say', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await makeAgent(new SyntheticDeviceDiscovery([]), fakeHub()).tick();
    const hub = fakeHub({
      heartbeat: vi.fn().mockResolvedValue({
        hubProtocolVersion: AGENT_PROTOCOL_VERSION,
        pendingInstalls: [],
        pendingUninstalls: [],
        pendingAppiumRequests: [],
        desiredStreamCaptures: [],
      }) as never,
    });
    await makeAgent(new SyntheticDeviceDiscovery([]), hub).tick();
    expect(warn.mock.calls.filter(([m]) => String(m).includes('Protocol mismatch'))).toHaveLength(0);
    warn.mockRestore();
  });

  it('surfaces a hub failure to the caller rather than swallowing it', async () => {
    const hub = fakeHub({ syncDevices: vi.fn().mockRejectedValue(new Error('hub down')) as never });
    await expect(makeAgent(new SyntheticDeviceDiscovery(), hub).tick()).rejects.toThrow('hub down');
  });
});

describe('DeviceAgent.start', () => {
  it('refuses to start when discovery is unavailable, with a fixable message', async () => {
    // A silent no-op agent is worse than a loud failure: the lab would just
    // appear empty with nothing explaining why.
    const unavailable: DeviceDiscovery = {
      name: 'adb',
      isAvailable: () => Promise.resolve(false),
      discover: () => Promise.resolve([]),
    };
    const agent = makeAgent(unavailable, fakeHub());

    await expect(agent.start()).rejects.toThrow(/not available on this host/);
    await expect(agent.start()).rejects.toThrow(/AGENT_DISCOVERY=synthetic/);
  });

  it('keeps polling after a failed tick instead of dying', async () => {
    // A hub restart or brief network blip must not require someone to walk
    // over to the host machine and restart the agent.
    const hub = fakeHub({
      syncDevices: vi
        .fn()
        .mockRejectedValueOnce(new Error('hub down'))
        .mockResolvedValue({ upserted: 3, markedOffline: 0 }) as never,
    });
    const agent = new DeviceAgent({
      machineId: 'host-1',
      hostname: 'host-1',
      os: 'linux',
      agentVersion: '0.1.0',
      capabilities: { maxDevices: 4, androidSupport: true, iosSupport: false },
      pollIntervalMs: 5,
      discovery: new SyntheticDeviceDiscovery(),
      hub,
      appiumHost: '127.0.0.1',
      appiumBasePort: 4823,
      log: () => {},
    });

    await agent.start();
    // Waits for the second sync rather than a fixed 60 ms: on a loaded CI
    // runner the 5 ms poll had not come round again in time, and the test
    // failed intermittently without anything being wrong.
    await vi.waitFor(() => expect(hub.syncDevices.mock.calls.length).toBeGreaterThan(1), { timeout: 5000, interval: 10 });
    await agent.stop();
  });
});

describe('DeviceAgent self-update', () => {
  const offer = { version: '0.2.0', file: 'agent-0.2.0.tgz', sha256: 'a'.repeat(64), bytes: 10 };
  const hubOffering = (agentUpdate: unknown) =>
    fakeHub({
      heartbeat: vi.fn().mockResolvedValue({ pendingInstalls: [], pendingUninstalls: [], pendingAppiumRequests: [], desiredStreamCaptures: [], agentUpdate }),
    } as Partial<HubClient>);
  const agentWith = (hub: ReturnType<typeof fakeHub>, selfUpdate?: (r: unknown) => Promise<void>) =>
    new DeviceAgent({
      machineId: 'host-1',
      hostname: 'host-1',
      os: 'linux',
      agentVersion: '0.1.0',
      capabilities: { maxDevices: 4, androidSupport: true, iosSupport: false },
      pollIntervalMs: 10_000,
      discovery: new SyntheticDeviceDiscovery(),
      hub,
      appiumHost: '127.0.0.1',
      appiumBasePort: 4823,
      log: () => {},
      ...(selfUpdate ? { selfUpdate } : {}),
    });

  it('moves to an offered release only when installed as one', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    await agentWith(hubOffering(offer), update).tick();
    expect(update).toHaveBeenCalledWith(offer);
    await agentWith(hubOffering(offer)).tick(); // a dev agent: no selfUpdate, nothing happens
    const same = vi.fn();
    await agentWith(hubOffering({ ...offer, version: '0.1.0' }), same).tick();
    expect(same).not.toHaveBeenCalled();
  });

  it('does not retry a failed update on every heartbeat', async () => {
    const update = vi.fn().mockRejectedValue(new Error('bad release'));
    const agent = agentWith(hubOffering(offer), update);
    await agent.tick();
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    await agent.tick();
    await agent.tick();
    expect(update).toHaveBeenCalledTimes(1);
  });
});

