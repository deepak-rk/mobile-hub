# 08 — Code versions table

## Purpose
Show which hosts run the same agent code as the hub and fix the ones that drift, per host or all at once.

## Anatomy
(191814, zoomed; 191829 top)
1. Section header "● CODE VERSIONS" + hairline; at the right the reference in mono italic "<branch> @ <short sha>" and a filled blue button "Sync all agents" rendered dim / low contrast (disabled-looking).
2. Table in a bordered, rounded container; header row: "Agent", "Branch", "Commit", "Status", "Action" (sentence case, bold, white; "Action" is italic in the photo). Row separators are hairlines.
3. Rows:
   1. "Hub (this server)" — bold — branch (mono), short sha (mono, bold), status pill "reference": light green fill, dark green text, lower case, mono. No action.
   2. Agents in sync: same branch and sha, pill "in sync" (same green style). No action.
   3. Stale agents: older sha, pill "stale 226m" / "stale 2864m" / "stale 1604m" — **amber** fill, dark text, lower case; "Action" cell has a filled blue "Sync to hub" button.
4. Only rows needing action carry a button, so the eye goes straight to them.
5. Row count: hub + 7 agents. The KPI strip says 14 agents; 7 have **no row** and nothing explains the omission.

## States and variants
- reference / in sync / stale with age — SEEN.
- All agents on the same branch; a host on a different branch — INFERRED (no photo). It should be its own state ("other branch").
- Sync requested → deploy modal (12) — SEEN (191852 is for a host that was stale here).
- Host never reported a version — INFERRED from the 7 missing rows; not rendered.
- "Sync all" disabled vs enabled — unclear; dim in every photo even with three stale rows.

## Interactions
- "Sync to hub" opens the deploy progress modal for that host (12).
- "Sync all agents" presumably syncs every stale host; whether in parallel or one at a time is not visible.
- No confirmation step seen before syncing (191852 shows the modal immediately).
- Staleness unit is minutes and probably measured as time since the hub's commit vs the agent's last update — the basis is not stated.

## Data it needs
- Reference version on the hub: we ship versioned release tarballs, not git checkouts. Reference = the rollout's `desiredVersion` (`backend/src/modules/agent-releases/agent-releases.ts`), or the hub's own `PACKAGE_VERSION` when none is set.
- Per host: `agentVersion`, `versionHistory[]` (`host.model.ts`), `lastHeartbeatAt`.
- "Behind for": time since the desired version was set and the host was not on it — we have `AgentRollout.updatedAt` and `versionHistory[0].at`.
- Per-host sync: **we have no per-host target**. Rollout is global (`PUT /api/agent-releases/desired`, admin only); each idle host picks it up on its heartbeat (`agentUpdateFor`, which also skips hosts with a run in flight — the reference shows no such guard).

## Copy
- Pills: "reference", "in sync", "behind · 2 d" (not "stale 2864m" — humanise, put the exact time in a tooltip).
- A row for every host, including "no version reported" and "offline — will update when it returns".
- Our existing note explains the mechanism: "A host moves when it is idle (no run in flight)…" (`AgentReleasesPanel.tsx`).

## Our status
**Partial** (plan §10.3 item 18 says done; that is true for the table and sync-all, not for per-host sync).
- `frontend/src/features/hosts/components/AgentReleasesPanel.tsx`: header "rollout <v> · n/m hosts on it"; admin select "Release for every agent"; "sync all to <newest>" button (disabled while pending or already newest); table Host / Agent / State ("on rollout" / "updating or held back") / Deployed (relative time + "was <prev>", full history in a `title`). Hidden when the hub has no releases.
- `backend/src/modules/agent-releases/agent-releases.ts`: releases manifest with SHA256, `AgentRollout` (global), `agentUpdateFor` (idle-only), tarball served by manifest name only, install script.
- Agent side: `backend/src/agent/self-update.ts`, trial + automatic rollback in `agent-launcher.ts` (`TRIAL_MS`, `kind: 'rollback'`).
Missing: per-host "sync now", a distinct state for offline/never-reported hosts, "behind for" age, a reason when a host rolled back (the agent knows; the hub is not told).

## Research
- Fleet rollouts in comparable tools: Kubernetes rolling updates with `maxUnavailable`; Nomad / Consul agents typically upgraded one server at a time. A "sync all" that hits every host at once can take the whole lab down if the release is bad. Our trial-and-rollback protects one host; a **canary** (one host first, then the rest) protects the fleet.
- Show the release identity users can verify (version + short SHA256 of the tarball), not only a name.
- Table a11y: real `<table>` with `<th scope="col">` (ours has it); status pills with text (ours has text, no colour yet).

## Realistic build plan
1. BE — per-host target: `Host.targetVersion` (nullable) overriding the global desired; `PUT /api/hosts/:machineId/target-version` (admin). `agentUpdateFor` prefers it. **M**. Risk: two sources of truth — document precedence and show it in the UI.
2. BE — agent reports update outcome in its heartbeat (`lastUpdate: { version, result: 'ok'|'rolled-back'|'failed', at, reason }`). **M**. Dep: agent change in `self-update.ts` / `agent-launcher.ts`.
3. FE — state column: reference / in sync / behind · <age> / offline (waits) / rolled back (reason) / no version reported; "Update now" per row for admins. **M**. Dep: 1, 2.
4. FE — "Update all": canary first (one idle host), continue only if it heartbeats on the new version within the trial window. **L**. Risk: orchestration state on the hub; could start as a manual two-step ("update one" then "update the rest").
5. Tests: precedence of per-host target vs global; offline host never shown as "in sync". **S**.

## Acceptance checks
- Every registered, non-blocked host has a row; a host with no version shows "no version reported".
- An offline behind host shows "offline — will update when it returns" and its Update button is not offered as if it would act now.
- After a failed trial the row shows "rolled back" with the agent's reason within one heartbeat.
- Behind-age reads "2 d", with the exact timestamp on hover/focus.
