# 10 · Execution summary: header, tabs and actions

Photos: 192445 (left half), 192447 (right half, shows Refresh).

## Purpose

The page for one saved execution: switch between the overall view and each platform, start the execution (Run All), re-read the scenario list from the repo (Refresh Features), and reload counts (Refresh).

## Anatomy

1. **Back** button, top-left: outlined, rounded, "←" + "Back" bold. (192445)
2. **No execution name or run number is visible on the page** (192445, 192447). The user has to remember which row they opened. Gap.
3. **Sub-tabs** on the left, below Back: "Overall Summary" (active: white bold text + blue underline), "Android", "iOS" (inactive, white regular). A hairline under the tab row spans the width.
4. **Actions**, right-aligned, on the line above the tabs' rule:
   1. **Run All**: primary, light-blue fill, white "▶" play glyph + "Run All". (192445, 192447)
   2. **Refresh Features**: outlined, circular-arrow icon + label. (192445, 192447)
   3. **Refresh**: outlined, sync icon + label. (192447)
5. The parent page's stat tiles and Execution tab bar remain above (Runner tab active), so this is a sub-view inside the Runner tab, not its own route (URL in the photo is the generic execution path). INFERRED: deep-linking may not work.

## States and variants

| State | Seen |
| --- | --- |
| Overall Summary tab | SEEN 192445, 192447 |
| Android / iOS tab | not visible; INFERRED same layout filtered to one platform ("scenarios in view" caption supports filtering) |
| Run All while a run is in flight | INFERRED: should disable or warn |
| Refresh Features in progress / failed | INFERRED |
| Viewer without permission | INFERRED: Run All hidden or disabled |

## Interactions

- Back → executions table (and should restore search/filter).
- Tabs filter every section below to one platform.
- **Run All**: launches Run N+1 for every platform × variant (inferred from the name and from the scheduler's "each fire launches N runs"). Device choice is not shown; the reference must allocate devices automatically or reuse saved targets.
- **Refresh Features**: re-scans feature files on the execution's branch and seeds the tree with every matching scenario as "not run". This is what makes the NO RUN tile and the 21/42 gauge possible before anything runs. INFERRED from the label and the data.
- **Refresh**: re-fetches counts (suggests no live push on this page).

## Data it needs

- Saved execution (name, current version, runCounter), its scoped status tree, and for Run All: a device per platform × variant.
- Ours: no device allocation; every run requires `machineId` + `deviceUdid` (`backend/src/modules/execution/execution.routes.ts:60`). Variant groups put all variants on **one device**, queued one after another (accountability row "Multi-variant groups sharing a group id"). Two platforms need at least two devices.
- Feature seeding: our feature parser reads only title and tags, not scenario names (`backend/src/modules/execution/suites/suite-provider.ts:51`), and our tree only gains nodes as scenarios finish (plan §Phase 3 deviation: "a run selected by tag ... marks nothing at schedule"). So **NO RUN cannot be computed today**.

## Copy

- "Run All", "Refresh Features", "Refresh": verbs, title case. "Refresh Features" vs "Refresh" are easy to confuse; a tooltip should say what each re-reads ("Re-read scenarios from branch X").

## Our status: **Partial**

- Board tab with Clear stuck (`frontend/src/features/execution/components/StatusBoard.tsx:21-56`) is per project, not per saved execution; no Run All; no feature seeding; it auto-refreshes ("refreshed while the page is open", `frontend/src/features/execution/api/execution.api.ts:335`).
- Run detail already has a per-run page with deep link (`/execution/:id`), so a route `/execution/saved/:id` fits the existing pattern.

## Research

- Tabs: ARIA APG tabs pattern (`role="tablist"`, arrow keys move between tabs) — https://www.w3.org/WAI/ARIA/apg/patterns/tabs/ . Our `PipelineTabs` uses `aria-pressed` buttons (`frontend/src/features/execution/components/PipelineTabs.tsx:23-57`), which is acceptable as a toggle group; keep one pattern.
- Page title: WCAG 2.4.6 headings and labels — the page needs an `h1` with the execution name (https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html).
- GitHub Actions "Re-run all jobs" / "Run workflow" sit top-right of the run/workflow page; same placement.
- Device allocation precedent: device clouds pick "any device matching capabilities" (platform, OS range) at run time (e.g. Sauce Labs dynamic allocation, https://docs.saucelabs.com/mobile-apps/supported-devices/#dynamic-device-allocation).

## Realistic build plan

| # | Ticket | Size | Depends | Risk |
| --- | --- | --- | --- | --- |
| 1 | Route `/execution/saved/:id` with h1 = name + "Run N" + version; Back restores table filters | S | [09](09-edit-execution.md) | |
| 2 | Platform tabs (Overall / per platform) filtering sections | S | 1 | |
| 3 | Backend: scenario-name parsing in `parseFeatureFile` (Scenario / Scenario Outline + Examples rows; tags inherited, Rule blocks) and a tag-expression matcher → list of scenarios a selection would run | L | [04](04-suite-and-tag-expression.md) ticket 2 | outlines expand to rows only in the runner; our Allure ids may not match a parsed name (lesson in accountability row "Gherkin placeholders"); a mismatch would show phantom "not run" rows forever |
| 4 | Backend: `POST /saved/:id/refresh-features` seeds `ready` nodes, marks vanished ones out-of-scope | M | 3, [12](12-summary-tiles.md) ticket 1 | |
| 5 | Backend: `POST /saved/:id/run` = launch Run N+1: for each platform × variant pick a device (v1: explicit device per platform saved on the definition; v2: allocator) and create runs sharing a `groupId` | L | [07](07-run-and-schedule-badges.md) ticket 1 | device allocation is a new subsystem; start with saved device targets (like schedules) and refuse with a clear message when one is busy/offline |
| 6 | Run All confirm: "Starts 6 runs on 2 devices" with the device list | S | 5 | |
| 7 | Live updates: subscribe to run events instead of only a Refresh button (we already have `useRunStream`) | M | 1 | |

## Acceptance checks

- The page shows which execution and which run it is.
- Run All starts exactly platforms × variants runs, all stamped with the same Run N and `groupId`, and refuses (starting nothing) when a required device is unavailable.
- Refresh Features on a branch with 21 matching scenarios produces 21 × platforms × variants nodes, all "not run", without touching existing results.
- Platform tabs change every number on the page to that platform only.
- Run All is not offered to viewers.
