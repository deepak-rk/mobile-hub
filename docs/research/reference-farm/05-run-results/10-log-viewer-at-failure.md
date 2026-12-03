# 10 — Log viewer at the failure (Log tab)

Photo: 192133 (opened from "View in log (line 4,881) →" in 09). Live tailing state is in prior notes (191945).

## Purpose

Show the raw runner output *around the failure* in a 24,234-line log, without loading or rendering all of it, with the failing line marked, and with a way back to the end and to the whole file.

## Anatomy

A bordered card filling the tab.

### Toolbar (one line, top)
1. **`Log`** — bold label, left.
2. **Failure chip** — `Failure · line 4,881`: filled red-orange, white text, small, rounded rectangle. Acts as "jump back to the failure" (INFERRED: it is a button-looking chip).
3. **`Back to end of log`** — blue text link.
4. **`24,234 lines`** — monospace, grey-white, plain text. The *total*, not the loaded count.
5. Right-aligned, two blue text links: **`Load older`** and **`Download full log`**.

### Log body
6. **Gutter** — line numbers right-aligned, grey, monospace, ~40px wide, only on the *first* visual row of a wrapped line (4873, 4874, …).
7. **Text** — monospace, ~13px, light grey-white on the card's dark blue; long lines **soft-wrap** with continuation rows aligned to the text column (hanging indent past the gutter), not to the left edge.
8. **Worker prefix** — most lines start with `[0-0]` (the runner's worker / capability id). Kept as-is; not styled.
9. **Page-source dumps** — lines 4873–4875 and 4883–4888 are XML of the app's view hierarchy (`<android.widget.ImageView index="1" package="<app package>" class=… bounds="[84,228][228,372]" … />`). A single logical line wraps to 3–5 visual rows. Most of the visible screen is this noise; the useful lines are a handful.
10. **Error lines coloured** — 4876 `[0-0] Error in "3: Then I should not see any…"` and 4877 `Error: Assertion failed: …` are rendered **red-orange**. Stack frames 4878–4880 (`at <PageObject>.verify… (file:///…/<workspace>/src/…/<page-object>.ts:797:19)`, `at processTicksAndRejections (node:internal/…)`, `at async World.<anonymous> (file:///…/steps.ts:1654:5)`) are in normal grey-white. So colour is applied per line by content (an `Error` pattern) or carried from ANSI codes — not determinable from the photo.
11. **Highlighted line 4881** — `✖ Then I should not see any "Blocked" status accounts in the accounts listing » [ /features/…/<feature-file>.feature ]` — the runner's *step summary* line. Highlighted with a red translucent fill **and** a 1–2px red border spanning the full width including the gutter. Its line number is white on red.
12. Line 4882 — `– And user back to dashboard » [ … ]` (the skipped step, dash prefix, normal colour).
13. A text cursor (I-beam) in the body: text is selectable.

### Where the target sits
The highlighted line is roughly **40% down the viewport**, with the error (4876–4877) and stack (4878–4880) *above* it in view. The target is not scrolled to the top — context above is deliberately kept visible.

Note: the link points to the reporter's `✖ step` summary line (4881), **not** to the `Error:` line (4877). The reference therefore probably finds the line by searching for the failing step's text with the `✖` marker (INFERRED). That works for this reporter; it is fragile in general (see 11).

## States and variants

| State | Look | Seen? |
|---|---|---|
| Opened at failure (finished run) | failure chip, highlighted line, Load older | SEEN 192133 |
| Live tailing | "Log · TAILING · 46 lines", Download full log, follows the end | prior notes 191945 |
| Opened at end (default, finished) | probably last page, no highlight, chip still offered | INFERRED |
| No failure in run | no chip | INFERRED |
| Multiple failures | one chip only visible; which failure it targets depends on the link used | INFERRED; no "next failure" control seen |
| Log missing | unknown | UNKNOWN |
| Loading older | unknown | UNKNOWN |

## Interactions

- Failure chip → scrolls back to the highlighted line (INFERRED).
- Back to end of log → loads/scrolls to the last page.
- Load older → prepends the previous page above the current window (prior notes: "paged from the end"). Implies the browser holds a *window*, not the whole file.
- Download full log → whole file as a download.
- No search box, no wrap toggle, no filter (e.g. hide page-source dumps), no "copy line link" visible. Text selection works.

## Data it needs

| Element | Ours |
|---|---|
| total line count | **missing** (no index; would need a full read) |
| page of lines by number | **missing** — `GET /:id/logs` streams the whole file or `?tail=N` (N ≤ 50, ≤ 64 KB) (`execution.routes.ts:501-535`, `log-tail.ts`) |
| failure line per scenario | **missing** — see 11 |
| download | present: `?download=1` streams with Content-Disposition (`execution.routes.ts:521-534`) |
| live lines | present: WebSocket `GET /:id/stream` (`:709`), `useRunStream` |

## Copy

- "Failure · line 4,881" (thousands separator), "Back to end of log", "24,234 lines", "Load older", "Download full log".
- Suggested additions: "Showing lines 4,673–5,081 of 24,234" (so a reader knows they are in a window), "Wrap lines" toggle, "Hide page-source dumps (N lines)".

## Our status — Partial (works for small logs only)

- `LogViewer.tsx:35-85`: one `<pre>` with `lines.join('')`, follow-at-bottom, "Jump to latest", stream status banner. **No line numbers, no highlighting, no paging, no virtualisation.**
- `RunDetailPage.tsx:249-250`: a finished run fetches the **entire log as one string** (`useRunLog`, `execution.api.ts:70-79`) and renders it. A 24k-line log with page-source dumps is easily 10–40 MB; one text node of that size freezes the tab on render and on every re-render.
- Download is present (`RunDetailPage.tsx:313-320`).
- Accountability page 8 row "Error box links to the exact log line…" = gap (accurate).

## Research

- **GitHub Actions** rebuilt its log viewer to handle at least 50k lines smoothly, including jumping to search results and permalinks while streaming; lines are grouped into fixed-size clusters and the renderer adds/removes whole clusters; one scroll container for the whole job instead of one per step ([How GitHub Actions renders large-scale logs](https://github.blog/engineering/architecture-optimization/how-github-actions-renders-large-scale-logs)). Line numbers are links ([changelog](https://github.blog/changelog/2019-10-17-action-log-line-numbers-are-now-links)).
- **GitLab** shows only the tail of very large job logs in the browser with a "complete raw" link — an honest cap ([job logs](https://docs.gitlab.com/ci/jobs/job_logs), [issue: only last 500 KB](https://gitlab.com/gitlab-org/gitlab/-/issues/295654)).
- **Buildkite**: collapsible log groups; a link to a line inside a folded group expands that group temporarily ([managing log output](https://buildkite.com/docs/builds/managing-log-output)).
- **Virtualisation with wrapped lines**: variable heights are the hard part. Options: (a) TanStack Virtual with `measureElement` for dynamic row heights ([docs](https://tanstack.com/virtual/latest/docs/framework/react/examples/dynamic)); (b) react-virtuoso (handles unknown heights and prepending, which "Load older" needs, without scroll jumps) ([site](https://virtuoso.dev/)); (c) no dependency: fixed-height rows with wrapping **off** (horizontal scroll) and a per-line "expand" for long lines — simplest and robust; wrap on demand only for the highlighted window. Adding a dependency needs the owner's approval (`CLAUDE.md`: ask before adding a top-level dependency).
- **Accessibility**: a virtualised log is not readable by screen readers as a whole document; provide the download and a "plain view of this page of lines". Highlighted line: not colour-only — add a marker glyph and `aria-current="true"` or an sr-only "Failure line". Use `role="log"` only for the live tail (it implies `aria-live`); a finished log is a static region. Respect `prefers-reduced-motion` for the scroll-to-line (no smooth scroll).
- Long single lines: cap rendering at e.g. 2,000 characters with "show full line (48 KB)"; page-source XML lines are the main offender.

## Realistic build plan

1. **BE — line index** (M, from 11): sidecar `<log>.idx` with the byte offset every 1,000 lines + total count, written as the log is written.
2. **BE — paged log API** (M): `GET /:id/logs?from=<line>&count=<n≤2000>` → `{ from, lines: string[], total, done }` using the index to seek; `?around=<line>` returns a window centred with more context above; `?tail` keeps working. Cap each returned line at e.g. 8 KB with a `truncated` flag. Old runs without an index: build it lazily on first request (one sequential read) and cache.
3. **FE — LogViewer v2** (L): virtualised list (decide dependency vs fixed-height no-wrap); gutter line numbers as links (`?line=N`); window loading (initial `around` or tail; "Load older" prepends without jumping; loading below as you scroll); highlight target line with context above (~25% from top); toolbar: failure chip(s), Back to end, total lines, "showing X–Y", Download; wrap toggle; long-line cap.
4. **FE — live mode** (M): keep the WebSocket tail appending to the last window; follow only at bottom (existing behaviour); never fetch the whole log.
5. **FE — error colouring** (S): colour lines matching `^\s*(\[\d+-\d+\]\s*)?(Error|AssertionError|Exception)` — or strip/convert ANSI if the runner emits it (check real logs first).
6. **FE — noise folding** (M, optional): collapse runs of consecutive page-source XML lines into "N lines of page source — show".
7. **Tests** (M): API paging boundaries (first page, last page, line beyond total, index missing); viewer opens at line N with N visible; Load older keeps the same line under the same pixel; 50k-line fixture renders under a time budget in jsdom-free perf test (Playwright).

Risks: scroll anchoring on prepend (the classic bug); index drift if anything writes to the log file outside the counted writer (all writes must go through one wrapper — there are ~15 `logStream.write` sites in `execution.service.ts`); CRLF and `\r` progress bars (npm) — count lines exactly as the viewer splits them.

## Acceptance checks

- Opening a 25,000-line log never transfers the whole file to the browser (only the download does).
- `…/log?line=4881` shows line 4,881 highlighted, with at least 10 lines of context above it, within 1 s on a local hub.
- The toolbar shows the total line count of the file and the range shown.
- "Load older" prepends earlier lines and the line under the reader's eye does not move.
- A 50 KB single line does not freeze the page; it is truncated with a way to see it in full.
- The highlighted line is identifiable without colour.
- Live runs still tail and follow at the bottom without fetching the full file.
