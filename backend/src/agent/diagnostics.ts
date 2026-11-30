import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';
import { HostDiagnostics } from './hub-client';

interface CpuTimes {
  idle: number;
  total: number;
}

function cpuTimes(cpus: os.CpuInfo[]): CpuTimes {
  let idle = 0;
  let total = 0;
  for (const { times } of cpus) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

/**
 * CPU busy percentage between two calls. A single `os.cpus()` reading is the
 * average since boot, which on a long-running host barely moves however busy
 * it is now, so the first call returns null rather than that average.
 */
export function createCpuSampler(read: () => os.CpuInfo[] = os.cpus): () => number | null {
  let previous: CpuTimes | null = null;
  return () => {
    const cpus = read();
    if (cpus.length === 0) return null;
    const now = cpuTimes(cpus);
    const last = previous;
    previous = now;
    if (!last) return null;
    const total = now.total - last.total;
    if (total <= 0) return null;
    const busy = 1 - (now.idle - last.idle) / total;
    return Math.round(Math.min(1, Math.max(0, busy)) * 1000) / 10;
  };
}

/**
 * Memory a Mac can hand out now, from `vm_stat`: free + inactive +
 * speculative + purgeable pages. `os.freemem()` on macOS counts free pages
 * only, and macOS keeps nearly all RAM busy as file cache, so a healthy Mac
 * read as almost full. Null when the output has no page size or no free line.
 * Exported for testing.
 */
export function parseVmStatAvailable(output: string): number | null {
  const pageSize = /page size of (\d+) bytes/.exec(output);
  if (!pageSize) return null;
  const pages = (label: string): number | null => {
    const m = new RegExp(`^${label}:\\s+(\\d+)\\.?$`, 'm').exec(output);
    return m ? Number(m[1]) : null;
  };
  const free = pages('Pages free');
  if (free === null) return null;
  const reclaimable = ['Pages inactive', 'Pages speculative', 'Pages purgeable'].reduce((sum, l) => sum + (pages(l) ?? 0), 0);
  return (free + reclaimable) * Number(pageSize[1]);
}

/** Free memory: `vm_stat` on macOS (see parseVmStatAvailable), `os.freemem()` elsewhere or if it fails. */
async function availableMemory(platform: NodeJS.Platform = process.platform): Promise<number | null> {
  if (platform === 'darwin') {
    try {
      const { stdout } = await promisify(execFile)('vm_stat', [], { timeout: 5_000 });
      const available = parseVmStatAvailable(stdout);
      if (available !== null) return available;
    } catch {
      // Fall through to os.freemem().
    }
  }
  return os.freemem() || null;
}

/**
 * Best-effort host stats for the diagnostics panel — never throws. A host
 * where `statfs` isn't available (older Node, an unsupported platform) just
 * reports null disk numbers rather than taking the whole heartbeat down.
 */
export async function collectDiagnostics(sampleCpu: () => number | null = () => null): Promise<HostDiagnostics> {
  let diskFreeBytes: number | null = null;
  let diskTotalBytes: number | null = null;
  try {
    const stats = await fs.promises.statfs(path.parse(process.cwd()).root);
    diskFreeBytes = stats.bavail * stats.bsize;
    diskTotalBytes = stats.blocks * stats.bsize;
  } catch {
    // Left null — see doc comment above.
  }

  let cpuPercent: number | null = null;
  try {
    cpuPercent = sampleCpu();
  } catch {
    // Left null.
  }

  return {
    diskFreeBytes,
    diskTotalBytes,
    nodeVersion: process.version,
    cpuPercent,
    cpuCount: os.cpus().length || null,
    memTotalBytes: os.totalmem() || null,
    memFreeBytes: await availableMemory(),
  };
}
