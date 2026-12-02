import { expireDeviceJobs, sweepJobArtifacts } from './modules/device-jobs/device-jobs.service';
import { releaseFinishedUninstallLocks } from './modules/device-installs/uninstall-runs.service';
import { tickSchedules, defaultFire, defaultPrewarm } from './modules/schedules/schedules.service';
import { releaseFinishedInstallLocks } from './modules/device-installs/install-runs.service';
import { buildApp } from './app';
import { connectDB } from './db/connection';
import mongoose from 'mongoose';
import { env } from './config/env';
import { loadEffectiveConfig } from './config/config.service';
import {
  markStaleHostsOffline,
  failWorkStrandedOnOfflineHosts,
  HOST_STALE_CHECK_INTERVAL_MS,
} from './modules/hosts/hosts.service';
import {
  recoverOrphanedRuns,
  sweepStaleCacheSnapshots,
  cleanupSharedReposAtBoot,
  sweepFinishedWorkspaces,
  dispatchQueuedRuns,
  releaseLocksOfEndedRuns,
  QUEUE_DISPATCH_INTERVAL_MS,
} from './modules/execution/execution.service';
import {
  computeDailyAggregates,
  computeWeeklyAggregates,
  ANALYTICS_RECOMPUTE_INTERVAL_MS,
  WEEKLY_RECOMPUTE_INTERVAL_MS,
} from './modules/analytics/analytics.service';
import { runBuildGc, recoverOrphanedBuilds, retireLegacyBuildIndexes, BUILD_GC_INTERVAL_MS } from './modules/builds/builds.service';
import { releaseExpiredLocks, DEVICE_LOCK_SWEEP_INTERVAL_MS } from './modules/devices/devices.service';
import { streamingService, recoverOrphanedStreamSessions } from './modules/streaming/streaming.service';
import { shutdownAppiumServers } from './modules/execution/appium.service';
import { agentTokenIsConfigured } from './modules/agent-auth/agent-auth';
import dynamicImport from './common/dynamic-import';
import {
  acquireHubLease,
  describeHolder,
  HUB_LEASE_RENEW_MS,
  releaseHubLease,
  renewHubLease,
} from './modules/hosts/hub-lease';
import type * as MongooseIndexGuard from 'mongoose-index-guard';

const SCHEDULER_TICK_MS = 60_000;

async function start(): Promise<void> {
  let config;
  try {
    config = await loadEffectiveConfig(env.ORG_CONFIG_PATH, env.PROJECT_CONFIG_PATH, {
      hubAppiumHost: env.HUB_APPIUM_HOST,
      warn: (message) => console.warn(`⚠️ Config: ${message}`),
    });
  } catch (err) {
    console.error(`❌ Invalid config: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  // Fail closed in production: unauthenticated agent endpoints let anyone
  // register phantom devices, or claim a real machineId and report zero
  // devices to take that lab offline and release its locks.
  if (!agentTokenIsConfigured()) {
    if (env.NODE_ENV === 'production') {
      console.error(
        '❌ AGENT_TOKEN is required in production: without it, POST /api/hosts/heartbeat and ' +
          '/api/devices/sync are open to anyone who can reach this server. Generate one with ' +
          '`openssl rand -hex 32` and set it on the hub and every agent.',
      );
      process.exit(1);
    }
  }

  const app = await buildApp(config);

  if (!agentTokenIsConfigured()) {
    app.log.warn(
      'AGENT_TOKEN is not set — POST /api/hosts/heartbeat and /api/devices/sync are UNAUTHENTICATED. ' +
        'Acceptable for local development only; the server refuses to start like this in production.',
    );
  }

  try {
    await connectDB();
    app.log.info(`Connected to MongoDB`);
  } catch (err) {
    app.log.error(err, 'Failed to connect to MongoDB');
    process.exit(1);
  }

  // Fail fast on a broken index rather than serving traffic without the
  // uniqueness guarantees the app assumes. Real incident: a dropped DB lost
  // its unique index, duplicate registrations silently returned 201, and the
  // next restart's index rebuild failed on those duplicates with nothing in
  // the logs (see docs/LESSONS.md, 2026-08-23). ensureIndexes throws by
  // default rather than swallowing a build failure the way Mongoose's own
  // background index build does.
  try {
    // ESM-only package, dynamically imported — same workaround as
    // layered-config-ts and fastify-auth-kit (this backend is CommonJS).
    // Uses dynamicImport(), not raw `await import(...)`: tsc rewrites a
    // literal dynamic import to `require()` when compiling to CommonJS,
    // which breaks precisely this case (see common/dynamic-import.ts).
    const retired = await retireLegacyBuildIndexes();
    if (retired.length > 0) app.log.info(`Dropped index(es) the Build model replaced: ${retired.join(', ')}`);
    const { ensureIndexes } = await dynamicImport<typeof MongooseIndexGuard>('mongoose-index-guard');
    await ensureIndexes(mongoose);
  } catch (err) {
    app.log.error(err instanceof Error ? err.message : err, 'Index build failed');
    process.exit(1);
  }

  // Before any recovery: recovery fails every run left in flight, and a run
  // in flight under another live hub on this database is not orphaned.
  const lease = await acquireHubLease((msg) => app.log.warn(msg));
  if (!lease.ok) {
    app.log.error(
      `Another hub is running on this database (${describeHolder(lease.holder)}). ` +
        'Two hubs would fail each other\'s runs and dispatch the same queue twice. ' +
        'Stop the other hub, or point this one at a different database (MONGODB_URI).',
    );
    process.exit(1);
  }
  const hubInstanceId = lease.instanceId;

  const recovered = await recoverOrphanedRuns(app.config.appium);
  if (recovered > 0) {
    app.log.warn(`Recovered ${recovered} execution run(s) left mid-flight by a previous restart`);
  }
  const staleGitLocks = await cleanupSharedReposAtBoot().catch(() => 0);
  if (staleGitLocks > 0) {
    app.log.warn(`Removed ${staleGitLocks} stale git lock file(s) left in shared repos by a previous crash`);
  }
  const sweptSnapshots = await sweepStaleCacheSnapshots();
  if (sweptSnapshots > 0) {
    app.log.warn(`Removed ${sweptSnapshots} half-written npm cache snapshot(s) left by a previous crash`);
  }

  // Same reasoning as the runs above, for captures: a capture's liveness is
  // in-process memory that died with the previous process, but its
  // StreamSession row survived still claiming `active` — and those rows are
  // what the per-host capture cap counts, so leaving them would eventually
  // refuse every new stream on the host.
  const staleStreams = await recoverOrphanedStreamSessions();
  if (staleStreams > 0) {
    app.log.warn(`Cleared ${staleStreams} stream session(s) left active by a previous restart`);
  }

  // And the same again for builds. `recoverOrphanedBuilds` existed, documented
  // its own contract ("call once at server startup, before accepting
  // traffic"), and was never actually called from anywhere — so a restart
  // mid-download left the row at `downloading`, which holds the
  // `one_inflight_fetch_per_version` index entry and permanently blocked
  // every future fetch of that version. Verified 2026-09-22: repeated fetch
  // attempts kept returning the same wedged row with downloadedBytes 0
  // instead of ever downloading anything.
  const staleBuilds = await recoverOrphanedBuilds();
  if (staleBuilds > 0) {
    app.log.warn(`Recovered ${staleBuilds} build(s) left mid-download by a previous restart`);
  }

  // Runs clean up their own workspace now, but nothing had cleared the backlog
  // from before that existed — each one holding a clone plus a copied
  // node_modules. Ordered after recovery so runs it just marked failed are
  // swept in the same pass.
  const swept = await sweepFinishedWorkspaces();
  if (swept > 0) {
    app.log.info(`Reclaimed ${swept} finished execution workspace(s)`);
  }

  const address = await app.listen({ port: env.API_PORT, host: '0.0.0.0' });
  app.log.info(`Mobile Hub backend listening at ${address}`);

  /**
   * Runs a periodic task once now, then on its interval.
   *
   * `setInterval` alone only fires after a full period has elapsed, so any
   * job whose interval is longer than this process's typical uptime never
   * runs at all — every restart puts the first tick back a full period. That
   * was real, not theoretical: daily analytics (hourly) and build GC (hourly)
   * silently never ran in development, and weekly analytics (24h) would never
   * run in any deployment that ships more than once a day. Found 2026-09-22
   * because the analytics page read "recomputed hourly" above data that was
   * 21 hours stale.
   *
   * The short sweeps (stale hosts, lock expiry, queue dispatch) were never
   * affected — their periods are seconds — but they go through here too so
   * there is one scheduling rule in this file rather than two.
   */
  function runNowAndEvery(task: () => void, intervalMs: number): ReturnType<typeof setInterval> {
    task();
    return setInterval(task, intervalMs);
  }

  const staleHostInterval = runNowAndEvery(() => {
    markStaleHostsOffline()
      .then(({ hosts, devices, abandonedInstalls }) => {
        if (hosts > 0) {
          app.log.warn(
            `${hosts} host(s) stopped heartbeating; took ${devices} device(s) offline with them` +
              (abandonedInstalls > 0 ? `, and failed ${abandonedInstalls} install/uninstall target(s) they abandoned` : ''),
          );
        }
      })
      .catch((err: unknown) => {
        app.log.error(err, 'Failed to mark stale hosts offline');
      });
    sweepJobArtifacts().catch((err: unknown) => app.log.error(err, 'Device job file sweep failed'));
    expireDeviceJobs()
      .then(({ timedOut, interrupted }) => {
        if (timedOut + interrupted > 0) app.log.warn(`Device jobs: ${timedOut} timed out, ${interrupted} interrupted`);
      })
      .catch((err: unknown) => {
        app.log.error(err, 'Device job expiry sweep failed');
      });
    releaseFinishedUninstallLocks()
      .then((released) => {
        if (released > 0) app.log.warn(`Released ${released} device lock(s) held by uninstalls that had already ended`);
      })
      .catch((err: unknown) => {
        app.log.error(err, 'Uninstall lock sweep failed');
      });
    releaseFinishedInstallLocks()
      .then((released) => {
        if (released > 0) app.log.warn(`Released ${released} device lock(s) held by installs that had already ended`);
      })
      .catch((err: unknown) => {
        app.log.error(err, 'Install lock sweep failed');
      });
    failWorkStrandedOnOfflineHosts()
      .then((failed) => {
        if (failed > 0) app.log.warn(`Failed ${failed} queued install/uninstall target(s) stranded on hosts offline > 3 min`);
      })
      .catch((err: unknown) => {
        app.log.error(err, 'Failed to fail stranded install work');
      });
  }, HOST_STALE_CHECK_INTERVAL_MS);

  // Reaps captures whose last viewer left more than the grace period ago.
  streamingService.startIdleSweeper((err) => app.log.error(err, 'Stream idle sweep failed'));

  // Each optional module's timer checks its feature toggle per tick (config
  // is reloadable), so switching a module off stops its work, not just its routes.
  const analyticsInterval = runNowAndEvery(() => {
    if (!app.config.features.analytics) return;
    computeDailyAggregates().catch((err: unknown) => {
      app.log.error(err, 'Failed to recompute daily analytics aggregates');
    });
  }, ANALYTICS_RECOMPUTE_INTERVAL_MS);

  // The current ISO week only changes as today's runs land in it, so a daily
  // cadence keeps it current without the hourly churn daily aggregates need.
  const weeklyAnalyticsInterval = runNowAndEvery(() => {
    if (!app.config.features.analytics) return;
    computeWeeklyAggregates().catch((err: unknown) => {
      app.log.error(err, 'Failed to recompute weekly analytics aggregates');
    });
  }, WEEKLY_RECOMPUTE_INTERVAL_MS);

  // Keeps BUILDS_DIR from growing forever — see builds.service.ts's
  // runBuildGc doc comment for the retention policy itself.
  // `app.config`, not the boot-time `config` local: config is reloadable at
  // runtime (POST /api/config/reload), and an interval closing over the
  // original object would keep sweeping to a retention policy the operator
  // already changed — the exact stale-derivation trap docs/TODO.md flagged.
  const buildGcInterval = runNowAndEvery(() => {
    runBuildGc(app.config)
      .then(({ purged, failures }) => {
        if (purged > 0) app.log.info(`Build GC purged ${purged} old build artifact(s)`);
        for (const f of failures) app.log.error(`Build GC failed to remove ${f.buildId}: ${f.reason}`);
      })
      .catch((err: unknown) => {
        app.log.error(err, 'Build GC sweep failed');
      });
  }, BUILD_GC_INTERVAL_MS);

  // The *online* counterpart to markStaleHostsOffline above: releases a lock
  // whose holder crashed or walked away while the device kept heartbeating,
  // so it never went offline and that sweep never touched it.
  const deviceLockSweepInterval = runNowAndEvery(() => {
    releaseExpiredLocks(app.config.devices.lockTtlMinutes)
      .then(async (released) => {
        if (released > 0) app.log.info(`Released ${released} expired device lock(s)`);
        const orphaned = await releaseLocksOfEndedRuns();
        if (orphaned > 0) app.log.info(`Released ${orphaned} device lock(s) held for runs that had already ended`);
      })
      .catch((err: unknown) => {
        app.log.error(err, 'Device lock expiry sweep failed');
      });
  }, DEVICE_LOCK_SWEEP_INTERVAL_MS);

  // Starts whichever queued runs can now proceed — the counterpart to
  // triggerExecutionRun leaving a run `queued` instead of 409ing when its
  // device is busy. `app.config` is read fresh each tick (the getter/setter
  // decorator), so a config reload is honoured without restarting the sweep.
  const queueDispatchInterval = runNowAndEvery(() => {
    if (!app.config.features.execution) return;
    dispatchQueuedRuns(app.config).catch((err: unknown) => {
      app.log.error(err, 'Queued-run dispatch failed');
    });
  }, QUEUE_DISPATCH_INTERVAL_MS);

  // Recurring runs. Behind a server-side switch (SCHEDULER_ENABLED) and the
  // execution toggle, both read per tick; each fire is claimed atomically in
  // tickSchedules, so overlapping ticks or a second hub never double-fire.
  const fireScheduled = defaultFire(() => app.config);
  const schedulerInterval = runNowAndEvery(() => {
    if (!env.SCHEDULER_ENABLED || !app.config.features.execution) return;
    tickSchedules({ now: () => Date.now(), fire: fireScheduled, prewarm: defaultPrewarm })
      .then(({ fired, prewarmed }) => {
        if (fired > 0) app.log.info(`Scheduler fired ${fired} schedule(s)`);
        if (prewarmed > 0) app.log.info(`Scheduler pre-warmed the app for ${prewarmed} upcoming schedule(s)`);
      })
      .catch((err: unknown) => {
        app.log.error(err, 'Scheduler tick failed');
      });
  }, SCHEDULER_TICK_MS);

  const shutdown = async (signal: string) => {
    // Node cannot see which process sent a signal; log what tells the cases
    // apart: the parent (a supervisor, a terminal, a container init), how long
    // this process ran, and whether a service manager launched it.
    app.log.info(
      {
        signal,
        pid: process.pid,
        parentPid: process.ppid,
        uptimeSeconds: Math.round(process.uptime()),
        underSystemd: Boolean(process.env.INVOCATION_ID),
        underPm2: process.env.pm_id !== undefined,
      },
      `${signal} received — shutting down`,
    );
    clearInterval(staleHostInterval);
    clearInterval(analyticsInterval);
    clearInterval(weeklyAnalyticsInterval);
    clearInterval(buildGcInterval);
    clearInterval(deviceLockSweepInterval);
    clearInterval(queueDispatchInterval);
    clearInterval(schedulerInterval);
    clearInterval(leaseInterval);
    // No capture process may outlive the server.
    await streamingService.shutdown();
    // Same rule as captures: a server this process started must not outlive it.
    await shutdownAppiumServers();
    await app.close();
    // Last, so no other hub starts while this one still has work in hand.
    await releaseHubLease(hubInstanceId).catch(() => undefined);
    process.exit(0);
  };

  // Lost means another hub decided this one was dead (it stalled past the
  // lease, e.g. a suspended laptop) and took over: carrying on would be two hubs.
  let leaseLost = false;
  const leaseInterval = setInterval(() => {
    renewHubLease(hubInstanceId)
      .then((held) => {
        if (held || leaseLost) return;
        leaseLost = true;
        app.log.error('Another hub took over this database while this one was unresponsive; stopping this hub');
        void shutdown('HUB_LEASE_LOST');
      })
      .catch((err: unknown) => app.log.error(err, 'Hub lease renewal failed'));
  }, HUB_LEASE_RENEW_MS);

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void start();
