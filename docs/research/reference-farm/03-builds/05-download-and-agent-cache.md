# 05 — Download & install block, with the agent cache list

Photos: 20261203_191909 (block in full), 20261203_191912 (same block scrolled, **3 seconds later**, different state).

## Purpose
Get the artifact where it is needed: to the user's own machine (big Download button) and onto each agent host's local cache ahead of an install, so devices on that host install without a long transfer. The list shows, per agent host, whether it already holds this build.

## Anatomy
Left two-thirds of a bordered panel; a thin vertical divider separates it from "External device install" (06) on the right.
1. Section label "DOWNLOAD & INSTALL" — small uppercase, letter-spaced, bold.
2. **Primary button** "⤓ Download · 603.5 MB" — large, **filled blue**, white text, download-tray icon, size inside the label. The largest button on the page.
3. **Agent cache sub-panel** — bordered box, rounded:
   - Header row: "Agent cache" (small, grey, sentence case) left; right: small blue button "↓ All (N)".
   - One row per agent host, separated by hairlines:
     - Small **grey dot** (same grey on every row in both photos — it does not encode state).
     - Host name, bold, monospace-ish.
     - Host IP address, monospace, grey, smaller.
     - "↓ Download" — small filled blue button, **only on rows that do not hold the build**.
4. Caption under the box, small grey: "The build is cached on the selected agent(s) so nearby devices install faster." — mentions "selected", but there is no selection control in the list (copy drift).

## States and variants
- **191909**: 4 host rows; "↓ Download" on rows 1 and 3 only; header button "↓ All (2)". Reading: rows 2 and 4 already cached.
- **191912** (3 s later, same build, same page): all 4 rows show "↓ Download"; header "↓ All (4)".
  - Either the earlier "cached" state was a not-yet-loaded/unknown status rendered as "cached", or the cache was evicted in those 3 seconds. The first is far more likely. **The reference renders "unknown" the same as "cached"** (no button = cached), which can tell a user a host is ready when it is not. Prior notes missed this. Our design must give unknown its own visual state.
- "All (N)" counts only hosts missing the build — SEEN in both photos.
- Download in progress, failed, cache full, host offline — not visible. INFERRED states needed: downloading (with %), failed (retry), offline host (disabled, reason).
- All hosts cached — INFERRED: no buttons, "All" hidden or disabled.

## Interactions
- Big Download: saves the artifact through the browser.
- Per-row "↓ Download": asks that agent host to fetch the build into its local cache.
- "↓ All (N)": does the same for every host missing it.
- No progress UI visible after clicking (not photographed).
- How often cache state refreshes: unknown; the 3-second change implies it is fetched asynchronously after first render.

## Data it needs
- Hosts list: our `hosts` module (per `machineId`); online/offline from heartbeats.
- **Per-host cache contents**: our agent keeps a cache keyed by build id (`backend/src/agent/installer.ts:20-27`, `cachedBuildPath` l.363, `isCacheValid` l.376, size-verified), and the hub already tells agents what to pre-stage (`getPrestageBuildsForMachine`, `backend/src/modules/device-installs/install-runs.service.ts:724-760`, sent in the heartbeat response `backend/src/modules/hosts/hosts.routes.ts:153-174`, on by default via `AGENT_PRESTAGE_BUILDS` in `backend/src/config/env.ts:53`). **But the agent never reports what it holds**, so the hub cannot render this list truthfully. Missing: `cachedBuilds: [{ buildId, sizeBytes, at }]` in the heartbeat body, stored per `machineId`.
- An explicit "cache this build on host X" request: Missing; today pre-staging is automatic only (14-day window, at most 3 builds, `PRESTAGE_WINDOW_MS`/`PRESTAGE_MAX`).
- Browser download of the artifact: **Missing** — `GET /builds/:id/artifact` is agent-token only (`backend/src/modules/builds/builds.routes.ts:78`), intentionally.
- Cache eviction: none on the agent ("No eviction yet", `installer.ts:23-25`), so "cache everything everywhere" with an All button would fill agent disks.

## Copy
- Button carries the size: "Download · <size>" — sets expectations before a 600 MB transfer.
- Caption explains the *why* in one line ("so nearby devices install faster"). Fix the "selected" wording unless selection exists.
- Suggested state words: "Cached", "Not cached", "Caching… 42%", "Couldn't cache — retry", "Host offline", "Checking…".

## Our status — Partial (mechanism present, surface missing)
- Agent cache + size verification + shared in-flight download: Present (`installer.ts:355-440`).
- Hub-driven pre-staging: Present, automatic (`install-runs.service.ts:724-760`; agent side `backend/src/agent/agent.ts:112-129`, once per agent run, not retried until restart).
- Per-host cache visibility, manual "cache on host", "cache on all": Missing.
- Browser download: Missing (deliberately agent-only today).

## Research
- Shape of the list is a classic "fan-out with per-target status" — GitHub Actions' matrix job list and Buildkite's parallel job list show each target with its own state chip and a retry per target; copy that, with a text label per state, not only a dot (WCAG 1.4.1).
- Progress: announce completion via a polite live region (WCAG 4.1.3); avoid animating spinners for users with `prefers-reduced-motion`.
- Browser download of large artifacts: serve with `Content-Disposition: attachment`, `Content-Length`, and Range support (we already implement Range for agents, `builds.routes.ts:78-108`, `byte-range.ts`) — reuse it behind user auth + RBAC.
- Cache eviction: LRU with a byte budget is the standard (e.g. Gradle/Bazel remote caches, Docker image GC thresholds); make the budget an agent setting.

## Realistic build plan
1. **Agent — report cache contents** (S/M): include `cachedBuilds` (ids + sizes, size-verified) in heartbeat; bump `AGENT_PROTOCOL_VERSION`; hub stores per `machineId` (on the host record). Old agents report nothing → hub shows "unknown", not "not cached". Dep: none.
2. **BE — `GET /builds/:id/cache`** (S): per-host state `{ machineId, name, online, state: 'cached'|'missing'|'caching'|'failed'|'unknown', progress }`.
3. **BE + agent — explicit cache request** (M): `POST /builds/:id/cache { machineIds? }` adds to that host's desired pre-stage set (reuse the prestage channel instead of a new one); agent reports progress via the existing install report style. RBAC: operator/admin. Risk: the agent only tries each prestage once per run (`agent.ts:112-129`); explicit requests need retry semantics.
4. **Agent — eviction** (M): byte budget + LRU before accepting manual "All" caching. Should land before or with 3.
5. **BE — user download route** (S): `GET /builds/:id/download` with user auth, RBAC, Range, `Content-Disposition` filename `<project>-<platform>-<version>.<ext>`. Audit to activity log. Dep: decide RBAC (viewer allowed?).
6. **FE — block** (M): Download button with size; host list with text states, per-row action, "Cache on all missing (N)"; caption.
7. **Tests**: agent heartbeat test with cache list; unknown vs missing rendering; route RBAC + Range tests (existing `artifact-route.test.ts` as template).

Risks: hosts with offline agents; disk pressure; protocol version skew (old agents must render as "unknown").

## Acceptance checks
- A host whose cache state is not yet known shows "Checking…" or "Unknown", never the same as "Cached".
- Each host row states its cache state in text; the dot (if kept) is decorative.
- "Cache on all missing (N)" counts only online hosts that lack the build; offline hosts are listed with a reason and are not counted.
- Clicking a per-host cache action shows progress and ends in "Cached" or an error with retry.
- The browser Download button saves a file whose sha256 matches `Build.checksum`.
- An agent cache never exceeds its configured byte budget after a manual "all" request.
