import type { AgentRelease } from './release-install';
import type { DeviceAction } from '../common/device-actions';
import { downloadResumable, DownloadError, type ResumableDownloadOptions } from './resumable-download';
import type { Toolchain } from './toolchain';
import type { DeviceHealth } from './device-health';

/** A build the hub suggests caching ahead of an install. */
export interface PrestageBuild {
  buildId: string;
  sizeBytes: number | null;
  artifactUrl: string | null;
}
import { DiscoveredDevice } from './device-discovery';

export interface HostCapabilities {
  maxDevices: number;
  androidSupport: boolean;
  iosSupport: boolean;
}

export interface HostDiagnostics {
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
  nodeVersion: string | null;
  /** Busy % since the previous heartbeat; null on the first one (see `createCpuSampler`). */
  cpuPercent: number | null;
  cpuCount: number | null;
  memTotalBytes: number | null;
  memFreeBytes: number | null;
}

export interface PendingInstall {
  installRunId: string;
  deviceUdid: string;
  buildId: string;
  platform: 'android' | 'ios';
  sizeBytes: number | null;
  /** The build's original source, straight off the hub's `Build.artifactUrl` — see installer.ts's use of it. */
  artifactUrl: string | null;
  /**
   * Org-wide `devices.grantPermissionsOnInstall` toggle, carried per target
   * since the agent has no access to org config itself — only what the hub
   * tells it. Android only; see installer.ts's `grantRuntimePermissions`.
   */
  grantPermissions: boolean;
  /**
   * The package an earlier install of this same build was identified as, or
   * null. A same-version reinstall leaves the device's package table
   * unchanged, so the diff cannot name the package; this seeds it so the
   * install can still be verified and granted permissions. Absent from older
   * hubs.
   */
  knownPackage?: string | null;
}

export interface PendingUninstall {
  uninstallRunId: string;
  deviceUdid: string;
  packageName: string;
}

/** A device on this machine the hub is waiting on an Appium endpoint for — see appium-runner.ts. */
export interface PendingAppiumRequest {
  deviceUdid: string;
  platform: 'android' | 'ios';
}

export type StreamProtocol = 'mjpeg' | 'h264';

/** A device+protocol on this machine the hub currently wants frames relayed for — see stream-runner.ts. */
export interface DesiredStreamCapture {
  deviceUdid: string;
  protocol: StreamProtocol;
}

export type InstallTargetStatus =
  | 'queued'
  | 'downloading'
  | 'transferring'
  | 'installing'
  | 'granting-permissions'
  | 'done'
  | 'error';
export type UninstallTargetStatus = 'queued' | 'uninstalling' | 'done' | 'error';

export class HubError extends Error {
  constructor(
    public readonly status: number,
    public readonly endpoint: string,
    message: string,
  ) {
    super(`${endpoint} failed (${status}): ${message}`);
    this.name = 'HubError';
  }
}

const REQUEST_TIMEOUT_MS = 10_000;

/** A device action the hub queued for this host (`GET /api/device-jobs/next`). */
export interface PendingDeviceJob {
  _id: string;
  deviceUdid: string;
  action: DeviceAction;
}

/** Thin wrapper over the two endpoints an agent talks to. */
export class HubClient {
  /**
   * A per-agent credential's raw token, or the hub's shared AGENT_TOKEN as a
   * fallback — either is sent the same way (a Bearer header), so this class
   * doesn't need to know which. Omit only against a dev hub with no auth
   * configured at all.
   */
  constructor(
    private readonly baseUrl: string,
    private readonly agentToken?: string,
    /** Sent with target reports so the hub can tell this host's target from another host's same-udid one. */
    private readonly machineId?: string,
    /** Hash of this machine's OS id (`machine-identity.ts`), so the hub can refuse a second machine given the same id. */
    private readonly fingerprint?: string | null,
  ) {}

  private identityHeaders(): Record<string, string> {
    return {
      ...(this.agentToken ? { Authorization: `Bearer ${this.agentToken}` } : {}),
      ...(this.fingerprint ? { 'x-agent-fingerprint': this.fingerprint } : {}),
    };
  }

  private hostQuery(): string {
    return this.machineId ? `?machineId=${encodeURIComponent(this.machineId)}` : '';
  }

  async heartbeat(params: {
    machineId: string;
    hostname: string;
    os: 'darwin' | 'linux' | 'win32';
    agentVersion: string;
    capabilities: HostCapabilities;
    diagnostics?: HostDiagnostics;
    protocolVersion: number;
    toolchain?: Toolchain;
  }): Promise<{
    /** Absent from a hub that predates it. */
    hubProtocolVersion?: number;
    pendingInstalls: PendingInstall[];
    pendingUninstalls: PendingUninstall[];
    pendingAppiumRequests: PendingAppiumRequest[];
    desiredStreamCaptures: DesiredStreamCapture[];
    /** Absent from hubs that predate pre-staging. */
    prestageBuilds?: PrestageBuild[];
    /** A release to move to (see modules/agent-releases); absent or null when none. */
    agentUpdate?: AgentRelease | null;
  }> {
    // The response body used to be ignored entirely — reading pendingInstalls
    // (and, as of these fields, pendingUninstalls/pendingAppiumRequests/
    // desiredStreamCaptures) off it is additive, not a breaking change to
    // this call's contract.
    return this.post<{
      hubProtocolVersion?: number;
      pendingInstalls: PendingInstall[];
      pendingUninstalls: PendingUninstall[];
      pendingAppiumRequests: PendingAppiumRequest[];
      desiredStreamCaptures: DesiredStreamCapture[];
    }>('/api/hosts/heartbeat', params);
  }

  /**
   * Reports that this agent's own Appium server for `deviceUdid` is up and
   * answering at `host:port` — the reply to a `PendingAppiumRequest` seen on
   * a previous heartbeat. `machineId` travels as a query param (matching how
   * `requireAgentToken`'s scoping check reads it hub-side) since the body is
   * just the endpoint being reported, not this agent's own identity.
   */
  async reportAppiumReady(machineId: string, deviceUdid: string, host: string, port: number): Promise<void> {
    await this.post(`/api/hosts/appium-ready?machineId=${encodeURIComponent(machineId)}`, { deviceUdid, host, port });
  }

  /**
   * Relays one frame this agent captured locally for a device it owns — the
   * reply half of a `DesiredStreamCapture` seen on a heartbeat. Raw binary,
   * not JSON like every other call here: a frame is arbitrary image/video
   * bytes, not a value worth base64-inflating through `post`'s JSON body.
   */
  async postStreamFrame(machineId: string, deviceUdid: string, protocol: StreamProtocol, frame: Buffer): Promise<void> {
    const qs = new URLSearchParams({ machineId, deviceUdid, protocol }).toString();
    const res = await fetch(`${this.baseUrl}/api/hosts/stream-frame?${qs}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        ...this.identityHeaders(),
      },
      body: frame,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new HubError(res.status, '/api/hosts/stream-frame', text || res.statusText);
    }
  }

  /** Reports that this agent's local capture for a device broke, so viewers see why instead of a silent stall. */
  async postStreamError(machineId: string, deviceUdid: string, protocol: StreamProtocol, message: string): Promise<void> {
    await this.post(`/api/hosts/stream-error?machineId=${encodeURIComponent(machineId)}`, {
      deviceUdid,
      protocol,
      message,
    });
  }

  async syncDevices(machineId: string, devices: Array<DiscoveredDevice & { health?: DeviceHealth }>): Promise<{ upserted: number; markedOffline: number }> {
    return this.post<{ upserted: number; markedOffline: number }>('/api/devices/sync', { machineId, devices });
  }

  /**
   * Streams a build artifact's bytes down to `destPath`, reporting real
   * transfer progress as it goes.
   *
   * Previously this piped the response straight to disk with no counting, so
   * the only values `InstallTarget.progress` ever carried were 0 and 100 —
   * while the UI rendered a *determinate* progress bar from it. A determinate
   * bar fed by two values is a lie on screen, and it is the one users
   * reported. `onProgress` is throttled by the caller, not here.
   *
   * `totalBytes` is null when the server sends no `Content-Length`; callers
   * must then show indeterminate progress rather than inventing a percentage.
   *
   * The integrity gate (`.part` staging, atomic rename, size validation) is
   * shared with `downloadArtifactDirect` below via `streamToFileWithIntegrityGate`
   * — both paths must reject a truncated/empty transfer the same way.
   */
  async downloadArtifact(
    buildId: string,
    destPath: string,
    onProgress?: (downloadedBytes: number, totalBytes: number | null) => void,
  ): Promise<void> {
    const path = `/api/builds/${buildId}/artifact`;
    await this.download(`${this.baseUrl}${path}`, path, destPath, this.identityHeaders(), onProgress);
  }

  /**
   * Fetches a build directly from its original source — bypassing the hub as
   * a byte proxy entirely — for whichever devices are attached to this agent.
   *
   * This is the "federated" half of build distribution: a hub proxying every
   * artifact byte to every agent becomes a bandwidth bottleneck (and a single
   * point of failure for a large transfer) the moment more than a couple of
   * agents exist. Callers (`installer.ts`) treat this as an optimization, not
   * a guarantee — a build only reachable through the hub (a `file://` source,
   * or an origin this agent's own network can't reach) must still work via
   * `downloadArtifact` above; this method throws like any other failed fetch
   * rather than silently falling back itself, since the caller is what knows
   * whether a fallback is appropriate.
   *
   * No `Authorization` header: the origin is an external source (whatever the
   * configured `BuildProvider` fetched from), not this hub, and has its own
   * auth story if it needs one — not this agent's shared/per-agent token.
   */
  async downloadArtifactDirect(
    originUrl: string,
    destPath: string,
    onProgress?: (downloadedBytes: number, totalBytes: number | null) => void,
  ): Promise<void> {
    await this.download(originUrl, originUrl, destPath, {}, onProgress);
  }

  /**
   * Retry and stall settings for artifact downloads (`resumable-download.ts`).
   * Defaults suit a real lab; tests turn retries down.
   */
  downloadOptions: Pick<ResumableDownloadOptions, 'retries' | 'stallMs' | 'sleep' | 'onRetry'> = {
    onRetry: (attempt, reason, from) =>
      console.warn(`⚠️ Download retry ${attempt}: ${reason}${from > 0 ? ` (resuming from ${from} bytes)` : ''}`),
  };

  /** Resumable, stall-aware download; failures surface as HubError like every other call. */
  private async download(
    url: string,
    label: string,
    destPath: string,
    headers: Record<string, string>,
    onProgress?: (downloadedBytes: number, totalBytes: number | null) => void,
  ): Promise<void> {
    try {
      await downloadResumable(url, destPath, { ...this.downloadOptions, headers, onProgress });
    } catch (err) {
      if (err instanceof DownloadError) throw new HubError(err.status ?? 0, label, err.message);
      throw err;
    }
  }

  async reportInstallProgress(
    installRunId: string,
    deviceUdid: string,
    update: { status: InstallTargetStatus; progress?: number; error?: string; packageName?: string },
  ): Promise<void> {
    await this.post(`/api/device-installs/${installRunId}/targets/${deviceUdid}/report${this.hostQuery()}`, update);
  }

  async reportUninstallProgress(
    uninstallRunId: string,
    deviceUdid: string,
    update: { status: UninstallTargetStatus; error?: string },
  ): Promise<void> {
    await this.post(`/api/device-installs/uninstalls/${uninstallRunId}/targets/${deviceUdid}/report${this.hostQuery()}`, update);
  }

  /**
   * Long-polls for the next device action for this host: returns as soon as
   * one is queued, or null after `waitMs`. Separate from the 10 s heartbeat,
   * which is far too slow for a person pressing buttons on a phone.
   */
  async nextDeviceJob(machineId: string, waitMs: number): Promise<PendingDeviceJob | null> {
    const path = `/api/device-jobs/next?machineId=${encodeURIComponent(machineId)}&waitMs=${waitMs}`;
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: this.identityHeaders(),
      signal: AbortSignal.timeout(waitMs + REQUEST_TIMEOUT_MS),
    });
    if (res.status === 204) return null;
    if (!res.ok) throw new HubError(res.status, path, (await res.text().catch(() => '')) || res.statusText);
    return (await res.json()) as PendingDeviceJob;
  }

  /** A screenshot (PNG) a device job produced; sent before the job's report. */
  async uploadDeviceJobArtifact(jobId: string, bytes: Buffer): Promise<void> {
    const path = `/api/device-jobs/${jobId}/artifact${this.hostQuery()}`;
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', ...this.identityHeaders() },
      body: bytes,
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new HubError(res.status, path, (await res.text().catch(() => '')) || res.statusText);
  }

  async reportDeviceJob(jobId: string, outcome: { status: 'succeeded' | 'failed'; output?: string; error?: string }): Promise<void> {
    await this.post(`/api/device-jobs/${jobId}/report${this.hostQuery()}`, outcome);
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...this.identityHeaders(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (res.status === 401) {
        throw new HubError(
          401,
          path,
          'the hub rejected this agent token. Set AGENT_TOKEN on this agent to match the hub.',
        );
      }
      throw new HubError(res.status, path, text || res.statusText);
    }
    return (await res.json()) as T;
  }
}
