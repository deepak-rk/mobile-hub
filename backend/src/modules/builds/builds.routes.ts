import * as fs from 'fs';
import { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import type { JwtPayload } from 'fastify-auth-kit';
import { z } from 'zod';
import {
  getBuild,
  listBuilds,
  purgeBuildArtifact,
  refetchBuild,
  listAvailableBuilds,
  resolveBuildVariant,
  startBuildFetch,
  triggerBuildFetch,
} from './builds.service';
import { subscribeToBuildEvents } from './builds.events';
import { parseByteRange } from './byte-range';
import { requireAgentToken } from '../agent-auth/agent-auth';
import { ConflictError, NotFoundError, ValidationError } from '../../common/errors/app-error';

const triggerBody = z.object({
  project: z.string().min(1),
  platform: z.enum(['android', 'ios']),
  version: z.string().min(1),
  /** For a variant-specific artifact; any spelling of a declared variant. */
  variant: z.string().min(1).max(64).optional(),
  artifactUrl: z.string().url().optional(),
  // Opt-in: return as soon as the build row exists so the caller can watch
  // the transfer, instead of blocking the request until the download ends.
  async: z.boolean().optional(),
});

const availableQuery = z.object({
  project: z.string().min(1),
  platform: z.enum(['android', 'ios']),
  cursor: z.string().max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const buildsRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (req) => {
    const { project, platform } = req.query as Record<string, string>;
    return listBuilds({ project, platform });
  });

  /**
   * Which kind of build source is configured, and whether it can be browsed:
   * what the fetch panel needs to offer a list or a URL form. Only the kind,
   * never its endpoint or bucket (the full config is admin-only).
   */
  app.get('/source', () => ({ provider: app.config.build.provider, canList: app.config.build.provider !== 'url' }));

  /**
   * What the configured build source holds for an app (Nexus, S3, webhook),
   * one page at a time; nothing is downloaded. The `url` source has nothing
   * to browse and answers 409.
   */
  app.get('/available', async (req) => {
    const q = availableQuery.safeParse(req.query);
    if (!q.success) throw new ValidationError(q.error.message);
    try {
      return await listAvailableBuilds(app.config, q.data);
    } catch (err) {
      throw new ConflictError(err instanceof Error ? err.message : String(err), 'BUILD_SOURCE_LIST_FAILED');
    }
  });

  app.get('/:id', async (req) => {
    const { id } = req.params as { id: string };
    const build = await getBuild(id);
    if (!build) throw new NotFoundError('Build not found');
    return build;
  });

  // Agent-authenticated, not user-authenticated: the device agent fetches
  // the artifact bytes directly, on behalf of no particular user. Streams
  // rather than buffers — build artifacts run to hundreds of MB.
  app.get('/:id/artifact', { preHandler: requireAgentToken }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const build = await getBuild(id);
    if (!build) throw new NotFoundError('Build not found');
    if (build.status !== 'ready' || !build.artifactPath) {
      throw new ConflictError(`Build is '${build.status}', not 'ready'`, 'BUILD_NOT_READY');
    }
    const stat = fs.statSync(build.artifactPath);
    void reply
      .header('Content-Type', 'application/octet-stream')
      .header('Accept-Ranges', 'bytes')
      .header('Content-Disposition', `attachment; filename="${build.id as string}"`);
    // A resuming agent asks for the rest of the file (`Range: bytes=N-`), so
    // a dropped connection costs the missing bytes, not the whole build.
    const range = parseByteRange(req.headers.range, stat.size);
    if (range === 'unsatisfiable') {
      return reply.status(416).header('Content-Range', `bytes */${stat.size}`).send();
    }
    if (range) {
      return reply
        .status(206)
        .header('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`)
        .header('Content-Length', range.end - range.start + 1)
        .send(fs.createReadStream(build.artifactPath, { start: range.start, end: range.end }));
    }
    return reply.header('Content-Length', stat.size).send(fs.createReadStream(build.artifactPath));
  });

  /**
   * Live fetch progress for one build. Same `?token=` verification as the
   * other streams in this app — a browser WS upgrade can't carry an
   * Authorization header.
   */
  app.get('/:id/stream', { websocket: true }, (socket: WebSocket, req: FastifyRequest) => {
    const { id } = req.params as { id: string };
    const { token } = req.query as { token?: string };

    if (!token) {
      socket.close(4001, 'Missing token');
      return;
    }
    try {
      app.jwt.verify<JwtPayload>(token);
    } catch {
      socket.close(4001, 'Invalid token');
      return;
    }

    const unsubscribe = subscribeToBuildEvents(id, (event) => socket.send(JSON.stringify(event)));
    socket.on('close', unsubscribe);
  });

  /**
   * Removes the local artifact, keeping the record.
   *
   * DELETE on the build would imply the record goes too; it does not — the
   * version stays visible in the catalog and can be re-fetched, which is the
   * same `purged` transition retention already uses.
   */
  app.post('/:id/purge', { preHandler: app.requireRole('operator', 'admin') }, async (req) => {
    const { id } = req.params as { id: string };
    // BuildNotPurgeableError is a typed ConflictError now — the global error
    // handler maps it, so no local catch is needed.
    const build = await purgeBuildArtifact(id);
    if (!build) throw new NotFoundError('Build not found');
    return build;
  });

  /**
   * Re-downloads a purged build's artifact from its original source.
   *
   * A purged build keeps its record — project, version and the URL it came
   * from — so getting the file back needs no new input. Without this, "remove
   * local copy" was effectively permanent and the dialog's promise that it
   * "can be fetched again" was untrue.
   */
  app.post('/:id/refetch', { preHandler: app.requireRole('operator', 'admin') }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const build = await getBuild(id);
    if (!build) throw new NotFoundError('Build not found');
    if (build.status === 'ready') {
      throw new ConflictError('This build is already on disk.', 'ALREADY_READY');
    }
    if (!build.artifactUrl) {
      // Nothing records where it came from, so there is nowhere to fetch from.
      throw new ConflictError('This build has no source URL to re-fetch from.', 'NO_SOURCE');
    }

    try {
      const refetched = await refetchBuild(app.config, build);
      return refetched;
    } catch (err) {
      req.log.error(err, 'Build re-fetch failed');
      return reply
        .status(502)
        .send({ code: 'BUILD_FETCH_FAILED', message: err instanceof Error ? err.message : 'Build re-fetch failed' });
    }
  });

  app.post(
    '/',
    {
      preHandler: app.requireRole('operator', 'admin'),
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const body = triggerBody.safeParse(req.body);
      if (!body.success) {
        throw new ValidationError(body.error.message);
      }
      if (app.config.build.provider === 'url' && !body.data.artifactUrl) {
        throw new ValidationError("artifactUrl is required when build.provider is 'url'");
      }
      // Outside the try below: a bad variant is the caller's 400, not a failed fetch's 502.
      const input = { ...body.data, variant: resolveBuildVariant(app.config, body.data.project, body.data.variant) };
      try {
        // Default stays synchronous — the response is the finished, checksummed
        // build, which is what existing callers (and the E2E suite) rely on.
        // `async: true` returns as soon as the row exists so a client can watch
        // the transfer over /:id/stream; awaiting a multi-hundred-MB download
        // leaves no window to observe progress and risks a request timeout.
        if (body.data.async) {
          const { build, completed } = await startBuildFetch(app.config, input);
          completed.catch((err: unknown) => {
            // runFetch already recorded 'corrupt' and published the failure;
            // this only stops an unhandled rejection.
            req.log.error(err, `Background build fetch failed for ${build.id as string}`);
          });
          return reply.status(202).send(build);
        }
        const build = await triggerBuildFetch(app.config, input);
        return reply.status(201).send(build);
      } catch (err) {
        req.log.error(err, 'Build fetch failed');
        return reply
          .status(502)
          .send({ code: 'BUILD_FETCH_FAILED', message: err instanceof Error ? err.message : 'Build fetch failed' });
      }
    },
  );
};
