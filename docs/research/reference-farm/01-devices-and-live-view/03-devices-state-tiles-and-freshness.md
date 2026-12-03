# 03 — Devices page title, state tiles and freshness box

Photos: 191656 (grid, "Updated 0s ago"), 191702 (table, "Updated 8s ago").

## Purpose

Answer "how many devices can I use right now, how many are busy, how many need fixing" before any scrolling, and say how old that answer is.

## Anatomy

### Title line
1. `Devices` — page title, ~28px bold white.
2. Subtitle inline on the same baseline: `34 of 34 · 4 agents` — small, muted. "shown of total" (first number follows filters), then agents that report devices.

### Tile row (inside one outer container with a 1px border and rounded corners)
3. **Available tile** — tinted **green/teal background wash**, **1px green border**, **thicker green left bar** (~4px) inset from the left edge.
   - Big number `34` (~28px, bold, white).
   - Label `Available` right of the number, same line, **green**, medium weight, sentence case.
   - Caption below: `Ready to claim`, small, light grey/white.
4. **In use tile** — same anatomy, **amber** wash, border, bar; number `0`; label `In use` in amber; caption `In active use`.
5. **Offline tile** — same anatomy, **red/magenta** wash, border, bar; number `0`; label `Offline` in red/coral; caption `Needs attention`.
6. The three tiles share the width equally (~28 % each).
7. **Freshness box** — right end, separated by a vertical hairline, no fill: bold `34 devices · 4 agents`, below it muted `Updated 0s ago`.

## States and variants

| State | Look | Source |
|---|---|---|
| Count > 0 | full colour | SEEN (Available 34) |
| Count = 0 | **still full colour** — "0 Offline · Needs attention" stays red-tinted | SEEN 191656, 191702 |
| Freshness ticking | "Updated 0s ago" → "Updated 8s ago" between two photos ~6 s apart | SEEN — it ticks, and has not refreshed within 8 s |
| Loading | not seen | INFERRED |
| Refresh failed | not seen | INFERRED — the most important state for a freshness box, and nothing shows how the reference handles it |
| Tile as filter (click) | not seen | INFERRED |

Small grains:
- **A zero "Offline" tile still says "Needs attention" in red.** The caption is static, so it asserts a problem that does not exist. Colour and caption should depend on the count.
- The freshness box repeats "34 devices · 4 agents" from the subtitle — the same numbers twice within 100px.
- There is **no "Smoke"/"Unreachable"** tile: the reference collapses everything not available or in use into Offline. Ours has five states.
- Tiles stay the same between Grid and Table views — the summary is view-independent.

## Interactions

- Freshness: ticks every second (inferred from the label format). Data refresh cadence: unknown, ≥ 8 s.
- Tiles: no hover/selected state seen; probably not clickable.

## Data it needs

- Counts per state from the device list (`devices` collection, `status` enum `idle | smoke | in-use | offline | unreachable`, `backend/src/modules/devices/device.model.ts:20`).
- Distinct hosts with devices (`machineId`).
- Time of the last successful fetch (`dataUpdatedAt` from TanStack Query).

## Copy

- Tile captions are verbs of what to do / what it means: "Ready to claim", "In active use", "Needs attention".
- Freshness: "Updated Ns ago".

## Our status — Partial (deliberately different form)

| Piece | Status | Evidence |
|---|---|---|
| Counts per state | Present as a **readout row** in the page header: reachable/total, idle, in use, offline | `frontend/src/features/devices/pages/DevicesPage.tsx:321` onward; design decision `docs/ui/direction-plan.md:40` ("Readout row replaces hero tiles") |
| Count chips (actionable filters) | Present | `features/devices/components/FilterChips.tsx` (counts from the unfiltered list, `:6-11`) |
| "N of M" subtitle | Missing (subtitle is a sentence) | `DevicesPage.tsx` PageHeader subtitle |
| Freshness ("Updated Ns ago") | **Missing in the normal case**; only shown when a refresh fails | `DevicesPage.tsx:416-420` ("showing the list from …") |
| **Auto-refresh of the device list** | **Missing** — `useDevices({status, platform})` is called with no `refetchInterval`, so the list only refreshes on window focus or after this client's own mutations | `DevicesPage.tsx:256`, `:262`; `features/devices/api/devices.api.ts:28-29` (interval off unless the caller opts in). Compare `features/execution/components/KpiMeters.tsx:16` (polls devices every 10 s) — the Execution page is fresher about devices than the Devices page |
| Overview (run health, installs) refresh | 30 s | `devices.api.ts:38` |

The missing auto-refresh is the important finding here: a freshness label would make it visible, and a device going offline or getting locked by a run currently does not appear until the user refocuses the tab.

## Research

- Data freshness indicators ("last updated") are standard in ops dashboards (Grafana's panel "last refresh" and refresh picker, https://grafana.com/docs/grafana/latest/dashboards/use-dashboards/#set-dashboard-time-range-and-refresh). Show the age, and switch to a warning when the age exceeds 2–3× the poll interval.
- Summary tiles that keep alarm colours at zero train users to ignore them (alarm fatigue). Our readout's neutral zero is better.
- Accessibility:
  - Don't announce the ticking "Ns ago" (it would spam screen readers). Put it outside any live region; announce only "Could not refresh" transitions (`role="status"`, which `DevicesPage.tsx:416` already does).
  - Tile colour must be backed by the label word (the reference does this).
  - Respect reduced motion for any count animation.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Frontend: Devices list polls (`refetchInterval` 10 s, same as hosts) for both `useDevices` calls on the page | S | Cheap; backend list is a plain find. Check the agent sync cadence so polling faster than sync is not pretended to be fresher |
| 2 | Frontend: "Updated Ns ago" in the readout area from `dataUpdatedAt`, ticking each second; turns warning tone after 30 s | S | One `setInterval` per page, cleared on unmount |
| 3 | Frontend: subtitle "N of M devices · on K hosts" (N = filtered) | S | Replace the sentence subtitle or add below |
| 4 | Keep the readout (do not reintroduce tinted tiles) — record the reason in the PR | — | Decision already made in `docs/ui/direction-plan.md` |
| 5 | Tests: freshness label advances with fake timers; warning after threshold; list refetches on interval | S | — |

## Acceptance checks

- With the Devices page open and no user input, a device changing status on the hub is shown within 10 s.
- The freshness label reads "Updated 0s ago" right after a fetch and increases by one each second; after 30 s without a successful fetch it switches to the warning tone and reads e.g. "Updated 42s ago — refreshing".
- A zero count in any state never uses an alarm colour.
- The ticking label is not inside an `aria-live` region.
