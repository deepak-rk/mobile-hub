import * as fs from 'fs';
import * as path from 'path';
import { FastifyPluginAsync } from 'fastify';
import { Schema, model } from 'mongoose';
import { z } from 'zod';
import { env } from '../../config/env';
import { NotFoundError, ValidationError } from '../../common/errors/app-error';
import { requireAgentToken, AGENT_TRAFFIC_LOG_LEVEL } from '../agent-auth/agent-auth';
import { ExecutionRun } from '../execution/execution-run.model';
import { Host } from '../hosts/host.model';

/**
 * Agent releases and rollout. `scripts/pack-agent.mjs` builds a release
 * tarball and records it, with its SHA256, in AGENT_RELEASES_DIR/manifest.json.
 * An admin picks the version every agent should run ("sync all" picks the
 * newest); each heartbeat then offers that release to its host, and the
 * host's agent installs it, verifies it and restarts into it on trial (see
 * agent/self-update.ts and agent/agent-launcher.ts).
 */

const releaseSchema = z.object({
  version: z.string().regex(/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/),
  file: z.string().regex(/^agent-[0-9A-Za-z.+_-]+\.tgz$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
  builtAt: z.string().optional(),
});
export type AgentRelease = z.infer<typeof releaseSchema>;

/** The releases on disk, oldest first. A missing or unreadable manifest is none. */
export function listReleases(dir = env.AGENT_RELEASES_DIR): AgentRelease[] {
  if (!dir) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as unknown;
    return z.array(releaseSchema).parse(raw);
  } catch {
    return [];
  }
}

interface IRollout {
  _id: string;
  desiredVersion: string | null;
  setBy: string | null;
  updatedAt: Date;
}
const AgentRollout = model<IRollout>(
  'AgentRollout',
  new Schema<IRollout>(
    { _id: { type: String }, desiredVersion: { type: String, default: null }, setBy: { type: String, default: null } },
    { timestamps: { createdAt: false, updatedAt: true } },
  ),
);

export async function getDesiredVersion(): Promise<string | null> {
  const doc = await AgentRollout.findById('global').lean();
  return doc?.desiredVersion ?? null;
}

export async function setDesiredVersion(version: string | null, setBy: string): Promise<string | null> {
  if (version !== null && !listReleases().some((r) => r.version === version)) {
    throw new ValidationError(`No agent release ${version} on the hub.`);
  }
  await AgentRollout.updateOne({ _id: 'global' }, { $set: { desiredVersion: version, setBy } }, { upsert: true });
  return version;
}

const IN_FLIGHT = ['queued', 'preparing', 'running'];

/**
 * The release a host's agent should move to, or null: none desired, it
 * already runs it, or it is busy. A host with a run in flight is not offered
 * an update, since restarting the agent would cut the run's device off.
 */
export async function agentUpdateFor(machineId: string, agentVersion: string): Promise<AgentRelease | null> {
  // No releases configured (the usual case): nothing to offer, and no query.
  const releases = listReleases();
  if (releases.length === 0) return null;
  const desired = await getDesiredVersion();
  if (!desired || desired === agentVersion) return null;
  const release = releases.find((r) => r.version === desired);
  if (!release) return null;
  const busy = await ExecutionRun.exists({ machineId, status: { $in: IN_FLIGHT } });
  return busy ? null : release;
}

export const agentReleasesRoutes: FastifyPluginAsync = async (app) => {
  // Reads are public, as everywhere on the hub: the list, the desired version, and who runs what.
  app.get('/', async () => {
    const [desired, hosts] = await Promise.all([
      getDesiredVersion(),
      Host.find({}, { machineId: 1, hostname: 1, agentVersion: 1, lastHeartbeatAt: 1, versionHistory: { $slice: 5 } }).lean(),
    ]);
    return { releases: listReleases(), desired, hosts };
  });

  app.put('/desired', { preHandler: app.requireRole('admin') }, async (req) => {
    const body = z.object({ version: z.string().nullable() }).safeParse(req.body);
    if (!body.success) throw new ValidationError(body.error.message);
    const user = req.user as { sub?: string; email?: string } | undefined;
    return { desired: await setDesiredVersion(body.data.version, user?.email ?? user?.sub ?? 'admin') };
  });

  // The tarball, to agents only. Served by name from the manifest, never by a path from the request.
  app.get('/files/:file', { preHandler: requireAgentToken, logLevel: AGENT_TRAFFIC_LOG_LEVEL }, async (req, reply) => {
    const { file } = req.params as { file: string };
    const release = listReleases().find((r) => r.file === file);
    if (!release || !env.AGENT_RELEASES_DIR || !fs.existsSync(path.join(env.AGENT_RELEASES_DIR, release.file))) {
      throw new NotFoundError('No such agent release.', 'RELEASE_UNAVAILABLE');
    }
    const file_ = path.join(env.AGENT_RELEASES_DIR, release.file);
    return reply
      .header('content-type', 'application/gzip')
      .header('content-length', String(fs.statSync(file_).size))
      .send(fs.createReadStream(file_));
  });

  // The installer itself, for a host with nothing on it yet (see agent/release-install.ts).
  app.get('/install-agent.js', async (_req, reply) => {
    const compiled = path.join(__dirname, '..', '..', 'agent', 'release-install.js');
    if (!fs.existsSync(compiled)) throw new NotFoundError('The hub was not built (npm run build); no installer to serve.', 'INSTALLER_UNAVAILABLE');
    return reply.header('content-type', 'text/javascript').send(fs.createReadStream(compiled));
  });
};
