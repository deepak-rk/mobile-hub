# 09 — Top contributors (per-build)

Photos: 20261203_191914 (right panel), 20261203_191919 (same, top). Also the avatar stacks in the build table (20261203_191905).

## Purpose
Who authored the changes in this build, ranked, so testers know whom to contact about a regression and leads see who shipped what.

## Anatomy
Right half of the two-panel row. Bordered panel.
1. Section label "TOP CONTRIBUTORS" — small uppercase, letter-spaced, bold.
2. Five ranked rows, separated by hairlines:
   - **Rank badge**: small circle with the number. Rank 1 = **blue fill, white digit**; ranks 2–5 = **grey fill/outline, white digit**.
   - **Avatar**: larger circle, solid colour (green, orange, cyan, teal, coral) with **white two-letter initials**. No photos.
   - **Name** (bold white) over **"last 2d ago"** (small grey) — time of that person's latest commit in range.
   - **Count**, right-aligned: rank 1 in **blue**, others in white; bold digits.
3. No "show all" link; list stops at 5.

**Identity defect (seen):** the same display name appears at **rank 2 (3 commits) and rank 4 (2 commits)**, with different avatar colours. The tool groups by raw author identity (likely e-mail), so one person with two e-mail addresses is counted twice and ranked wrong (5 combined would be rank 2 with a different total). Prior notes missed this.

**Count mismatch:** the five counts sum to 15, more than the visible changelog (5 shown + 5 more = 10). Either the contributor panel counts a larger range than the changelog shows, or it counts co-authors/merge commits. Unresolved from the photos — but it means the panels can disagree.

## States and variants
- Rank 1 emphasis (blue badge + blue count) — SEEN.
- Fewer than 5 contributors, none (no commit data) — INFERRED.
- Ties (several "2") — SEEN: ties are ranked 3, 4, 5 without tie marking.
- Hover / link to person — not visible.

## Interactions
- None visible. INFERRED useful: click a contributor to filter the changelog to their commits.

## Data it needs
- Commit range with author name + e-mail + date (see 10).
- Identity merge: a `.mailmap`-style alias table (org config or the repo's own `.mailmap`).
- Ours: none (no author fields; `IBuildProvenance` has only `commitSha`, `commitTitle`, `branch`, `buildNumber`, timestamps — `backend/src/modules/builds/build.model.ts:23-30`).

## Copy
- "<Name> · last <relative>" and a count; add a unit for screen readers ("6 commits").
- When merged identities are shown, keep the canonical name only.

## Our status — Missing
No contributors anywhere in builds code. Plan §11.3 item 10 lists it.

## Research
- Identity: Git's `.mailmap` maps multiple names/e-mails to one canonical identity (https://git-scm.com/docs/gitmailmap); `git shortlog -sne` applies it. Use the repo's `.mailmap` when available, plus an org-level alias list.
- Host APIs return an author *account* where known (GitHub `author.login`, GitLab author e-mail; Bitbucket `author.user`); prefer the account id over the raw e-mail for grouping.
- Avatars: initials on colour need 4.5:1 contrast for the text (WCAG 1.4.3); several reference colours (cyan, light green) with white text would fail. Derive colour from a stable id hash.
- Rank emphasis by colour only (blue #1) is fine as decoration because the rank number is text.
- Privacy: showing e-mails in a lab UI may not be acceptable for every org — show names, keep e-mails server-side.

## Realistic build plan
1. **BE — contributor aggregation** (S, dep: 10): group commits in range by canonical identity; return top N with `count`, `lastAt`; exclude merge commits by default (configurable) so the count matches the changelog.
2. **Config — alias table** (S): `build.changelog.authorAliases: [{ canonical, emails: [] }]`; also read `.mailmap` when the commit source is a local mirror.
3. **FE — panel** (S): rank, initials avatar (contrast-checked palette), name, last relative time, count with unit; click filters changelog.
4. **FE — table avatar stack** (S, dep: 1): top 3–4 + "+N", accessible name listing names.
5. **Tests**: two e-mails of one person merge into one row; counts equal the changelog's commit count for the same filter.

Risk: count consistency across panels — compute all three (teams, contributors, changelog) from the same stored commit list.

## Acceptance checks
- One person with two e-mail addresses (listed in the alias table or `.mailmap`) appears once with the combined count.
- The sum of contributor counts equals the number of non-merge commits in the changelog for that build (or the panel says otherwise).
- Avatar initials meet 4.5:1 contrast on every palette colour.
- Each row is announced as "<rank>. <name>, <n> commits, last <time>".
