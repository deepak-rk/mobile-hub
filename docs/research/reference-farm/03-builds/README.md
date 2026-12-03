# Builds — reference farm, component by component

Photos covered (all `.webp`, taken 2026-12-03): 191902 (catalogue), 191905 (build list), 191909 (build detail top), 191912 (detail, 3 s later, scrolled), 191914 (install picker end, team breakdown, contributors), 191919 (contributors, changelog).

Page flow in the reference: catalogue `/builds` → build list `/builds/<platform>/<app>` → build detail `/builds/<platform>/<app>/<opaque id>`. Ours: `/builds` → `/builds?project=` → a dialog (no URL).

## Components
1. [Catalogue header](01-catalogue-header.md) — title, Activity button with count + NEW, All/Downloaded tabs, platform chips, totals.
2. [App card](02-app-card.md) — icon or monogram, platform pills as links, latest/build/uploaded/builds facts, downloaded/installed badges.
3. [Build list table](03-build-list-table.md) — header summary, search, absolute/relative toggle, sortable table with commit, branch, size, on-hub, build type, installed, contributors.
4. [Build detail header + release commit](04-build-detail-header.md) — platform/env/build-type pills, mono facts line, commit card.
5. [Download & agent cache](05-download-and-agent-cache.md) — browser download, per-host cache list with "All (N)".
6. [External device install](06-external-device-install.md) — QR + link + Copy; signed short-lived link design; iOS OTA limits.
7. [Install-on-device picker](07-install-on-device-picker.md) — select all (eligible of total), per-device artifact-source state, per-row Download + Install.
8. [Team breakdown](08-team-breakdown.md) — teams from ticket keys, count + % bars.
9. [Top contributors](09-top-contributors.md) — ranked authors with last-commit time.
10. [Commit changelog](10-commit-changelog.md) — commits between builds, ticket pills, load more; generic commit-range retrieval across Git hosts.

## What matters most (ranked)
1. **Show the provenance we already store and make builds linkable** (03, 04): build #, commit, branch, search, dates, a real build page URL. Small, all frontend; but providers other than the webhook leave provenance null — fix that too (10, task 6).
2. **Commit range per build** (10): one stored range feeds changelog, teams and contributors. Needs a commit-source adapter and a base-build rule that does not rely on build numbers.
3. **Agent cache visibility** (05, 07): we have the cache and pre-staging, but the agent never reports what it holds. One heartbeat field unlocks the cache list and the per-device "cached / will download" state. Must render "unknown" distinctly.
4. **Build type (debug/release)** (03, 04): drives what testers install; not in our model.
5. **External install via signed, expiring hub link** (06): useful, but only with a token design; never the source URL.
6. Catalogue polish (01, 02): totals in GB, platform filter, Downloaded view, build activity events.

## Things the reference gets wrong (do not copy)
- Totals and sizes in unscaled MB (234359.2 MB).
- Date column overlaps the commit column; search placeholder clipped.
- Agent cache shows "unknown" the same as "cached" (191909 vs 191912).
- External link is a permanent direct repository URL.
- One person counted twice in contributors (no identity merge); team % ignores commits without ticket keys; changelog never states its base.
- Sort by build # across two numbering series puts older builds above newer ones.
