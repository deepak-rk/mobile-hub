# 09 — Per-host second component table (with drain)

## Purpose
Track a second deployable that runs on each host (in the reference, a per-host Appium/device-pool service) and give the operator the four host-level actions they need when it misbehaves: re-sync it, check it, stop sending it work (drain), and read its logs.

## Anatomy
(191814 bottom, 191829 / 191832 bottom rows, zoomed)
1. Section header "● APPIUM FARM VERSIONS" + hairline; right: "<branch> @ <short sha>" mono italic + "Sync all farms" (filled blue, dim — same disabled look as "Sync all agents").
2. Table: "Agent", "Branch", "Commit", "Status", "Actions" (plural here; the code table said "Action").
3. Rows:
   1. "Hub (reference farm)" — branch, sha, green "reference" pill, no actions.
   2. Installed hosts — branch, sha, "in sync" pill; actions as four small **outline** buttons, bold white text, rounded: "Re-sync farm", "Health check", "Disable scheduling", "View logs".
   3. One partially visible row (191814 bottom edge) shows a **green filled** chip in the third action slot reading like "Schedulable" — the drain toggle rendered as a state chip when on. Partly occluded; INFERRED.
   4. Hosts without the component — branch "—", commit "—", **amber** "not installed" pill, actions reduced to three: "Health check" (outline, bold), "Enable scheduling" (plain text style, not outlined — looks secondary), "View logs" (outline, bold). No "Re-sync" (nothing to re-sync), and no "Install" either.
4. The three "not installed" hosts are the same three that are "stale" in the code table above — probably offline hosts that never got the component.

## States and variants
- reference / in sync / not installed — SEEN.
- Scheduling enabled vs disabled — SEEN as two button labels ("Disable scheduling" on in-sync rows, "Enable scheduling" on not-installed rows). So "not installed" hosts are already out of scheduling.
- Re-sync in progress, health-check result — INFERRED; no photo of the result (toast? inline pill?).
- Stale component version — INFERRED (same pill as 08).

## Interactions
- Re-sync farm: re-deploys the component on that host (likely the same deploy modal, 12).
- Health check: runs a probe on demand; where the result appears is not visible.
- Disable / Enable scheduling: the **drain** toggle — the host stays registered and reachable, runs in flight continue, no new work is placed on it.
- View logs: opens the logs modal (11) for that host.
- No confirmation visible on Disable scheduling.

## Data it needs
- We have no second per-host service: the agent starts Appium per device per run (`backend/src/agent/appium-runner.ts`, caps file per udid). The closest equivalent is the toolchain: Appium + driver versions per host (`Host.toolchain`), already shown in `ToolchainTable`.
- Drain: needs a new field, e.g. `Host.drained: { at, by, reason } | null`, separate from `blocked`. Every place that places work must check it: device lock acquisition (`backend/src/modules/devices/devices.service.ts:165` `acquireLock`), schedule fires, installs, and streaming if desired (decide per kind: draining for maintenance should still allow a human to view the device?).
- Health check: a host-level probe job (adb reachable, Appium binary present, disk free) — can reuse device-jobs plumbing (`backend/src/modules/device-jobs/device-jobs.service.ts:109` `claimNextJob`) or a host-scoped variant.

## Copy
- Drain wording: "Pause new work" / "Resume new work" is clearer than "Disable/Enable scheduling" (which sounds like the Scheduler feature). State chip when paused: "Paused — finishing N runs" then "Paused — idle".
- Distinguish from block in one sentence: "Paused hosts keep their devices online and finish what they're doing; removed hosts are refused."
- "not installed" for a missing component — and offer the install action, or say why there isn't one.

## Our status
- Second component table: **Not applicable as-is.** `ToolchainTable` (`frontend/src/features/hosts/components/ToolchainTable.tsx`) shows per-host Appium/driver/adb/Xcode versions and marks drift from the fleet majority; no sync (the hub cannot install SDKs; plan §10.3 item 18).
- Drain: **Missing.** Only Block exists (`frontend/src/features/hosts/components/HostBlockControl.tsx`; `POST /api/hosts/:machineId/block|unblock`, admin, `backend/src/modules/hosts/hosts.routes.ts:253-264`), which refuses the agent and takes its devices offline (`devices.routes.ts:72`). Accountability row: "Drain a host … 'G'" (`docs/accountability-2026-11.html:397`).
- Health check on demand: **Missing** (heartbeat + per-device Appium checks run on their own schedule).
- View logs: **Missing** (see 11).

## Research
- Kubernetes separates **cordon** (no new pods) from **drain** (cordon + evict) (https://kubernetes.io/docs/reference/kubectl/generated/kubectl_cordon/, https://kubernetes.io/docs/tasks/administer-cluster/safely-drain-node/). Our "pause new work" is cordon; we should not evict (kill) running test runs.
- Nomad: node **eligibility** (ineligible = no new allocations) vs **drain** with a deadline (https://developer.hashicorp.com/nomad/docs/commands/node/eligibility, https://developer.hashicorp.com/nomad/docs/commands/node/drain).
- Jenkins: "Mark this node temporarily offline" with a reason, running builds finish (https://www.jenkins.io/doc/book/managing/nodes/).
- Common lesson from all three: record **who** and **why**, show it on the host, and make the paused state impossible to miss in the fleet list.
- Toggle buttons: use `aria-pressed` or a switch (`role="switch"`) with a visible state word, not a label that flips between two verbs (the reference's label flip hides the current state).

## Realistic build plan
1. BE — `Host.drained` + `POST /api/hosts/:machineId/drain|undrain` (admin, reason optional), activity event. **S**.
2. BE — honour drain in `acquireLock` for runs, schedules and installs; return a typed `ConflictError` ("host paused for new work") so a manual run says why. **M**. Risk: missing one placement path — add a test per path (run, schedule fire, install, rerun).
3. FE — "Pause new work" in the host row's menu with reason; a "Paused" state pill + "finishing N runs" from `activity.runs`. **S**. Dep: 1.
4. FE — Devices page: devices on a paused host show "host paused" and are not offered for new runs. **S**.
5. BE+agent — on-demand host health check job (adb version + `adb devices`, Appium binary, disk) with result stored on the host and shown inline. **M**.
6. Tests: drained host refuses a new run with the right error; in-flight run on a drained host completes; undrain restores placement. **S**.

## Acceptance checks
- Pausing a host with a run in flight lets that run finish; a new run aimed at that host is refused with "host paused for new work".
- A paused host stays online, its heartbeat strip continues, and its devices stay visible.
- The fleet list shows "Paused · by <user> · <reason>" until resumed.
- Pause/resume is admin-only and recorded in activity.
