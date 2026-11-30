import { EventEmitter } from 'events';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  StreamingService,
  IDLE_TEARDOWN_MS,
  MAX_BUFFERED_FRAME_BYTES,
  getActiveStreamCountForMachine,
  getDesiredStreamCapturesForMachine,
  recoverOrphanedStreamSessions,
  shouldDropFrameForBackpressure,
} from './streaming.service';
import { SyntheticCaptureSource } from './sources/synthetic.source';
import { StreamSession } from './stream-session.model';
import { env } from '../../config/env';
import type { CaptureHandle, CaptureSource } from './capture-source';

/**
 * These cover the invariant the whole module exists for: one capture per
 * (host, device, protocol) no matter how many viewers attach. Every
 * comparable tool spawns one capture per viewer and collapses at three
 * viewers on a device (docs/modules/streaming.md).
 *
 * Mongo is stubbed so this runs anywhere; the capture source is the synthetic
 * one, so no device is needed either.
 */
function stubMongo() {
  const doc = {
    id: 'session-1',
    retryKey: 'retry-1',
    captureStatus: 'active',
  };
  vi.spyOn(StreamSession, 'findOneAndUpdate').mockReturnValue({
    // Mongoose queries are thenable; the service only ever awaits them.
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(doc).then(resolve),
  } as never);
  vi.spyOn(StreamSession, 'countDocuments').mockReturnValue({
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(0).then(resolve),
  } as never);
}

let service: StreamingService;

beforeEach(() => {
  stubMongo();
  // Fast frames so a test doesn't wait on wall-clock time.
  // No start stagger here; its own tests below set one.
  service = new StreamingService(new SyntheticCaptureSource(10), undefined, 0);
});

afterEach(async () => {
  await service.shutdown();
  vi.restoreAllMocks();
});

const base = { machineId: 'host-1', deviceUdid: 'device-1', protocol: 'mjpeg' as const };

describe('viewer fan-out', () => {
  it('starts exactly one capture no matter how many viewers attach', async () => {
    await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await service.addViewer({ ...base, viewerId: 'v2', onFrame: () => {} });
    await service.addViewer({ ...base, viewerId: 'v3', onFrame: () => {} });

    expect(service.activeCaptureCount).toBe(1);
    expect(service.viewerCount(base.machineId, base.deviceUdid, base.protocol)).toBe(3);
  });

  it('delivers the same frame to every attached viewer', async () => {
    const a: Buffer[] = [];
    const b: Buffer[] = [];
    await service.addViewer({ ...base, viewerId: 'v1', onFrame: (f) => a.push(f) });
    await service.addViewer({ ...base, viewerId: 'v2', onFrame: (f) => b.push(f) });

    await new Promise((r) => setTimeout(r, 60));

    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    expect(a[0].toString()).toBe(b[0].toString());
  });

  it('keeps separate captures for different devices and protocols', async () => {
    await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await service.addViewer({ ...base, deviceUdid: 'device-2', viewerId: 'v2', onFrame: () => {} });
    await service.addViewer({ ...base, protocol: 'h264', viewerId: 'v3', onFrame: () => {} });

    expect(service.activeCaptureCount).toBe(3);
  });

  it('stops delivering to a detached viewer while others keep receiving', async () => {
    const a: Buffer[] = [];
    const b: Buffer[] = [];
    const first = await service.addViewer({ ...base, viewerId: 'v1', onFrame: (f) => a.push(f) });
    await service.addViewer({ ...base, viewerId: 'v2', onFrame: (f) => b.push(f) });

    await new Promise((r) => setTimeout(r, 40));
    await first.detach();
    const aAtDetach = a.length;

    await new Promise((r) => setTimeout(r, 60));
    expect(a.length).toBe(aAtDetach); // detached viewer receives nothing further
    expect(b.length).toBeGreaterThan(aAtDetach); // the survivor keeps streaming
    expect(service.activeCaptureCount).toBe(1); // capture stays up for the survivor
  });
});

describe('early detach', () => {
  it('detaching before any frame arrives leaves no phantom viewer', async () => {
    // Mirrors a socket that closes while addViewer is still awaiting the
    // database — a fast navigate-away, a reload, or a re-run effect. A viewer
    // stranded here would never detach, so the capture would never reach idle
    // teardown and its process would run forever. (Found via the E2E suite;
    // the route now records an early close and reconciles once attach resolves.)
    const v = await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await v.detach();

    expect(service.viewerCount(base.machineId, base.deviceUdid, base.protocol)).toBe(0);
    const swept = await service.sweepIdle(Date.now() + IDLE_TEARDOWN_MS + 1);
    expect(swept).toBe(1);
    expect(service.activeCaptureCount).toBe(0);
  });

  it('detaching twice is harmless', async () => {
    const v = await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await v.detach();
    await expect(v.detach()).resolves.toBeUndefined();
    expect(service.viewerCount(base.machineId, base.deviceUdid, base.protocol)).toBe(0);
  });
});

describe('idle teardown', () => {
  it('keeps a viewer-less capture alive through the grace period', async () => {
    const v = await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await v.detach();

    await service.sweepIdle(Date.now());
    expect(service.activeCaptureCount).toBe(1);
  });

  it('tears down a capture once it has been viewer-less past the grace period', async () => {
    const v = await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await v.detach();

    const swept = await service.sweepIdle(Date.now() + IDLE_TEARDOWN_MS + 1);
    expect(swept).toBe(1);
    expect(service.activeCaptureCount).toBe(0);
  });

  it('does not tear down a capture a viewer rejoined during the grace period', async () => {
    const v = await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await v.detach();
    await service.addViewer({ ...base, viewerId: 'v2', onFrame: () => {} });

    const swept = await service.sweepIdle(Date.now() + IDLE_TEARDOWN_MS + 1);
    expect(swept).toBe(0);
    expect(service.activeCaptureCount).toBe(1);
  });
});

describe('lifecycle', () => {
  it('stopForDevice kills every protocol for that device', async () => {
    await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await service.addViewer({ ...base, protocol: 'h264', viewerId: 'v2', onFrame: () => {} });

    const stopped = await service.stopForDevice(base.machineId, base.deviceUdid);
    expect(stopped).toBe(2);
    expect(service.activeCaptureCount).toBe(0);
  });

  it('shutdown leaves no capture running', async () => {
    await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });
    await service.addViewer({ ...base, deviceUdid: 'device-2', viewerId: 'v2', onFrame: () => {} });

    await service.shutdown();
    expect(service.activeCaptureCount).toBe(0);
  });

  it('rejects a protocol the configured source cannot capture', async () => {
    const mjpegOnly = new StreamingService({
      name: 'mjpeg-only',
      supports: (p) => p === 'mjpeg',
      start: () => {
        throw new Error('should not be called');
      },
    });
    await expect(
      mjpegOnly.addViewer({ ...base, protocol: 'h264', viewerId: 'v1', onFrame: () => {} }),
    ).rejects.toThrow(/does not support/);
  });
});

describe('per-host Android capture cap', () => {
  it('rejects a new capture once a host is at ANDROID_STREAM_CAP active captures', async () => {
    // stubMongo's countDocuments always resolves 0; override it for this one
    // test to simulate a host already at capacity.
    vi.spyOn(StreamSession, 'countDocuments').mockReturnValue({
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(env.ANDROID_STREAM_CAP).then(resolve),
    } as never);

    await expect(
      service.addViewer({ ...base, deviceUdid: 'device-new', platform: 'android', viewerId: 'v1', onFrame: () => {} }),
    ).rejects.toThrow(/already has/);
  });

  it('does not apply to a platform other than android (matches the existing iOS-only simulator cap)', async () => {
    vi.spyOn(StreamSession, 'countDocuments').mockReturnValue({
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(env.ANDROID_STREAM_CAP).then(resolve),
    } as never);

    // No platform at all — the synthetic-source tests above never set one —
    // must still work exactly as before this cap existed.
    await expect(service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} })).resolves.toBeDefined();
  });
});

describe('remote (agent-relayed) capture', () => {
  it('does not touch the local capture source when remoteEnabled is set', async () => {
    const localSource: CaptureSource = {
      name: 'should-not-be-used',
      supports: () => true,
      start: () => {
        throw new Error('local source must not start for a remote-enabled viewer');
      },
    };
    const remote = new StreamingService(localSource);

    await expect(
      remote.addViewer({ ...base, viewerId: 'v1', remoteEnabled: true, onFrame: () => {} }),
    ).resolves.toBeDefined();
    expect(remote.activeCaptureCount).toBe(1);
  });

  it('delivers an ingested frame to every attached viewer, same as a locally-spawned capture', async () => {
    const remote = new StreamingService(new SyntheticCaptureSource(10));
    const frames: Buffer[] = [];
    await remote.addViewer({ ...base, viewerId: 'v1', remoteEnabled: true, onFrame: (f) => frames.push(f) });

    const accepted = remote.ingestRemoteFrame(base.machineId, base.deviceUdid, base.protocol, Buffer.from('hello'));

    expect(accepted).toBe(true);
    expect(frames.map((f) => f.toString())).toEqual(['hello']);
  });

  it('drops an ingested frame for a capture that no longer exists, without throwing', () => {
    const remote = new StreamingService(new SyntheticCaptureSource(10));
    expect(remote.ingestRemoteFrame('no-such-host', 'no-such-device', 'mjpeg', Buffer.from('x'))).toBe(false);
  });

  it('pushes an ingested error to viewers and tears the capture down, same as a local capture error', async () => {
    const remote = new StreamingService(new SyntheticCaptureSource(10));
    const seen: string[] = [];
    await remote.addViewer({ ...base, viewerId: 'v1', remoteEnabled: true, onFrame: () => {}, onError: (m) => seen.push(m) });

    const accepted = remote.ingestRemoteError(base.machineId, base.deviceUdid, base.protocol, 'device offline');
    await new Promise((r) => setTimeout(r, 0));

    expect(accepted).toBe(true);
    expect(seen).toEqual(['device offline']);
    expect(remote.activeCaptureCount).toBe(0);
  });

  it('persists isRemote on the StreamSession so the agent can discover it on heartbeat', async () => {
    const findOneAndUpdate = vi.spyOn(StreamSession, 'findOneAndUpdate');
    const remote = new StreamingService(new SyntheticCaptureSource(10));

    await remote.addViewer({ ...base, viewerId: 'v1', remoteEnabled: true, onFrame: () => {} });

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ isRemote: true }),
      expect.anything(),
    );
  });

  it('persists isRemote: false for a hub-local capture (default, unchanged behavior)', async () => {
    const findOneAndUpdate = vi.spyOn(StreamSession, 'findOneAndUpdate');

    await service.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} });

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ isRemote: false }),
      expect.anything(),
    );
  });
});

describe('getDesiredStreamCapturesForMachine', () => {
  it('queries for remote, currently-active-or-starting sessions on the requested machine', async () => {
    const select = vi.fn().mockResolvedValue([
      { deviceUdid: 'device-1', protocol: 'mjpeg' },
      { deviceUdid: 'device-2', protocol: 'h264' },
    ]);
    const find = vi.spyOn(StreamSession, 'find').mockReturnValue({ select } as never);

    const desired = await getDesiredStreamCapturesForMachine('host-1');

    expect(find).toHaveBeenCalledWith({
      machineId: 'host-1',
      isRemote: true,
      captureStatus: { $in: ['starting', 'active'] },
    });
    expect(desired).toEqual([
      { deviceUdid: 'device-1', protocol: 'mjpeg' },
      { deviceUdid: 'device-2', protocol: 'h264' },
    ]);
  });
});

describe('getActiveStreamCountForMachine', () => {
  it('counts starting/active sessions scoped to the requested machine', async () => {
    const countDocuments = vi.spyOn(StreamSession, 'countDocuments').mockResolvedValue(5 as never);

    const count = await getActiveStreamCountForMachine('host-1');

    expect(count).toBe(5);
    expect(countDocuments).toHaveBeenCalledWith({
      machineId: 'host-1',
      captureStatus: { $in: ['starting', 'active'] },
    });
  });
});

/**
 * Regression for a real, compounding leak found 2026-09-22: a capture's
 * liveness lives in process memory, but its `StreamSession` row outlives the
 * process — and nothing reconciled the two at boot. Every restart while a
 * capture was live left a row permanently claiming `active`, and those rows
 * are exactly what `assertCapacity` counts against `ANDROID_STREAM_CAP`, so
 * enough restarts would refuse every new stream on that host forever.
 */
describe('recoverOrphanedStreamSessions', () => {
  it('clears every session still marked starting/active, since none can have survived the restart', async () => {
    const updateMany = vi.spyOn(StreamSession, 'updateMany').mockResolvedValue({ modifiedCount: 3 } as never);

    const cleared = await recoverOrphanedStreamSessions();

    expect(cleared).toBe(3);
    expect(updateMany).toHaveBeenCalledWith(
      { captureStatus: { $in: ['starting', 'active'] } },
      // Viewer bookkeeping is reset too — a stale row naming viewers that
      // no longer exist is what made the leak visible in the first place.
      { captureStatus: 'stopped', viewerCount: 0, viewerIds: [], capturePid: null },
    );
  });

  it('reports zero when there was nothing stale to clear', async () => {
    vi.spyOn(StreamSession, 'updateMany').mockResolvedValue({ modifiedCount: 0 } as never);
    expect(await recoverOrphanedStreamSessions()).toBe(0);
  });
});

describe('capture errors', () => {
  /** A source whose handle can be told to error() on demand, for testing the error-push path. */
  function flakySource(): { source: CaptureSource; error: (message: string) => void } {
    let handle: (CaptureHandle & EventEmitter) | null = null;
    const source: CaptureSource = {
      name: 'flaky',
      supports: () => true,
      start: () => {
        const h = new EventEmitter() as CaptureHandle & EventEmitter;
        Object.defineProperty(h, 'pid', { value: null });
        h.stop = () => {};
        handle = h;
        return h;
      },
    };
    return { source, error: (message) => handle?.emit('error', new Error(message)) };
  }

  it('pushes the error to every attached viewer before tearing the capture down', async () => {
    const { source, error } = flakySource();
    const flaky = new StreamingService(source);
    const seenA: string[] = [];
    const seenB: string[] = [];

    await flaky.addViewer({ ...base, viewerId: 'v1', onFrame: () => {}, onError: (m) => seenA.push(m) });
    await flaky.addViewer({ ...base, viewerId: 'v2', onFrame: () => {}, onError: (m) => seenB.push(m) });

    error('adb exec-out screencap: device offline');
    await new Promise((r) => setTimeout(r, 0)); // let the synchronous emit's async teardown settle

    expect(seenA).toEqual(['adb exec-out screencap: device offline']);
    expect(seenB).toEqual(['adb exec-out screencap: device offline']);
    expect(flaky.activeCaptureCount).toBe(0); // still tears down, same as before onError existed
  });

  it('a viewer with no onError does not crash the fan-out', async () => {
    const { source, error } = flakySource();
    const flaky = new StreamingService(source);
    await flaky.addViewer({ ...base, viewerId: 'v1', onFrame: () => {} }); // no onError passed

    expect(() => error('boom')).not.toThrow();
  });
});

describe('shouldDropFrameForBackpressure', () => {
  it('does not drop while under the threshold', () => {
    expect(shouldDropFrameForBackpressure(0)).toBe(false);
    expect(shouldDropFrameForBackpressure(MAX_BUFFERED_FRAME_BYTES - 1)).toBe(false);
  });

  it('does not drop exactly at the threshold — only strictly over', () => {
    expect(shouldDropFrameForBackpressure(MAX_BUFFERED_FRAME_BYTES)).toBe(false);
  });

  it('drops once the buffered amount exceeds the threshold', () => {
    expect(shouldDropFrameForBackpressure(MAX_BUFFERED_FRAME_BYTES + 1)).toBe(true);
  });
});

describe('staggered capture starts', () => {
  it('spaces starts on one host by the stagger, in request order, and never on different hosts', async () => {
    const started: Array<{ udid: string; at: number }> = [];
    const source = new SyntheticCaptureSource(10);
    const realStart = source.start.bind(source);
    source.start = (opts) => {
      started.push({ udid: opts.deviceUdid, at: Date.now() });
      return realStart(opts);
    };
    const staggered = new StreamingService(source, undefined, 300);
    const attach = (machineId: string, deviceUdid: string) =>
      staggered.addViewer({ machineId, deviceUdid, protocol: 'mjpeg', viewerId: `v-${deviceUdid}`, onFrame: () => {} });
    vi.spyOn(StreamSession, 'findOneAndUpdate').mockResolvedValue({} as never);
    vi.spyOn(StreamSession, 'countDocuments').mockResolvedValue(0 as never);

    await Promise.all([attach('h1', 'a'), attach('h1', 'b'), attach('h1', 'c'), attach('h2', 'd')]);
    const at = (u: string) => started.find((s) => s.udid === u)!.at;
    // Starts are recorded when the source starts, which can be a little after
    // the reserved slot under load, so the measured gap may be slightly short
    // of the stagger; it is never anywhere near zero.
    expect(at('a')).toBeLessThan(at('b'));
    expect(at('b')).toBeLessThan(at('c'));
    expect(at('b') - at('a')).toBeGreaterThanOrEqual(200);
    expect(at('c') - at('b')).toBeGreaterThanOrEqual(200);
    // Another host is not queued behind h1: it starts before h1's second slot.
    expect(at('d')).toBeLessThan(at('b'));
    await staggered.shutdown();
  });

  it('starts one capture, not two, when two viewers of the same device arrive together', async () => {
    const source = new SyntheticCaptureSource(10);
    const start = vi.spyOn(source, 'start');
    const staggered = new StreamingService(source, undefined, 50);
    vi.spyOn(StreamSession, 'findOneAndUpdate').mockResolvedValue({} as never);
    vi.spyOn(StreamSession, 'countDocuments').mockResolvedValue(0 as never);
    await Promise.all(
      ['v1', 'v2'].map((viewerId) => staggered.addViewer({ machineId: 'h1', deviceUdid: 'a', protocol: 'mjpeg', viewerId, onFrame: () => {} })),
    );
    expect(start).toHaveBeenCalledTimes(1);
    await staggered.shutdown();
  });
});

