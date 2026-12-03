# 01 — Page header, toolbar and tabs

## Purpose
Say in one line how big the lab is, let an operator find one host fast, and split the page into three jobs: live health (Fleet), what code each host runs (Versions), and network setup (Proxy).

## Anatomy
1. Page title "Infrastructure" — large, bold, white, sentence case (191812).
2. Subtitle under it, grey, regular: "15 hosts (1 hub + 14 agents) · 34 devices connected". Pattern: total hosts, the split in brackets, a middle dot, devices connected.
3. Toolbar, right-aligned on the title's baseline:
   1. Search input with magnifier icon, outlined, rounded; placeholder "Search agent, host, IP…" (ellipsis). About 220 px wide.
   2. "Status: All" select, outlined, chevron-down; label and value in one control.
   3. Square icon button, refresh (circular arrows), outlined, same height as the inputs.
   4. A thin vertical divider.
   5. "Add agent" button: clock icon + text in muted grey, dashed/ghost outline (dashed is clearest in 191820), followed by a small amber filled pill "Soon" (white-ish text). The clock icon reinforces "later".
4. KPI strip (see 02) sits between the header and the tabs, so it stays visible on every tab.
5. Tabs: "Fleet", "Versions", "Proxy" — text tabs, no icons, no counts. Active tab: blue text and a 2 px blue underline; inactive: white/grey. A full-width hairline under the tab row.
6. Shell (not part of this page, for context): a header signal "● 10/14 agents stale" (red dot, italic) beside the bell; a round blue help button bottom-right on every page.

## States and variants
- Default, all hosts — SEEN (191812).
- Tab Fleet / Versions / Proxy active — SEEN (191812, 191814, 191820). The header, toolbar and KPI strip do not change between tabs.
- "Add agent" disabled-looking with "Soon" — SEEN. Whether it is focusable or shows a tooltip — not visible.
- Search with a query, filter set to a non-default status, empty result — INFERRED (no photo).
- Refresh in progress (spinner) — INFERRED.
- Whether search/filter apply to the Versions and Proxy tabs too — not visible; the toolbar stays on screen, so presumably yes.

## Interactions
- Search filters by agent name, host name or IP (placeholder). Client-side filtering is enough at this scale.
- Status select: options not visible. Likely All / Online / Stale (offline) — INFERRED.
- Refresh re-fetches; whether the page also polls is not visible (the KPI strip has no "updated Ns ago").
- Tabs switch content without reload; whether the tab is in the URL is not visible (the URL bar shows the same path on all three tabs — so it is **not** in the URL, which breaks deep links and the back button).

## Data it needs
- Host count, hub count, device count — `GET /api/hosts` (list) + `GET /api/hosts/hub` + devices per `machineId` (`backend/src/modules/devices/device.model.ts:60`).
- Search fields: hostname (we have `hostname`), IP (we **do not store** an IP on `Host`; `backend/src/modules/hosts/host.model.ts`), machineId.
- Status: `status` + `blocked` (and later `drained`, see 09).

## Copy
- Subtitle as a sentence of facts, not a label: "<n> hosts (1 hub + <m> agents) · <d> devices connected".
- Honest unbuilt actions: "Add agent" + "Soon". We have agent onboarding (per-agent credentials), so ours should be a real "Add agent" that leads to the credential flow (`frontend/src/features/agent-credentials/`).
- Placeholder names what is searchable: "Search host, machine id…".

## Our status
**Partial.**
- Page exists as "Hosts": `frontend/src/features/hosts/pages/HostsPage.tsx:171-184` — title, a one-line explanation, and a `Readout` (online, stale, version drift, runs now).
- No search, no status filter, no refresh button, no tabs; everything is stacked on one page (hub, agent releases, toolchain table, host grid; lines 186-254).
- Header fleet signal exists: `frontend/src/features/hosts/components/FleetHealth.tsx` ("N hosts · M stale", stale in failure colour).
- Agent onboarding exists (`features/agent-credentials/`) but is not linked from Hosts.

## Research
- Filter bars: keep the visible query and filter in the URL (`?q=&status=&tab=`) so a link to "stale hosts" can be shared — the same rule our guidelines list as "URL-synced filters" (`frontend/CLAUDE.md`, still to build).
- Tabs: WAI-ARIA APG Tabs pattern (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) — `role="tablist"`, arrow-key movement, `aria-selected`. If tabs are routes, plain links with `aria-current="page"` are simpler and also correct.
- Search announcing results: a polite live region "6 of 15 hosts" (WCAG 2.2 SC 4.1.3 Status Messages, https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).
- "Soon" pills: a disabled button is skipped by keyboard users and gives no reason. Prefer either not rendering it (our rule: hide what cannot be done, `frontend/CLAUDE.md`) or a focusable element with `aria-disabled="true"` and a visible reason.

## Realistic build plan
1. FE — Tabs on Hosts: Fleet / Versions / Toolchain (/ Proxy when configured), tab in the URL (`?tab=`). Move `AgentReleasesPanel` and `ToolchainTable` to Versions. **M** (needs the Tabs primitive our guidelines list as still to build). Risk: breaking the guided tour anchors (`data-tour="host-heartbeat"` in `HeartbeatStrip.tsx`).
2. FE — Search + status select over the loaded list, URL-synced, with a result-count live region. **S**.
3. FE — Refresh icon button (invalidate `['hosts']`, `['hosts','hub']`), spinner while fetching; show "updated Ns ago". **S**.
4. FE — "Add agent" button for admins linking to the agent-credentials page. **S**.
5. BE+agent — report the host's primary IP in the heartbeat (optional field, null when unknown) so IP search works. **S**; risk: multi-NIC hosts — report the address used to reach the hub, not the first interface.
6. Tests: filter logic unit test; URL round-trip test. **S**.

## Acceptance checks
- Typing part of a hostname narrows the list and announces "N of M hosts".
- `?status=stale&tab=fleet` in the URL reproduces the same view after reload.
- The subtitle's counts equal the KPI strip's counts.
- A non-admin does not see "Add agent".
- Tabs are reachable and switchable by keyboard; the active tab is announced.
