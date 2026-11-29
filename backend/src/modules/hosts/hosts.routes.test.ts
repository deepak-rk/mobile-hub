import { describe, it, expect, vi, afterEach } from 'vitest';
import Fastify from 'fastify';
import { hostsRoutes } from './hosts.routes';
import { streamingService } from '../streaming/streaming.service';
import * as executionService from '../execution/execution.service';
import { env } from '../../config/env';
import { PACKAGE_VERSION } from '../../common/version';
import { AGENT_PROTOCOL_VERSION } from '../../common/agent-protocol';

/**
 * POST /stream-frame relays an agent-captured frame straight into the viewer
 * fan-out. A 0-byte body is not a frame — passing it through sends viewers an
 * empty message (a blank/corrupt image for MJPEG, a broken segment for H264).
 * AGENT_TOKEN is unset under vitest, so requireAgentToken runs in open mode.
 */
async function buildApp() {
  const app = Fastify();
  app.decorate('authenticate', vi.fn());
  app.decorate('requireRole', () => vi.fn());
  await app.register(hostsRoutes);
  await app.ready();
  return app;
}

const url = '/stream-frame?machineId=host-a&deviceUdid=emulator-5554&protocol=mjpeg';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GET /hub', () => {
  it('describes the hub as a host: id, version, protocol, its own stats and its active runs', async () => {
    const count = vi.spyOn(executionService, 'getActiveRunCountForExecutor').mockResolvedValue(2);
    const app = await buildApp();

    const res = await app.inject({ method: 'GET', url: '/hub' });

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      machineId: string;
      version: string;
      protocolVersion: number;
      activity: { runs: number };
      diagnostics: { cpuCount: number; memTotalBytes: number };
    }>();
    expect(body.machineId).toBe(env.HUB_MACHINE_ID);
    expect(body.version).toBe(PACKAGE_VERSION);
    expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(body.protocolVersion).toBe(AGENT_PROTOCOL_VERSION);
    expect(body.activity).toEqual({ runs: 2 });
    expect(count).toHaveBeenCalledWith(env.HUB_MACHINE_ID);
    expect(body.diagnostics.cpuCount).toBeGreaterThan(0);
    expect(body.diagnostics.memTotalBytes).toBeGreaterThan(0);
    await app.close();
  });
});

describe('POST /stream-frame', () => {
  it('relays a non-empty frame to the streaming service', async () => {
    const ingest = vi.spyOn(streamingService, 'ingestRemoteFrame').mockReturnValue(true);
    const app = await buildApp();

    const res = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.from([0xff, 0xd8, 0xff]),
    });

    expect(res.statusCode).toBe(204);
    expect(ingest).toHaveBeenCalledWith('host-a', 'emulator-5554', 'mjpeg', Buffer.from([0xff, 0xd8, 0xff]));
    await app.close();
  });

  it('drops a 0-byte frame instead of fanning it out to viewers, still answering 204', async () => {
    const ingest = vi.spyOn(streamingService, 'ingestRemoteFrame').mockReturnValue(true);
    const app = await buildApp();

    const res = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/octet-stream' },
      payload: Buffer.alloc(0),
    });

    expect(res.statusCode).toBe(204);
    expect(ingest).not.toHaveBeenCalled();
    await app.close();
  });
});
