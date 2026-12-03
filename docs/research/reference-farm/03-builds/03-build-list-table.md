# 03 — Build list (per app + platform): header, search, date toggle, table

Photo: 20261203_191905. URL pattern: `/builds/<platform>/<app>`.

## Purpose
Every build of one app on one platform, newest first, with enough metadata (commit, branch, build type, who contributed, whether it is on the hub, how many devices run it) to pick the right build without opening each one. This is the page testers use to answer "which build has my fix?".

## Anatomy
**Page header**
1. Breadcrumb "‹ Builds / <APP>" — small, white, chevron-left back affordance, slash separator. No platform in the breadcrumb even though the URL has it.
2. App icon (~48px), app name in large bold, short code in smaller lighter text right of it, then an **environment pill** ("UAT"-style key): small, **blue fill, white uppercase text**.
3. Summary line under the name: "43 builds · latest **v26.12.0** · **Build #8773** · 03 Dec 2026, 03:59". Version and build number in **bold monospace**; the date is absolute (day month-abbrev year, 24h time) regardless of the table's date toggle.
4. **Search input** (left, below header): rounded, 1px outline, magnifier icon, placeholder "Search build #, version, commit, contributor" — **the placeholder is clipped** ("contributo") because the input is too narrow. Small grain, worth not repeating.
5. Right side, same row: "43 builds" (count, white, medium) and an **"Absolute" toggle button** — small outlined button with a calendar icon. Label shows the current date mode (absolute); clicking presumably switches to relative ("15h ago"). Whether the label shows the current mode or the target mode is ambiguous — a known toggle-labelling trap.

**Table** (full width, bordered container, rounded corners)
6. Header row: uppercase, wide letter-spacing, small bold type, white-grey.
   - "# ↓" — **blue text with a down arrow**: the active sort column (descending).
   - "VERSION ▾", "DATE ▾", "BRANCH ▾", "CONSTRAINTS ▾", "CONTRIBUTORS ▾" — the ▾ marks sortable/filterable columns (could be a sort or a filter menu; not distinguishable).
   - "COMMIT", "SIZE", "DOWNLOADS", "INSTALLED" — no ▾, not sortable.
   - Last column (actions) has no header.
7. Rows (tall, ~70px; thin blue-grey separators; no zebra striping visible):
   - **#**: "#8773" bold monospace-ish.
   - **Version**: "26.12.0" bold monospace.
   - **Date**: "03 Dec 2026, 03:59". **Defect:** the date column is narrower than its text, so the time **overlaps the first characters of the commit message** ("03:5Merge…"). Layout bug in the reference; do not copy.
   - **Commit**: commit subject (usually a merge-PR title), bold, single line, truncated with ellipsis.
   - **Branch**: pill, **amber/yellow fill, dark text, monospace, lowercase as spelled**, fixed max width, ellipsis truncation (e.g. "tags/<name>…", "<TEAM>/<feature>…", or a plain integration-branch name).
   - **Size**: "603.5 MB", monospace bold.
   - **Downloads**: "—" when the build is not on the hub; otherwise a **green-filled pill "↓ 838.7 MB"** (seen on one row only). So "Downloads" really means "held on the hub", and it shows the size, not a count.
   - **Constraints** (build type): "⚠ Release" — **amber fill, warning-triangle icon, dark text**; or "Debug" — **slate/grey fill, white bold text**, no icon. Release builds are the flagged ones.
   - **Installed**: integer count of devices; "0" in muted grey, non-zero ("10", "8", "1") in bold white. Centered.
   - **Contributors**: overlapping stack of 3–4 coloured circular avatars with white initials, then a grey "+1" overflow circle (absent when ≤ 3–4).
   - **Action**: "View / Install →" — filled blue button, white text, right arrow; the only primary action per row.
8. Scrolling continues below the fold (a next row's amber pill and blue button peek at the bottom edge).

**Notable data patterns**
- Two **build-number series in one list**: #87xx rows are Release, #42x rows are Debug. Sorted by "#" descending, #428 (30 Nov) sorts *below* #8713 (21 Nov). So "#" order ≠ chronological order when two pipelines feed one list. The summary line's "latest" also uses the big series.
- Release rows show Installed = 0 throughout; Debug rows show 10, 8, 1. On this farm, testers install debug builds; the release flag explains why.
- Release ~603 MB vs debug ~839 MB.

## States and variants
- Sorted column active (blue + arrow) vs sortable (▾) vs not sortable — SEEN (191905).
- Downloads: on-hub pill vs dash — SEEN.
- Build type Release (amber + icon) vs Debug (slate) — SEEN.
- Installed zero (muted) vs non-zero (bold) — SEEN.
- Contributors with and without overflow — SEEN.
- Date mode absolute — SEEN; relative — INFERRED.
- Search with no results, loading, error, purged/corrupt builds — not visible. The reference has no status column, so a broken artifact would be indistinguishable here.

## Interactions
- Click a sortable header to sort; probably toggles asc/desc.
- ▾ on Branch/Constraints/Contributors may open a filter menu (e.g. only Debug, only one branch) — INFERRED.
- Typing in search filters by build number, version, commit text, contributor name (per placeholder).
- Absolute/relative toggle flips every Date cell.
- "View / Install →" opens the build detail page (`/builds/<platform>/<app>/<opaque id>`), see 04.
- Breadcrumb "Builds" goes back to the catalogue.

## Data it needs
| Column | Ours (`backend/src/modules/builds/build.model.ts`) | Gap |
|---|---|---|
| # | `provenance.buildNumber` (l.24) | Only the webhook provider can fill it (`providers/webhook-build-provider.ts:19-36`); Nexus/S3/URL set null (`providers/provenance.ts`). |
| Version | `version` | — |
| Date | `provenance.sourceTimestamp` ?? `createdAt` | — |
| Commit | `provenance.commitTitle`, `commitSha` | webhook only |
| Branch | `provenance.branch` | webhook only |
| Size | `sizeBytes` | — |
| Downloads (on hub) | `status === 'ready'` + `sizeBytes` | — |
| Build type | — | **Missing.** `IBuildConstraints` (l.10-14) has `minOsVersion`, `architecture`, `features`; no `buildType: 'debug' \| 'release' \| null`. For Android it can be read from the manifest's `android:debuggable`; for iOS from the provisioning profile (`get-task-allow`). |
| Installed | `installed-counts` endpoint (device-installs) | Present |
| Contributors | — | **Missing**; needs commit range + authors (see 09, 10). |
| Environment pill | — | **Missing**; accountability row 232 notes builds carry no environment field. |

## Copy
- Placeholder enumerates searchable fields: "Search build #, version, commit, contributor".
- Count echo next to the toggle: "<n> builds" (should update to "<m> of <n> builds" when filtered — the reference does not show that).
- Row action names both outcomes: "View / Install".
- Dash for "not on hub", never "0 MB".

## Our status — Partial
`frontend/src/features/builds/components/ProjectVersionTable.tsx:19-151`: TanStack table with sortable Version, Platform, Status (+ progress bar, corrupt message), Size, sha256, "On devices", Fetched (relative), On disk at, View. Lives at `/builds?project=<name>` (`BuildsPage.tsx:26`), not a platform-scoped route. Missing: build #, commit, branch, build type, contributors, search, absolute/relative toggle, header summary line. Ours is better on: status/progress/corrupt visibility, "unknown is a dash, never 0" for installed counts (l.68-71).

## Research
- Sortable tables: WAI-ARIA APG sortable table example — sort buttons inside `<th>`, `aria-sort` on the active header only (https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/). The ▾ glyph alone is not an accessible name; the button needs text.
- Truncated cells (commit, branch): provide the full value via `title` and, better, an accessible tooltip or expandable row; WCAG 1.4.13 Content on Hover or Focus (https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus).
- Relative vs absolute dates: GitHub shows relative with absolute in a tooltip and a `<time datetime>` element; a global toggle is a reasonable addition but persist it per user. Always emit `<time datetime="ISO">`.
- Build numbers from several pipelines: Jenkins/Buildkite number per pipeline; never sort a cross-pipeline list by number alone. Default to date, or sort by (pipeline, number).
- Avatar stacks: give the group an accessible name ("Contributors: A, B, C and 1 more").
- Android debuggable flag: https://developer.android.com/guide/topics/manifest/application-element#debug ; reading it needs `aapt2 dump badging` or parsing the binary manifest.

## Realistic build plan
1. **FE — route `/builds/:platform/:project`** (S): keep `?project` as a redirect. Dep: none.
2. **FE — show stored provenance** (S): add #, Commit, Branch columns from `provenance`; dash when null. Plan §11.3 item 8 calls this "presentation only" — true.
3. **FE — search** (S): client-side filter over build #, version, commit title/sha, branch (contributors later). URL-synced. "<m> of <n> builds".
4. **FE — date mode toggle** (S): absolute/relative, persisted in localStorage per viewer; `<time>` with the other format as tooltip. Label the toggle with its *current* state and `aria-pressed`.
5. **BE — build type** (M): add `constraints.buildType`; webhook provider accepts it; Android: read `debuggable` from the APK at validation time (needs a manifest parser — ask before adding a dependency); iOS: from embedded profile. Null when unknown; UI shows nothing for null.
6. **BE — server-side list with paging + search** (M): `GET /builds?project&platform&q&sort&cursor` — today `GET /builds` returns all rows (`builds.routes.ts:41-44`). Needed before hundreds of builds.
7. **FE — contributors column** (M): dep on 10's commit-range data.
8. **Tests**: column rendering with null provenance; sort by date default; search; `aria-sort` presence.

Risks: provenance is null for three of four providers, so most columns will be dashes unless the org uses the webhook provider or we add CI metadata lookups (Nexus/S3 object metadata could carry `buildNumber`/`commit`). Be honest in the UI ("source records no commit") rather than hiding columns silently.

## Acceptance checks
- `/builds/android/<project>` lists only that platform's builds; the header shows count, latest version and build number.
- Default sort is by date descending; sorting by "#" is available and documented as per-pipeline.
- Date column never overlaps the commit column at 1280px width (no truncation collision).
- Search "8773" finds the build by number; search by a commit word finds matching commit titles.
- Absolute/relative toggle persists across reloads; every date has a `<time datetime>`.
- Release builds show a build-type pill with icon + text; unknown type shows nothing, not "Debug".
- Header buttons expose `aria-sort` on the sorted column only.
