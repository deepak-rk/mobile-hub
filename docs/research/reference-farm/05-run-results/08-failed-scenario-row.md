# 08 — Failed scenario row (collapsed)

Photos: 192123 (several rows), 192126/192129 (the same row, expanded — see 09).

## Purpose

Let someone scan eleven (or seventy) scenarios and understand each failure **without expanding anything**: which step failed, the one-line reason, how much evidence exists, and how far the scenario got.

## Anatomy

Rows sit in one bordered container, separated by hairlines. Two row shapes:

### Passed row (one line, ~44px)
1. **Pill** `PASSED` — fixed width (~80px), light-green fill, dark/white green text, uppercase, letter-spaced, *lighter* emphasis than the red pill.
2. **Scenario name** — semibold sans, white, with the scenario's quoted data kept verbatim (`Ineligible accounts "Closed" are not listed`).
3. Right side: `6✓` (steps passed, small, grey-white), then duration (`3m 13s`, mono, bold), then a chevron `›`.

Nothing else: no screenshot count, no zeros.

### Failed row (three lines, ~80px)
1. **Pill** `FAILED` — red fill, white text, same width as PASSED; vertically aligned with line 2 rather than line 1.
2. **Line 1** — scenario name, semibold white.
3. **Line 2** — the **failing step**, red, sans, preceded by a red `✖`: `✖ Then I should not see any "Blocked" status accounts in the accounts listing`.
4. **Line 3** — the **error**, red, **monospace**, smaller, single line, truncated at the row edge: `Error: Assertion failed: "Blocked" account <account number> IS visible in the accounts listing but should NOT be`.
5. Right-side counts, all small, aligned to line 1:
   - a screenshot/image icon + `1` (number of screenshots),
   - `4✓` (steps passed; green-ish tick),
   - `1✖` (steps failed; red),
   - `1–` (steps skipped; grey dash).
6. Duration `52.3s` (mono, bold) and chevron `›`.

Another failed row (bottom of 192123) shows a failure at the **first** step: counts `1 · 0✓ · 1✖ · 5–`, failing step `✖ Given I collect the transaction of "Savings" account of "$<data key>"`, error line `Error: getGlobalTransactions HTTP 504: <html><body><h1>504 Gateway Time-out</h1>` — the raw HTML body of a gateway error, **shown escaped as text**, truncated. Two consecutive rows have the same 504 error — a shared environment cause visible only by reading both.

Durations use mixed units: `3m 13s`, `52.3s`, `1m 25s`, `56.6s`.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Passed | 1 line, green pill, `N✓` only | SEEN 192123 |
| Failed (assertion) | 3 lines, red pill, step + error in red | SEEN 192123 |
| Broken (error, e.g. HTTP 504) | **identical to failed** — red `FAILED` pill — although the summary counts it as broken | SEEN 192123 (the summary says failed 0, broken 5, yet rows say FAILED) |
| Expanded | chevron turns `⌄`, error line 3 *moves* into the error box (09) | SEEN 192126 |
| Running (live) | RUNNING pill, "13.8s so far" | prior notes 192031 |
| Retried | attempt marker `1↻` next to the duration | prior notes 192031 (live); **not visible** in this finished set |
| Skipped | unknown — no skipped scenarios here | UNKNOWN |
| No screenshot | image count hidden (passed rows) | SEEN |

## Interactions

- Click anywhere on the row or the chevron toggles expansion (INFERRED from the chevron change).
- Pointer hovering over the error text in 192126 — no tooltip visible, so the full error is reachable only by expanding.
- No per-row actions (rerun this scenario, copy name, open in log) visible on the collapsed row.

## Data it needs

| Element | Ours (`scenario-details.ts:14-46`) |
|---|---|
| status | `ScenarioDetail.status` |
| name | `title` |
| failing step | first step (depth-first) with failed/broken status — derivable from `steps[]` |
| error first line | `error.message` |
| screenshot count | `images.length` + `steps[].images.length` (recursive) |
| steps passed / failed / skipped | count over top-level Gherkin steps (`steps[]`, after `splitSetup` removes hooks) |
| duration | `durationMs` |
| attempts | `retries` (`:38`) |

Nothing missing in the data; all derivable client-side or cheaply server-side.

## Copy

- Status word in the pill. For broken, say BROKEN (see 13).
- Failing step prefixed with `✖`, error prefixed with its type as the runner wrote it (`Error:`).
- Counts with glyphs; give them an accessible text equivalent ("1 screenshot, 4 steps passed, 1 failed, 1 skipped").
- Duration: pick one format (`52.3s`, `1m 25s`) — fine as is, but right-align and use tabular figures.

## Our status — Partial

`ScenarioList.tsx:277-339`:
- Summary row has status badge, title, feature, tags, "retried N×", "N example rows merged", duration (`:281-295`). Tags and the merged-examples note are **ahead** of the reference.
- **Failing step and error are not on the collapsed row.** Instead failed scenarios render **open by default** (`:280 open={isFailure(s)}`), so a run with 20 failures is a very long page of expanded bodies.
- No per-row screenshot / step counts.
- Badge distinguishes Broken from Failed (`badgeStatus`, `lib/status.ts:118`) — more honest than the reference.
- Uses native `<details>/<summary>` — keyboard and screen-reader friendly for free.

## Research

- Allure tree rows: status icon, name, duration; the error appears only in the details pane. The reference's inline step+error is denser and better for triage of many failures.
- GitHub's test-summary-style annotations show the message first line only, with "show more" — same truncation rule.
- Escape all error text (React does by default); never `dangerouslySetInnerHTML` an error — the 504 HTML body above would render.
- Truncation: CSS `text-overflow: ellipsis` on one line hides text from sighted users but not from screen readers (fine), and the full text must be reachable (expansion does it).
- Status must not be colour-only: pill text + `✖` glyph + sr-only text for counts.

## Realistic build plan

1. **FE — collapsed failure lines** (S): under the title, the failing step (red, `✖`) and the first line of `error.message` (mono, one line, ellipsis). Derive the failing step depth-first; fall back to "Failed in setup: <hook name>" when the failure is in a hook.
2. **FE — row counts** (S): screenshots, steps ✓ / ✖ / –; hide zero counts; sr-only sentence.
3. **FE — default collapsed** (S): stop opening every failure by default once lines 2–3 carry the story; open only when `?scenario=<id>` targets it, or when there is exactly one failure.
4. **FE — same-cause hint** (S, optional): when several rows share an identical first error line, mark them "same error as N others" — we already group messages in `TestSummaryPanel` (`RunDetailPage.tsx:124-136`).
5. **Tests** (S): failing step in hook vs step; HTML in error rendered as text; counts; collapsed by default with > 1 failure.

## Acceptance checks

- Every failed or broken row shows the failing step and the first line of the error without expanding.
- An error containing HTML is rendered as literal text.
- Row counts equal the number of screenshots and the step statuses in the expanded view.
- With 20 failures, the page shows 20 collapsed rows, not 20 expanded bodies.
- Screen reader announces status, name, failing step and counts for a row.
