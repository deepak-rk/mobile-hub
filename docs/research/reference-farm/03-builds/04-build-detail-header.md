# 04 — Build detail header and release commit card

Photo: 20261203_191909 (top). URL: `/builds/<platform>/<app>/<opaque id>`.

## Purpose
Identify exactly which artifact this page is about (app, platform, environment, build type, version, build number, size, commit, age) and show the commit it was built from, so a tester can confirm "this is the build with my change" before installing.

## Anatomy
1. **Breadcrumb**: "Builds / <APP> / Android · <ENV> · #8773" — small, white; slashes between levels, middle dots inside the last level. Unlike the list page, there is no back chevron here.
2. **App icon** (~48px rounded square, real icon).
3. **Title row**: app name, large bold; then three pills in a row:
   - "ANDROID" — **green fill, dark green uppercase text**, letter-spaced (same style as the catalogue pill).
   - "<ENV>" — **blue fill, white uppercase**.
   - "⚠ Release" — **amber fill, warning triangle, dark text**, mixed case (same as the table's Constraints cell).
4. **Facts line** under the title, monospace, bold for the first two items: "v26.12.0 · Build #8773 · 603.5 MB · dd5572f · 15h ago". Short SHA is 7 chars here; the changelog uses 10 (inconsistency).
5. **Release commit card**: full-width panel, 1px border, rounded, slightly lighter fill.
   - Label "RELEASE COMMIT": small, uppercase, wide letter-spacing, bold, grey-white (section-label style used across the page).
   - Commit subject: bold white, one long line (a merge-PR title including source branch), not truncated at this width.
   - Meta line: "<group> (<author name>) · 2d ago" — smaller, grey. The "group" is the commit's author organisation/display prefix.
   - No SHA link, no ticket pill, no "view on Git host" link in this card.

Detail worth noting: the commit is **2d old** while the build is **15h old** — the card makes build lag visible without saying so.

The URL's last segment is an opaque, base64-looking token. Decoding the visible characters suggests it is the base64 of the artifact **file name**, which ends in `.zip` — i.e. the reference identifies builds by encoded storage file name, not by a database id. INFERRED.

## States and variants
- Release build — SEEN (amber pill). Debug build — INFERRED: slate "Debug" pill as in the table.
- Fresh vs old build — only relative time differs.
- Build not on hub / purged / corrupt — not visible; the reference shows no status pill in the header.
- Missing commit info — not visible; INFERRED the card would be absent or empty.

## Interactions
- Breadcrumb levels are links (Builds → catalogue; app → build list).
- Nothing else in this block appears interactive (SHA is plain text).

## Data it needs
- `project`, `platform`, `version`, `sizeBytes`, `createdAt` / `provenance.sourceTimestamp` — present (`backend/src/modules/builds/build.model.ts:32-67`).
- `provenance.buildNumber`, `commitSha`, `commitTitle`, `branch` — fields present (l.23-30), populated only by the webhook provider.
- Commit author name, author group, commit date — **Missing** (no fields).
- Environment — **Missing**.
- Build type — **Missing** (see 03).
- A stable, shareable build URL — **Missing**: our detail is a dialog with local state (`BuildsPage.tsx:27`, `:103`), so it cannot be linked.

## Copy
- Section label style: short uppercase noun phrase ("RELEASE COMMIT").
- Meta: "<who> · <relative time>".
- Facts line separated by middle dots, version prefixed with "v", build number with "Build #".

## Our status — Partial
`frontend/src/features/builds/components/BuildDetailDialog.tsx`: dialog titled "<project> · <version>" (l.56) with a status badge and a definition list including size, sha256 (copyable), branch, commit SHA, commit title, build number, source timestamp, purged time (l.103-152); actions Remove local copy / Download again / Install (l.57-84). We show *more* truth (status, checksum, purge state) but as a dialog, with no commit card styling, no author, no environment or build-type pills.

## Research
- Make the build a page, not a modal: deep links matter for "please install build X" messages. Use the database id in the URL (`/builds/:platform/:project/:buildId`), not an encoded file name — file names change and leak storage layout.
- Commit link: when the org config declares a Git host URL template (e.g. `https://<host>/<repo>/commit/{sha}`), link the SHA; GitHub, GitLab, Bitbucket and Azure DevOps all have a stable per-commit URL.
- Pills: amber "⚠ Release" uses icon + text, so it passes WCAG 1.4.1; check the dark-on-amber and white-on-blue contrast (1.4.3).
- Breadcrumbs: APG breadcrumb pattern, `nav aria-label="Breadcrumb"`, `aria-current="page"` on the last item (https://www.w3.org/WAI/ARIA/apg/patterns/breadcrumb/).

## Realistic build plan
1. **FE — build detail page route** (M): `/builds/:platform/:project/:buildId`, moving the dialog body into a page; keep the dialog only as a quick-peek if wanted. Update links from the table and from device install history. Dep: 03's route.
2. **FE — header + facts line** (S): pills for platform, variant (we have `variant`), build type (when known); mono facts line; status pill when not `ready` (keep our honesty).
3. **BE — commit metadata fields** (S): extend `IBuildProvenance` with `commitAuthorName`, `commitAuthorEmail`, `commitDate` (nullable); accept them in the webhook provider schema (`providers/webhook-build-provider.ts:19-30`).
4. **Config — commit URL template** (S): optional `build.commitUrlTemplate` in org config; validated in `ConfigService`.
5. **FE — release commit card** (S): only rendered when `commitTitle` or `commitSha` is known; otherwise one muted line "The build source recorded no commit."
6. **Tests**: page renders by id; 404 for unknown id (backend already 404s CastErrors per TODO 2026-11-21); null provenance renders the muted line.

Risk: an "environment" pill needs a decision on whether environment is a property of the build (backend URL baked in) or of the run. Ask the owner before adding a field.

## Acceptance checks
- A build has a URL that, pasted into a new tab, opens the same build.
- The header shows platform, variant (when set) and build type (when known) as text pills, plus version, build #, size, short SHA and age.
- When the build is not `ready`, the header says so (purged / corrupt / downloading).
- The commit card shows title, author and commit age when known; the SHA links to the Git host when a template is configured.
- With no provenance, no empty card is rendered.
