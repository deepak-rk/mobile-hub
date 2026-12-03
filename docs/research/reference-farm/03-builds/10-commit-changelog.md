# 10 — Commit changelog between builds (with ticket links)

Photo: 20261203_191919 (bottom of the build detail page).

## Purpose
List the commits that went into this build since the previous one, with ticket keys, so a tester can see exactly what changed and what to test. It is also the data source for team breakdown (08) and contributors (09).

## Anatomy
Full-width collapsible card at the bottom of the detail page.
1. **Header row**: "Changelog" (bold white, sentence case) + **count badge "5+"** (small, blue fill, white text, rounded) — the "+" signals more exist than loaded. Far right: a **chevron-up** (section is expanded; click to collapse).
2. **Entries**, separated by hairlines, each two lines:
   - Line 1: optional **ticket-key pill** before the title — small, **blue fill, light text, monospace uppercase**, "<KEY>-<number>"; then the commit subject, **bold white**, untruncated at this width (long merge-PR titles with source branch paths).
   - Line 2 (smaller, grey): **10-character SHA** in monospace, "· <group> (<author>)", "· 2d ago".
   - Only 2 of the 5 visible entries have a ticket pill; the others have none (no placeholder).
   - Entries include **merge commits** ("Merge branch '<integration branch>' into <feature branch>") — noise for a tester.
3. **"Load 5 more"** link at the bottom-left — blue text, no button chrome. Pagination by 5.

Notes:
- The SHA is 10 characters here, 7 in the header (04) — inconsistent.
- Whether the ticket pill is a link to the tracker is not visible (styled like a pill, not underlined). INFERRED link.
- The range's start is not stated anywhere ("since build #… " is missing). The previous build in the table (#8768) has the same head commit title as this one (#8773), yet this changelog lists ≥10 commits — so the range is probably measured from some other base (previous release tag, or previous build on a different branch). The UI does not say which, and that is the main usability gap.

## States and variants
- Expanded with more to load — SEEN.
- Collapsed — INFERRED (chevron).
- All loaded (badge without "+", no "Load more") — INFERRED.
- First build / no previous build / range unavailable / Git host error / range too large — not visible.
- Entry with vs without ticket pill — SEEN.

## Interactions
- Collapse/expand via the header chevron.
- "Load 5 more" appends 5 entries.
- INFERRED: SHA and ticket pill link out to the Git host and the tracker.

## Data it needs
- Base and head commit for this build: head = `provenance.commitSha` (`backend/src/modules/builds/build.model.ts:26`); base = head of the *previous comparable build* (same project + platform + variant + build type/branch). We store the head SHA only when the webhook provider supplies it.
- Commit list in range: sha, subject, author name/e-mail, date, parent count (to filter merges). Not stored.
- Ticket pattern + URL template (org config) — Missing.
- Git host connection (type, base URL, repo, token) — Missing; nothing in config today.

## Copy
- Header: "Changelog · <n> commits since build #<prev> (<prev version>)" — name the base explicitly.
- Empty/edge states: "First build on this platform — no earlier build to compare." / "Commit history unavailable: the build source recorded no commit." / "Couldn't reach the Git host — retry." / "Showing 250 of 1,342 commits."
- Ticket pills: the key only; the title stays the commit subject.

## Our status — Partial (different meaning)
`frontend/src/features/builds/components/Changelog.tsx:1-42` + `lib/changelog.ts:1-38`: a per-*version* changelog — one entry per build, showing that build's head commit title (or build number), `branch @ sha7`, and "replaces <previous version>" on the same platform. It does not list the commits between builds, has no ticket parsing, no authors, no paging. Accountability rows: page 4 "Build number order ≠ commit order — No changelog ranges", page 8 "changelog of the commits between two builds with ticket links" = gap.

## Research — getting a commit range between two builds, generically
Two strategies; support both behind one `CommitSource` interface (mirrors the `BuildProvider` adapter rule in root CLAUDE.md):

**A. Git host REST APIs (no clone):**
| Host | Call | Notes |
|---|---|---|
| GitHub / GHES | `GET /repos/{owner}/{repo}/compare/{base}...{head}` (https://docs.github.com/en/rest/commits/commits#compare-two-commits) | Three-dot = from merge base. Returns up to 250 commits per response; paginate with `per_page`/`page` for more. `commits[].commit.author`, `author.login`, `parents` (for merge filtering). |
| GitLab | `GET /projects/:id/repository/compare?from=&to=&straight=` (https://docs.gitlab.com/api/repositories/#compare-branches-tags-or-commits) | `straight=false` (default) compares from the merge base; response has `commits[]` and a `compare_timeout` flag on huge ranges. |
| Bitbucket Data Center | `GET /rest/api/latest/projects/{key}/repos/{slug}/commits?since={base}&until={head}` (https://support.atlassian.com/bitbucket-data-center/kb/how-to-diff-arbitrary-commits-using-rest-api/) | `since`/`until` accept refs or SHAs (not dates); also `compare/commits?from=&to=`; paged with `start`/`limit`. |
| Bitbucket Cloud | `GET /2.0/repositories/{ws}/{repo}/commits?include={head}&exclude={base}` (https://developer.atlassian.com/cloud/bitbucket/rest/api-group-commits) | include/exclude is the cloud equivalent of `base..head`; paged. |
| Azure DevOps | `GET .../git/repositories/{repo}/commits?searchCriteria.itemVersion.version={base}&searchCriteria.compareVersion.version={head}` with `versionType=commit` (https://learn.microsoft.com/en-us/rest/api/azure/devops/git/commits/get-commits) | Returns commits reachable from compareVersion not from itemVersion. |

**B. Local mirror (works with any Git host, including ones without an API):** keep a partial mirror on the hub (`git clone --mirror --filter=blob:none <repo>`), `git fetch` on demand, then `git log --no-merges --format=%H%x1f%an%x1f%ae%x1f%aI%x1f%s base..head` (https://git-scm.com/docs/git-log, https://git-scm.com/docs/partial-clone). Applies `.mailmap` for free. Costs disk and a credential on the hub; needs a fetch timeout.

**Choosing the base build:** the previous `ready` (or ever-fetched) build of the same project + platform + variant whose head commit is an ancestor of this head; fall back to the previous build by `sourceTimestamp`. Never by build number alone — the reference shows two numbering series in one list (03). Record `baseBuildId` with the computed range so the UI can say "since #…".

**Ticket links:** configurable regex + URL template (`https://tracker.example/browse/{key}`); Jira-style keys `ABC-123` are the common default (https://support.atlassian.com/jira-software-cloud/docs/reference-issues-in-your-development-work/).

**Comparable tools:** Jenkins shows "Changes" per build from the SCM between this and the last build; GitHub release notes generation lists merged PRs between tags; Buildkite/GitLab show commit ranges per pipeline. All name their base.

**Accessibility:** header toggle = APG disclosure pattern with `aria-expanded` (https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/); "Load more" must move focus to the first newly loaded item or announce "5 more commits loaded" (WCAG 4.1.3). Ticket pill links need a name like "Ticket ABC-123".

## Realistic build plan
1. **Config — commit source** (S): `build.commitSource: { type: 'github'|'gitlab'|'bitbucket-dc'|'bitbucket-cloud'|'azure'|'local-mirror'|'none', baseUrl, repo, tokenEnv }`, plus ticket pattern/URL template (shared with 08). Secret via env, never YAML.
2. **BE — `CommitSource` adapters** (M each; start with one): `listRange(base, head, { limit, cursor })` → normalised commits `{ sha, subject, authorName, authorEmail, authorLogin?, date, isMerge }`. Start with GitHub + local mirror; others as contributions. Tests with recorded fixtures.
3. **BE — base selection + cache** (M): compute on first view (or on fetch completion), store `CommitRange { buildId, baseBuildId, baseSha, headSha, commits[], truncated, fetchedAt, error }` in its own collection (commits immutable → cache forever). Cap stored commits (e.g. 1,000) with `truncated`.
4. **BE — route** (S): `GET /builds/:id/changelog?cursor&limit` returning range metadata + page + derived teams (08) + contributors (09) from the same list.
5. **FE — changelog card** (M): header naming the base, count badge, ticket pills as links, SHA link, merge commits hidden by default with a toggle, "Load more" with focus management, every edge-state message above. Replace or sit beside our per-version changelog.
6. **Provider work** (M): make providers actually populate `commitSha` — Nexus/S3 can read it from artifact metadata/attributes or a sidecar file; without it everything above is idle. This is the real dependency.
7. **Tests**: base selection with two build-number series; force-pushed head not descending from base (show "history rewritten — showing last N commits"); API pagination; host error states.

Risks: tokens for the Git host on the hub (secret handling, least-privilege read-only); rate limits (cache aggressively); history rewrites; monorepos (filter by path — GitHub compare has no path filter, local mirror does `-- <path>`).

## Acceptance checks
- For two builds with known head SHAs, the changelog lists exactly `git log --no-merges base..head` (fixture repo test).
- The header names the base build ("since #<n>"); a first build says there is no earlier build.
- Ticket keys matching the configured pattern render as links using the template; non-matching text is untouched.
- Merge commits are hidden by default and can be shown.
- When the Git host is unreachable, the card shows a retryable error and the rest of the page still renders.
- Teams (08), contributors (09) and changelog counts come from the same stored range and agree.
