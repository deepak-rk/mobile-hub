# 04 · Suite and tag expression fields

Photos: 192437 (empty), 192442 (filled).

## Purpose

Choose **what** to run, in two independent parts: an optional named suite (a narrowing set, such as a feature area) and a required Cucumber **tag expression** that selects scenarios inside it.

## Anatomy

**Suite**
1. Label "Suite", bold white, **no asterisk** (optional), followed by a small **NEW** pill (light fill, tiny uppercase letter-spaced text). (192437)
2. Select, outlined, "Select suite" placeholder + chevron. (192437)
3. Filled: a suite name in bold (a feature-area name in 192442).

**Tag**
1. Label "Tag" + red asterisk.
2. Text input (not a select), placeholder "@Regression or @Sanity or @Smoke".
3. Filled: a single tag in upper case (192442). The table shows the stored value as a cyan pill ([06](06-executions-table.md)).

## States and variants

| State | Seen |
| --- | --- |
| Both empty | SEEN 192437 |
| Suite + single tag filled | SEEN 192442 |
| Expression with `and`/`not`/parentheses | INFERRED (placeholder shows `or`) |
| Invalid expression | INFERRED, no feedback visible |
| Expression matching 0 scenarios | INFERRED; summary would show TOTAL 0 |

## Interactions

Suite: pick from a list (source not visible; likely discovered from the repo like ours). Tag: free typing. No autocomplete visible; not knowable from a photo.

## Data it needs

- `suite?: string`, `tagExpression: string`.
- Ours: one `suite` string, classified as tag / feature / name by its first character or a slash (`backend/src/modules/execution/automation-commands.ts:101-117`); a tag goes to `--cucumberOpts.tagExpression`, a feature to `--spec`, a name to `--suite`. **We cannot combine a suite with a tag expression in one run.**
- Tag discovery exists: the Cucumber suite provider counts tags across feature files (`backend/src/modules/execution/suites/cucumber-suite-provider.ts:30-57`), so autocomplete is possible.

## Copy

Placeholder is an example of the syntax, which doubles as documentation.

## Our status: **Partial**

One field does both jobs. A tag expression typed into suite already works (`--cucumberOpts.tagExpression`), quoting fixed for Windows (accountability row "Argument passing to the runner").

## Research

- Cucumber tag expressions: `@a and not @b`, `(@a or @b) and @c` — https://cucumber.io/docs/cucumber/api/#tag-expressions . The reference parser `@cucumber/tag-expressions` validates syntax.
- WebdriverIO: `--suite` and `--cucumberOpts.tagExpression` can be passed together; `--spec` and `--suite` interact (spec narrows) — https://webdriver.io/docs/organizingsuites/ and https://webdriver.io/docs/frameworks/#cucumberjs .
- Autocomplete for tags: ARIA combobox with inline suggestions; do not block free text.

## Realistic build plan

| # | Ticket | Size | Depends | Risk |
| --- | --- | --- | --- | --- |
| 1 | Backend: allow `tagExpression` alongside `suite` on run trigger and saved execution; build args `--suite X --cucumberOpts.tagExpression Y` | M | — | changes `commands` shape; analytics groups by `suite`+`suiteKind` (keep both fields, add `tagExpression` to snapshot) |
| 2 | Backend: syntax check of tag expressions (dependency question to owner) | S | — | |
| 3 | Frontend: tag input with suggestions from discovered tags | S | 1 | |
| 4 | Tests: arg building for each combination; Windows quoting | S | 1 | regressions in the quoting fix |

## Acceptance checks

- Suite + tag expression produce both runner flags; either alone still works as today.
- `@a or @b and not @c` is accepted; `@a and or` is refused with a message.
- Tag suggestions come from the selected branch's feature files.
