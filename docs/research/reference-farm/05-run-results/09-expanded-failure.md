# 09 — Expanded failure (Scenarios tab)

Photos: 192126, 192129 (close-up).

## Purpose

Everything needed to decide "app bug, test bug or environment" for one scenario: when it ran, the full error, a one-click jump to the exact log line holding the stack trace and surrounding output, the screen at the moment it failed, and the steps.

## Anatomy

The failed row (08) expands in place; the container grows. Top to bottom, indented to the title column:

1. **Row header** unchanged: FAILED pill, name, `✖ <failing step>` in red. The one-line error (08 line 3) is **removed** from the header — it moves into the box below, so it is never shown twice.
2. Right side: counts unchanged; chevron now points down `⌄`.
3. **Timing line** — monospace, white, small: `Started 16:37:41 · took 52.3s` (time of day only, no date; mid-dot separator).
4. **Error box** — full remaining width:
   - border 1px red; background a red/maroon wash; rounded corners; ~16px padding.
   - line 1: the full error message, **monospace**, red, wraps if long (single line here; it wraps in the Cinema version, 12).
   - line 2: label `Stack trace` (white, sans, medium) then a blue link `View in log (line 4,881) →` — the line number with a thousands separator, an arrow glyph.
   - The stack trace itself is **not** shown here — it lives in the log at that line.
5. **Failure screenshot thumbnail** — a portrait phone screenshot (~145×290px), **red border** (~2px), rounded corners, under the error box, left-aligned. It is the app's screen at the failing step (the account list showing the account that should not be there — so the screenshot *proves* the assertion).
6. **Step list** — begins below the thumbnail (visible at the bottom of 192129): `✓ Given I collect the "Blocked" "Savings" account of "$<data key>"…` — tick in green, step text in **monospace**. The rest of the list is cut off in the photos; Cinema (12) shows the same list complete with per-step durations.

Empty space to the right of the thumbnail (the screenshot does not share a row with anything).

## States and variants

| State | Look | Seen? |
|---|---|---|
| Expanded failed scenario with screenshot | as above | SEEN 192126 |
| No screenshot | thumbnail absent | INFERRED |
| No log line found | link absent or "Stack trace" shown inline | UNKNOWN |
| Long error | wraps inside the box | SEEN (wrap in 192210) |
| Expanded passed scenario | timing line + step list, no error box | prior notes 192037 |
| Running scenario expanded | "Started <time>" + "Ns so far", steps stream in | prior notes 192042 |

## Interactions

- `View in log (line 4,881) →` switches to the Log tab, loads the page around line 4,881, highlights it, and shows the failure chip (10). SEEN as the destination in 192133.
- Thumbnail: click presumably opens full size (INFERRED; not seen).
- Pointer over the error box shows no tooltip.

## Data it needs

| Element | Ours |
|---|---|
| started time | `ScenarioDetail.start` (epoch ms) |
| took | `durationMs` |
| error message | `error.message` |
| stack trace | `error.trace` (capped at 4000 chars, `scenario-details.ts:52, 125`) |
| **log line** | **missing** — see 11 |
| failure screenshot | `failureEvidenceOf` picks the screenshot of the failing step (`allure-summary.ts:174`); stored as `testSummary.testCases[].evidence`; served at `GET /:id/evidence/:file` (`execution.routes.ts:642`). Per-scenario `images` also exist in the scenarios payload |
| steps | `steps[]` with status, duration, error, images, nested commands |

## Copy

- "Started HH:MM:SS · took 52.3s".
- "Stack trace" + "View in log (line 4,881) →".
- Suggested fallback when no line is known: show the trace inline in a disclosure ("Stack trace ▸") — which is what we do now.

## Our status — Partial

`ScenarioList.tsx:296-337`:
- Error box with message and a `<details>` "Stack trace" showing the (capped) trace inline (`:314-324`). Good fallback; no log link.
- No "Started · took" line.
- Screenshots are shown per step under the step (`Step`, `:259`) and per scenario at the bottom (`:335`) — the failure screenshot is not lifted to the top next to the error. (The Overview "Failed tests" list does show the failing-step screenshot, `RunDetailPage.tsx:140-167`.)
- Step list is richer than the reference: keyword bold, per-step duration share bar, per-step error, nested commands, setup hooks folded (`:241-275`).

## Research

- Allure details pane: status, duration, error message, expandable trace, then the step tree with attachments under each step ([details panel](https://allurereport.org/docs/gettingstarted-details-panel/)). It keeps the trace inline — the reference's "trace lives in the log" choice is better when the log has context (page-source, network) around the failure, worse when the log is unavailable. Do both.
- Playwright trace viewer: action list on the left, failed action marked red, an Errors tab, and the snapshot of the page at that action with the target highlighted ([trace viewer](https://playwright.dev/docs/trace-viewer)). The screenshot-next-to-error pairing is the same idea.
- Accessibility: the thumbnail's `alt` should say what it is ("Screen at the failing step: <step text>"); the red border is decorative — the caption carries "failure". The link text "View in log (line 4,881)" is self-describing (WCAG 2.4.4).

## Realistic build plan

1. **FE — timing line** (S): `Started <HH:MM:SS> · took <duration>` from `start` / `durationMs`.
2. **FE — failure screenshot up top** (S): show the failing step's screenshot (from the step whose status is failed/broken, else `evidence`) right under the error box, red-bordered, captioned "Screen at failure", linking to full size.
3. **FE — log link** (S, depends on 11 + 10): `View in log (line N) →` to `…/log?line=N`; keep the inline trace disclosure as fallback when `logLine` is null.
4. **BE — expose logLine** (S, part of 11): `ScenarioDetail.logLine: number | null`.
5. **Tests** (S): link present only with a line; trace fallback; screenshot picks the failing step's image, not the first.

## Acceptance checks

- An expanded failed scenario shows, in order: timing line, error box (full message), a log link when a line is known, the screen at failure, the steps.
- Clicking the log link lands on the Log tab with that exact line highlighted and visible without scrolling.
- If no line is known, the stack trace is available inline; no dead link is shown.
- The screenshot shown is from the failing step (regression: not the first screenshot of the scenario).
