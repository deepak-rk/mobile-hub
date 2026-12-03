# 02 — Run tabs and Copy link

Photos: 192120 (Overview active), 192123/192126 (Scenarios active), 192133 (Log active), 192210 (Cinema active).

## Purpose

Split one dense run into four focused views — the summary, the tests, the raw output, the visual replay — and make each one (and the place inside it) shareable. The tab label itself carries the headline number, so you know the result before you click.

## Anatomy

A horizontal strip directly under the header card, separated from the content by a thin full-width hairline.

1. **Tab "Overview"** — medium weight, white when active.
2. **Tab "Scenarios 6/11"** — the word, a space, then `6/11` in **monospace**, same size. The number is **passed / total**, not finished / total (all 11 had finished; 6 passed). Visible even when another tab is active.
3. **Tab "Log"** — no number in this finished state. (While live, prior notes saw "Log · TAILING · 46 lines" *inside* the tab content, not on the tab.)
4. **Tab "Cinema"** — no badge after the run. While live it carried a red live dot (prior notes, 191939); the dot is gone here.
5. **Active indicator** — a ~2px blue underline under the active tab only, spanning the label width plus padding; inactive tabs have no underline and slightly lower-contrast text.
6. **"Copy link" button** — far right of the same strip, outlined (thin light border), small, a chain-link icon then `Copy link`. Present on every tab.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Overview active | underline under Overview | SEEN 192120 |
| Scenarios active | underline under "Scenarios 6/11" | SEEN 192123 |
| Log active | underline under Log | SEEN 192133 |
| Cinema active | underline under Cinema; pointer hovering it | SEEN 192210 |
| Live run | red dot on Cinema; Scenarios label probably shows running progress | prior notes (191939) |
| Copy link pressed | not visible (a toast or "Copied" text is likely) | INFERRED |
| No scenarios yet / no results | label presumably without the fraction | INFERRED |

Note: the `6/11` reads as progress ("6 of 11 done") to a newcomer, although all 11 have finished. It is the one ambiguous number on the page. See "Copy" for an alternative.

## Interactions

- Click switches the tab without leaving the page (URL path stays `/execution/<run-id>`; the photos show no tab segment or hash in the address bar). The error link in 09 opens the Log tab *at a line*, so some state must be carried — query or hash not visible in 192133's address bar, which shows only the run path. INFERRED: tab and line are held in client state, which means a copied link may *not* reopen the same line. We should do better (below).
- Copy link copies a URL to the clipboard.
- Keyboard: not observable.

## Data it needs

- Scenario counts (passed, total) for the label — ours: `testSummary.passed/total` on the run (`execution-run.model.ts:200-210`), or the scenarios endpoint.
- Live flag for the Cinema dot — `isInFlight(run.status)` (`execution.api.ts`).

## Copy

- Tab names are single nouns: Overview, Scenarios, Log, Cinema.
- Number in the tab label in mono. Suggest for us: `Scenarios 11` plus a red `5 failing` count chip when anything failed, rather than `6/11`, so the label cannot be read as progress. While live: `Scenarios 3/~70` *is* progress and the "~" says it is an estimate.

## Our status — Missing

- `RunDetailPage.tsx:384-506` renders one page: a split with Pipeline (stages + `LogViewer`) on the left, Cinema / Tests / Combined / Details on the right, `ScenarioList` full-width below. No tabs, no Copy link, nothing addressable inside the page.
- Accountability page 7 row "A cinema tab… beside Overview / Scenarios / Log" is marked done; it is a *panel* (`CinemaPanel` at `RunDetailPage.tsx:439`), not a tab. Row wording should be corrected when tabs land.
- `hooks/usePipelineTab.ts` exists for the Execution list's tabs, not for run detail.

## Research

- WAI-ARIA APG Tabs pattern: `role="tablist"`, `role="tab"` with `aria-selected`, `aria-controls`; arrow keys move between tabs, Tab moves into the panel; manual vs automatic activation ([APG tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)). Because Log and Cinema are heavy, use **manual activation** (Enter/Space) or lazy-mount panels.
- But: if each tab is a URL (recommended), the APG note applies — tabs that navigate are often better as a nav list of links with `aria-current="page"`. Either is acceptable; pick links, because deep linking is the whole point here.
- GitHub Actions: every step and every log line has a URL; line numbers are links ([changelog: log line numbers are now links](https://github.blog/changelog/2019-10-17-action-log-line-numbers-are-now-links)). Buildkite: links to a line inside a collapsed group expand that group temporarily ([managing log output](https://buildkite.com/docs/builds/managing-log-output)).
- The count in the label must also be in the accessible name ("Scenarios, 6 of 11 passed").

## Realistic build plan

1. **FE — tab routing** (M): routes `/execution/:runId` (overview), `/scenarios`, `/log`, `/cinema` as child routes, or `?tab=`; plus `?line=N` for the log and `?scenario=<id>` for scenarios/cinema. Lazy-load Log and Cinema panels. Move existing panels: Overview = header facts + test summary + stages + combined; Scenarios = `ScenarioList`; Log = `LogViewer`; Cinema = `CinemaPanel`.
2. **FE — Copy link** (S): copies `location.href` (which now includes tab/line/scenario); announces "Link copied" via a polite live region. Hide when `navigator.clipboard` is unavailable (insecure origin) rather than failing.
3. **FE — live badges** (S): red dot on Cinema while in flight; scenario count in the label.
4. **Tests** (S): each tab URL renders the right panel; `?line=` survives reload; arrow-key navigation if built as tablist.

Dependencies: 10 (log needs line addressing to make `?line=` meaningful). Risk: today's single page lets someone see stages, log and scenarios at once; splitting loses that. Mitigation: the Overview keeps a short log tail (we already have `LogTail`) and the failed-scenario list (current `TestSummaryPanel` "Failed tests").

## Acceptance checks

- Each of the four views has its own URL; reloading it opens the same view.
- `Copy link` on the Log tab, opened at a failure, produces a URL that reopens the same line highlighted.
- The Scenarios label shows a count that cannot be mistaken for progress on a finished run.
- Keyboard: every tab reachable and activatable without a mouse; focus visible (WCAG 2.4.7 / 2.4.11).
- Switching to Log on a 25k-line run does not block the main thread for more than ~100 ms (lazy mount + virtualisation, see 10).
