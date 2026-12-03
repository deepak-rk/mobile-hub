# 08 — Team breakdown (per-build)

Photos: 20261203_191914 (bottom-left panel), 20261203_191919 (same panel, top).

## Purpose
Show which teams' work landed in this build, so a tester knows whose features to regression-test and whom to ask. Teams are derived from ticket keys in commit messages.

## Anatomy
Left half of a two-panel row (right half is Top contributors, 09). Bordered panel, rounded.
1. Section label "SQUAD BREAKDOWN" (the reference's word for team) — small uppercase, letter-spaced, bold.
2. One row per team, stacked:
   - Team key (the ticket-key prefix, e.g. an uppercase project code) — bold, uppercase, white, left.
   - Right-aligned: "4 (67%)" — count then percentage in brackets, monospace-ish, white.
   - Under it, a full-width **horizontal bar**: track in muted blue-grey, fill in **solid blue**, rounded ends; fill length = share.
3. Only 2 teams in the photo: 4 (67%) and 2 (33%). The panel is much taller than its content (sized to match the contributors panel), leaving a large empty area.

**Denominator finding:** the two teams total **6**, while the changelog for the same build has at least 10 commits (5 shown, "Load 5 more") and the contributor counts total 15. So the percentages are of *commits carrying a ticket key*, not of all commits. The panel does not say this; commits without a key are silently dropped. Prior notes missed this.

## States and variants
- Two teams — SEEN. Single team (100%), many teams (needs a cap + "Other"), no ticket keys at all (empty) — INFERRED, not visible.
- No hover state visible; bars are not obviously interactive.

## Interactions
- None visible. INFERRED useful additions: click a team to filter the changelog to that team's commits.

## Data it needs
- Commit range for this build (see 10), each commit's message.
- Ticket-key pattern (org config): e.g. `\b([A-Z][A-Z0-9]+)-\d+\b`. Optional mapping from key prefix to a friendly team name.
- Ours: nothing. `IBuildProvenance` holds a single head commit (`backend/src/modules/builds/build.model.ts:23-30`); no commit list, no ticket parsing.

## Copy
- Label each bar with name, count and share: "<TEAM> 4 (67%)".
- Add a footnote the reference lacks: "From 6 of 10 commits that reference a ticket." and an "No ticket" row (or say it explicitly) so the chart does not overstate.
- Prefer the word "Team" over the reference's in-house term.

## Our status — Missing
No team, ticket or commit-list data anywhere in `backend/src/modules/builds` or `frontend/src/features/builds` (accountability page 8 row "Build detail: top contributors, team breakdown…" = gap).

## Research
- Chart form: a sorted horizontal bar list with direct labels is the right form for a few categories (avoid pie/donut); keep counts as text so the bar is not the only carrier (WCAG 1.4.1). Bars need 3:1 contrast against the track (WCAG 1.4.11 Non-text Contrast, https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast) — the reference's blue-on-blue-grey is borderline.
- Screen readers: render as a list (`<ul>`) with text "Team X: 4 commits, 67%"; use `<meter>` or `role="img"` + label for the bar, not an unlabelled div.
- Ticket key extraction: Jira's own smart-commit/key convention is `PROJECT-123` (https://support.atlassian.com/jira-software-cloud/docs/reference-issues-in-your-development-work/); GitHub/GitLab issue refs are `#123` / `group/project#123`, which carry no team. Make the regex configurable per org.

## Realistic build plan
1. **Config — ticket pattern + link template + team map** (S): `build.changelog.ticketPattern`, `ticketUrlTemplate`, optional `teams: { KEY: "Display name" }`. Validated in `ConfigService`.
2. **BE — derive teams from the build's commit range** (S, dep: 10's commit range): group by first ticket key per commit (decide: first key only, or count a commit for every key it mentions — document the choice). Include `untagged` count.
3. **FE — team panel** (S): sorted bars, counts, footnote with coverage, "No ticket" row; click filters the changelog.
4. **Tests**: parsing (multiple keys, lowercase, keys inside branch names in merge titles — the reference's merge titles contain team-like path segments that must not be mistaken for keys), percentage rounding sums to 100.

Risk: merge-commit titles include source-branch names, which often contain team codes; counting those double-counts a team. Exclude merge commits by default (configurable), or parse only the PR's own commits.

## Acceptance checks
- Percentages are computed over all commits in range, with an explicit "No ticket" share, or the panel states its denominator.
- Teams are sorted by count; ties sorted by name.
- Each row reads as text to a screen reader; bars meet 3:1 contrast.
- With no ticket keys in range, the panel shows one line explaining that, not an empty box.
- A commit mentioning two keys is counted per the documented rule, covered by a test.
