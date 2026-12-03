# 04 — Hub row

## Purpose
Show the coordinator as a host like the others, because it also runs work and its load and liveness gate everything else.

## Anatomy
One full-width card with a **blue** left border (191812, zoomed):
1. Square icon tile, blue fill, white server-stack icon (~40 px).
2. Name "Farm hub" bold white + pill "● ONLINE": green outline and text, uppercase, a small dot before the word.
3. Mono line: the hub's IP address.
4. Mono line: "v20.16.0 · up 2d 1h". The version looks like the hub's Node.js runtime version, not the product version — INFERRED from the number.
5. Metric block (see 06): CPU bar + "20%"; RAM bar + "41 GB / 64 GB" (wraps to two lines); DISK with an empty bar and "—"; NET with an empty bar and a short network label instead of a value.
6. "HEARTBEAT · LAST 60 MIN" label (uppercase, bold, letter-spaced) over a full green tick strip (07).
7. Vertical hairline divider.
8. "DEVICES" label (uppercase) over mono "8 local".
9. No Appium cell, no toolchain chips, no remove icon (unlike agent rows).

## States and variants
- Online, all heartbeats present — SEEN.
- DISK unknown shown as "—" with an empty bar — SEEN. Good: unknown is not 0 %.
- Hub offline: the page itself would fail to load, since the hub serves it. The honest variant is "this page could not reach the hub" (error boundary), not a red hub row — INFERRED.
- High load colours — INFERRED from the legend (06).

## Interactions
- None visible. No link to hub logs from this row (the logs modal is reached from the Versions tab, see 11).

## Data it needs
- `GET /api/hosts/hub` returns `machineId`, `version` (product), `protocolVersion`, `os`, `startedAt`, `diagnostics` (cpu, mem, disk, node version), `activity.runs` (`backend/src/modules/hosts/hosts.routes.ts:105-113`).
- Local devices: devices with `machineId === HUB_MACHINE_ID`. Not composed today.
- Heartbeat strip: the hub does not heartbeat to itself. A strip for the hub needs a self-tick (record a minute every N seconds from the hub process) or should be omitted. Not having one is honest; faking a full strip is not.
- IP: not stored.

## Copy
- Label the version for what it is: "Hub 0.x.y · Node 20.16.0 · up 2d 1h". The reference's bare "v20.16.0" is ambiguous.
- "8 local" — devices attached to the hub machine itself.

## Our status
**Partial.** `HubCard` in `frontend/src/features/hosts/pages/HostsPage.tsx:99-131`: icon, "Hub" + "hub" chip, OS, product version, protocol, "up since …", runs on the hub, `DiagnosticsPanel` (node version, CPU, memory, disk bars), machineId. Missing: local device count, heartbeat/self-liveness, threshold colours, the same row layout as agents (ours is a card in a grid, agents are cards too — consistent, but not a dense row). Tested by `HubCard.test.tsx`.

## Research
- Treat the control plane as one row in the fleet list but visually distinct (icon tile, accent border) — Kubernetes dashboards and Nomad UI both list servers separately from clients (https://developer.hashicorp.com/nomad/docs/concepts/architecture) so operators do not confuse "coordinator down" with "one worker down".
- Never draw a measurement that does not exist (empty bar for NET in the reference is borderline: label the row "not measured" instead).

## Realistic build plan
1. BE — add `devices: { total, online }` to `/api/hosts/hub` (same aggregation as 02). **S**.
2. FE — show "N local devices" on the hub card; label the Node version explicitly (already done: `Node {nodeVersion}`). **S**.
3. FE — threshold tones on the hub's bars (06). **S**.
4. Optional BE — hub self-tick into `HeartbeatMinute` under the hub machine id every 10 s, so the hub gets a strip that shows hub restarts as gaps. **S**. Risk: noise in the agent list (filter the hub id out of `/api/hosts`).

## Acceptance checks
- Hub card shows its local device count matching the Devices page filtered by host "Hub".
- A missing disk figure renders "not reported", never "0 %".
- After a hub restart, the uptime resets and (if task 4 is built) the strip shows the gap.
