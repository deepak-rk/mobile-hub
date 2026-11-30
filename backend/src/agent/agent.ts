import type { AgentRelease } from './release-install';

import { DeviceDiscovery, DiscoveredDevice } from './device-discovery';
import type { Toolchain } from './toolchain';
import type { DeviceHealth } from './device-health';
import type { PrestageBuild } from './hub-client';

const TOOLCHAIN_REFRESH_MS = 10 * 60_000;
const DEVICE_HEALTH_REFRESH_MS = 60_000;
import { HubClient, HostCapabilities, PendingInstall, PendingUninstall, PendingAppiumRequest } from './hub-client';
import { runInstall } from './installer';
import { runUninstall } from './uninstaller';
import { collectDiagnostics, createCpuSampler } from './diagnostics';
import { AGENT_PROTOCOL_VERSION } from '../common/agent-protocol';
import { ensureLocalAppiumServer, assertDriverInstalled, shutdownLocalAppiumServers } from './appium-runner';
import { StreamRelay } from './stream-runner';
import { runDeviceAction } from './device-actions';

/** How long before a failed self-update to the same version is tried again. */
const UPDATE_RETRY_MS = 10 * 60_000;

/** How long one long-poll for device jobs waits on the hub. */
const DEVICE_JOB_WAIT_MS = 20_000;
/** Pause after a failed long-poll, so a hub outage is not a tight loop. */
const DEVICE_JOB_RETRY_MS = 5_000;

export interface AgentOptions {
  machineId: string;
  hostname: string;
  os: 'darwin' | 'linux' | 'win32';
  /** Caches a build ahead of an install; omitted in tests that do not care. */
  prestageBuild?: (hub: HubClient, build: PrestageBuild) => Promise<unknown>;
  /** Installs an offered release and restarts into it; set only for an agent installed as a release. */
  selfUpdate?: (release: AgentRelease) => Promise<void>;
  /** Reads one Android device's health snapshot; omitted in tests that do not care. */
  collectDeviceHealth?: (udid: string) => Promise<DeviceHealth>;
  /** Reads tool versions for the heartbeat; omitted in tests that do not care. */
  collectToolchain?: () => Promise<Toolchain>;
  agentVersion: string;
  capabilities: HostCapabilities;
  pollIntervalMs: number;
  discovery: DeviceDiscovery;
  hub: HubClient;
  /** Only exercised when the hub's appium.remoteEnabled is on — see appium-runner.ts. */
  appiumHost: string;
  appiumBasePort: number;
  log?: (level: 'info' | 'warn' | 'error', msg: string) => void;
}

export interface TickResult {
  devices: DiscoveredDevice[];
  upserted: number;
  markedOffline: number;
}

/**
 * The host-side loop: discover what's attached, tell the hub, repeat.
 *
 * Deliberately dumb and stateless — the hub owns all reconciliation
 * (`syncDevices` marks anything no longer reported as offline and releases
 * its locks). The agent's only job is to report the truth about this host,
 * so an agent restart or a missed poll self-heals on the next tick.
 */
export class DeviceAgent {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private consecutiveFailures = 0;
  // Keyed by `${installRunId}:${deviceUdid}` — the same pending target can
  // reappear on consecutive heartbeat responses until the hub sees a
  // non-'queued' report for it, so this guards against starting it twice
  // while the first attempt is still in flight.
  private readonly inFlightInstalls = new Set<string>();
  private updating = false;
  private failedUpdate: { version: string; at: number } | null = null;
  // Same guard, same reason, for uninstalls — a distinct set because the two
  // key spaces (`installRunId:udid` vs `uninstallRunId:udid`) are otherwise
  // indistinguishable and a collision would silently drop a real re-poll.
  private readonly inFlightUninstalls = new Set<string>();
  /** Each device's platform as last discovered: an uninstall names only the device, and iOS removes apps differently. */
  private readonly platformOf = new Map<string, 'android' | 'ios'>();
  // Same guard, same reason, for Appium requests — a device whose server is
  // still starting must not have a second start attempt fired at it on the
  // next heartbeat before the first one resolves.
  private readonly inFlightAppiumRequests = new Set<string>();
  // Reconciled against a desired-state list each tick rather than guarded by
  // an in-flight set the way the above are — see stream-runner.ts's own doc
  // comment for why streaming's start/stop shape differs from a one-shot
  // request.
  private readonly streamRelay = new StreamRelay(undefined, (level, msg) => this.log(level, msg));
  // Device actions run one at a time per phone, in the order they were sent
  // (a tap then a swipe must not race), but never hold up another phone.
  private readonly deviceQueues = new Map<string, Promise<void>>();

  constructor(private readonly opts: AgentOptions) {}

  private log(level: 'info' | 'warn' | 'error', msg: string): void {
    (this.opts.log ?? ((l, m) => console[l === 'info' ? 'log' : l](m)))(level, msg);
  }

  private readonly sampleCpu = createCpuSampler();
  private warnedProtocol: number | null = null;

  /** Logged once per hub version seen, not on every heartbeat. */
  private warnOnProtocolMismatch(hubProtocolVersion: number | undefined): void {
    if (hubProtocolVersion === undefined || hubProtocolVersion === AGENT_PROTOCOL_VERSION) return;
    if (this.warnedProtocol === hubProtocolVersion) return;
    this.warnedProtocol = hubProtocolVersion;
    const which = hubProtocolVersion > AGENT_PROTOCOL_VERSION ? 'this agent is older; update it' : 'the hub is older; update the hub';
    console.warn(`⚠️ Protocol mismatch: hub speaks ${hubProtocolVersion}, this agent ${AGENT_PROTOCOL_VERSION} (${which}).`);
  }

  private prestaged = new Set<string>();

  /**
   * Downloads builds the hub suggests into the local cache, in the
   * background, each at most once per agent run (a failure is logged and not
   * retried until the agent restarts; the install itself still downloads
   * whatever it needs). The cache check makes an already-cached build free.
   */
  private startPrestaging(builds: PrestageBuild[]): void {
    const prestage = this.opts.prestageBuild;
    if (!prestage) return;
    for (const b of builds) {
      if (this.prestaged.has(b.buildId)) continue;
      this.prestaged.add(b.buildId);
      void prestage(this.opts.hub, b).catch((err: unknown) =>
        this.log('warn', `pre-staging build ${b.buildId} failed: ${err instanceof Error ? err.message : String(err)}`),
      );
    }
  }

  private deviceHealth = new Map<string, DeviceHealth>();
  private healthAt = new Map<string, number>();
  private healthInFlight = new Set<string>();

  /**
   * Health snapshots for Android devices, about once a minute each, in the
   * background (four adb reads per device must not slow the heartbeat). A
   * device that left is forgotten, so a stale snapshot is never re-sent.
   */
  private refreshDeviceHealth(devices: Array<{ udid: string; platform: string }>): void {
    const collect = this.opts.collectDeviceHealth;
    const present = new Set(devices.map((d) => d.udid));
    for (const udid of [...this.deviceHealth.keys()]) if (!present.has(udid)) this.deviceHealth.delete(udid);
    if (!collect) return;
    for (const d of devices) {
      if (d.platform !== 'android' || this.healthInFlight.has(d.udid)) continue;
      if (Date.now() - (this.healthAt.get(d.udid) ?? 0) < DEVICE_HEALTH_REFRESH_MS) continue;
      this.healthInFlight.add(d.udid);
      void collect(d.udid)
        .then((h) => {
          if (present.has(d.udid)) this.deviceHealth.set(d.udid, h);
          this.healthAt.set(d.udid, Date.now());
        })
        .catch((err: unknown) => this.log('error', `health of ${d.udid} failed: ${err instanceof Error ? err.message : String(err)}`))
        .finally(() => this.healthInFlight.delete(d.udid));
    }
  }

  private toolchain: Toolchain | null = null;
  private toolchainAt = 0;
  private toolchainInFlight = false;

  /**
   * Re-reads tool versions at most every 10 min, in the background: the
   * probes take seconds and must never delay a heartbeat, which sends the
   * last result it has.
   */
  private refreshToolchain(): void {
    const collect = this.opts.collectToolchain;
    if (!collect || this.toolchainInFlight || Date.now() - this.toolchainAt < TOOLCHAIN_REFRESH_MS) return;
    this.toolchainInFlight = true;
    void collect()
      .then((t) => {
        this.toolchain = t;
        this.toolchainAt = Date.now();
      })
      .catch((err: unknown) => this.log('error', `toolchain probe failed: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => {
        this.toolchainInFlight = false;
      });
  }

  /** One discover-and-report cycle. Exposed so it can be driven directly in tests. */
  async tick(): Promise<TickResult> {
    const devices = await this.opts.discovery.discover();
    for (const d of devices) this.platformOf.set(d.udid, d.platform);

    // Heartbeat first: a host with zero devices must still show as online,
    // otherwise an empty lab looks like a dead agent.
    const { pendingInstalls, pendingUninstalls, pendingAppiumRequests, desiredStreamCaptures, hubProtocolVersion, prestageBuilds, agentUpdate } =
      await this.opts.hub.heartbeat({
        machineId: this.opts.machineId,
        hostname: this.opts.hostname,
        os: this.opts.os,
        agentVersion: this.opts.agentVersion,
        capabilities: this.opts.capabilities,
        diagnostics: await collectDiagnostics(this.sampleCpu),
        protocolVersion: AGENT_PROTOCOL_VERSION,
        ...(this.toolchain ? { toolchain: this.toolchain } : {}),
      });
    this.refreshToolchain();
    this.warnOnProtocolMismatch(hubProtocolVersion);
    this.startPendingInstalls(pendingInstalls);
    this.startPrestaging(prestageBuilds ?? []);
    this.startPendingUninstalls(pendingUninstalls);
    this.startPendingAppiumRequests(pendingAppiumRequests);
    this.streamRelay.reconcile(this.opts.hub, this.opts.machineId, desiredStreamCaptures);
    this.maybeSelfUpdate(agentUpdate ?? null);

    this.refreshDeviceHealth(devices);
    const { upserted, markedOffline } = await this.opts.hub.syncDevices(
      this.opts.machineId,
      devices.map((d) => {
        const health = this.deviceHealth.get(d.udid);
        return health ? { ...d, health } : d;
      }),
    );
    return { devices, upserted, markedOffline };
  }

  /**
   * Moves to the release the hub offers, once nothing is in flight on this
   * host (the hub already holds the offer back while a run is going). Only
   * when the agent was installed as a release (`selfUpdate` set); a dev
   * agent run from a checkout ignores offers. One attempt at a time; a
   * failed attempt is retried on a later heartbeat.
   */
  private maybeSelfUpdate(release: AgentRelease | null): void {
    const update = this.opts.selfUpdate;
    if (!update || !release || release.version === this.opts.agentVersion || this.updating) return;
    // A version that just failed (or failed its trial here) is not retried every heartbeat.
    if (this.failedUpdate?.version === release.version && Date.now() - this.failedUpdate.at < UPDATE_RETRY_MS) return;
    if (this.inFlightInstalls.size > 0 || this.inFlightUninstalls.size > 0) return;
    this.updating = true;
    this.log('info', `moving to agent release ${release.version}`);
    void update(release)
      .catch((err: unknown) => {
        this.failedUpdate = { version: release.version, at: Date.now() };
        this.log('error', `self-update to ${release.version} failed: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => (this.updating = false));
  }

  /**
   * Kicks off any newly-seen pending installs in the background — NOT
   * awaited, so a large APK download can't stall the next discover/heartbeat
   * cycle (which must keep running regardless of how long an install takes).
   */
  private startPendingInstalls(pendingInstalls: PendingInstall[]): void {
    for (const pending of pendingInstalls) {
      const key = `${pending.installRunId}:${pending.deviceUdid}`;
      if (this.inFlightInstalls.has(key)) continue;
      this.inFlightInstalls.add(key);

      void runInstall(this.opts.hub, pending)
        .catch((err: unknown) => {
          this.log('error', `install ${key} failed: ${err instanceof Error ? err.message : String(err)}`);
        })
        .finally(() => this.inFlightInstalls.delete(key));
    }
  }

  /** Same not-awaited, in-flight-guarded shape as startPendingInstalls. */
  private startPendingUninstalls(pendingUninstalls: PendingUninstall[]): void {
    for (const pending of pendingUninstalls) {
      const key = `${pending.uninstallRunId}:${pending.deviceUdid}`;
      if (this.inFlightUninstalls.has(key)) continue;
      this.inFlightUninstalls.add(key);

      void runUninstall(this.opts.hub, pending, undefined, this.platformOf.get(pending.deviceUdid) ?? 'android')
        .catch((err: unknown) => {
          this.log('error', `uninstall ${key} failed: ${err instanceof Error ? err.message : String(err)}`);
        })
        .finally(() => this.inFlightUninstalls.delete(key));
    }
  }

  /**
   * Same not-awaited, in-flight-guarded shape as installs/uninstalls above.
   * Starts (or adopts) this agent's own Appium server for the device, then
   * reports the endpoint back — the reply half of the heartbeat relay
   * `appium.service.ts#ensureRemoteAppiumServer` waits on hub-side.
   */
  private startPendingAppiumRequests(pendingAppiumRequests: PendingAppiumRequest[]): void {
    for (const pending of pendingAppiumRequests) {
      if (this.inFlightAppiumRequests.has(pending.deviceUdid)) continue;
      this.inFlightAppiumRequests.add(pending.deviceUdid);

      void (async () => {
        await assertDriverInstalled(pending.platform);
        const endpoint = await ensureLocalAppiumServer(pending.deviceUdid, {
          host: this.opts.appiumHost,
          basePort: this.opts.appiumBasePort,
        });
        await this.opts.hub.reportAppiumReady(this.opts.machineId, pending.deviceUdid, endpoint.host, endpoint.port);
      })()
        .catch((err: unknown) => {
          this.log(
            'error',
            `appium request for ${pending.deviceUdid} failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        })
        .finally(() => this.inFlightAppiumRequests.delete(pending.deviceUdid));
    }
  }

  async start(): Promise<void> {
    if (this.running) return;

    if (!(await this.opts.discovery.isAvailable())) {
      throw new Error(
        `Device discovery '${this.opts.discovery.name}' is not available on this host. ` +
          `For adb, install platform-tools and ensure \`adb\` is on PATH or set ADB_PATH. ` +
          `To run without any devices attached, set AGENT_DISCOVERY=synthetic.`,
      );
    }

    this.running = true;
    this.log('info', `agent started: machineId=${this.opts.machineId} discovery=${this.opts.discovery.name}`);
    void this.loop();
    void this.deviceJobLoop();
  }

  /** Long-polls the hub for device actions and runs each as it arrives. */
  private async deviceJobLoop(): Promise<void> {
    let failures = 0;
    while (this.running) {
      try {
        const job = await this.opts.hub.nextDeviceJob(this.opts.machineId, DEVICE_JOB_WAIT_MS);
        failures = 0;
        if (job) this.enqueueDeviceJob(job.deviceUdid, job._id, job.action);
      } catch (err) {
        failures += 1;
        if (failures === 1 || failures % 10 === 0) {
          this.log('warn', `device job poll failed (${failures} in a row): ${err instanceof Error ? err.message : String(err)}`);
        }
        await new Promise((resolve) => setTimeout(resolve, DEVICE_JOB_RETRY_MS));
      }
    }
  }

  private enqueueDeviceJob(udid: string, jobId: string, action: Parameters<typeof runDeviceAction>[1]): void {
    const prev = this.deviceQueues.get(udid) ?? Promise.resolve();
    const next = prev
      .then(async () => {
        const outcome = await runDeviceAction(udid, action, {
          uploadArtifact: (bytes) => this.opts.hub.uploadDeviceJobArtifact(jobId, bytes),
        });
        await this.opts.hub.reportDeviceJob(jobId, outcome);
      })
      .catch((err: unknown) => {
        this.log('error', `device job ${jobId} on ${udid}: ${err instanceof Error ? err.message : String(err)}`);
      });
    this.deviceQueues.set(udid, next);
    void next.finally(() => {
      if (this.deviceQueues.get(udid) === next) this.deviceQueues.delete(udid);
    });
  }

  private async loop(): Promise<void> {
    while (this.running) {
      try {
        const { devices, markedOffline } = await this.tick();
        if (this.consecutiveFailures > 0) {
          this.log('info', `hub reachable again after ${this.consecutiveFailures} failed attempt(s)`);
          this.consecutiveFailures = 0;
        }
        this.log(
          'info',
          `reported ${devices.length} device(s)${markedOffline > 0 ? `, ${markedOffline} marked offline` : ''}`,
        );
      } catch (err) {
        this.consecutiveFailures += 1;
        const msg = err instanceof Error ? err.message : String(err);
        // Keep going: a hub restart or a brief network blip must not require
        // someone to walk over to the host machine and restart the agent.
        // Only the first failure and every tenth are logged, so an overnight
        // outage doesn't produce a gigabyte of identical lines.
        if (this.consecutiveFailures === 1 || this.consecutiveFailures % 10 === 0) {
          this.log('warn', `poll failed (${this.consecutiveFailures} in a row): ${msg}`);
        }
      }

      await new Promise((resolve) => {
        this.timer = setTimeout(resolve, this.opts.pollIntervalMs);
      });
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    // Nothing here must outlive the process that owns it — a killed agent
    // must not leave adb/xcrun capturing for a hub that can no longer reach it.
    this.streamRelay.shutdown();
    // The same rule, for the Appium servers this agent spawned. The helper
    // existed and its own doc comment said "called on agent shutdown", but
    // nothing called it (found 2026-09-22) — so every agent restart orphaned
    // a live Appium process per device, each still holding its port and its
    // connection to that device. Awaited, unlike the stream relay's
    // synchronous teardown, because killing a server and confirming it
    // actually exited is async.
    await shutdownLocalAppiumServers();
    this.log('info', 'agent stopped');
  }
}
