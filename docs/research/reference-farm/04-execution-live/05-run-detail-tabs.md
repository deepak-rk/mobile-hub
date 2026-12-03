# 05 — Run detail tab bar (Overview · Scenarios · Log · Cinema, Copy link)

Photos: 191939, 191942, 191945, 191950, 191953, 192026, 192031, 192042, 192054.

## Purpose
Split one run into four views — facts, tests, raw output, picture — so each stays readable, while a live marker tells the user there is something moving to watch.

## Anatomy
1. **Tabs**, left-aligned: "Overview", "Scenarios", "Log", "Cinema". Active tab: white bold + blue underline under the label; inactive: same white, regular weight. A thin rule runs under the whole row.
2. **Live dot** — a small red dot right after "Cinema", shown while the run is in flight (all running photos). It is the only tab with a marker.
3. **"🔗 Copy link"** — small outlined button, right-aligned on the tab row, link icon.

## States and variants
| State | Look | Evidence |
|---|---|---|
| Overview active | Underline under Overview | SEEN 191939, 192026 |
| Scenarios active | Underline | SEEN 191942, 192031 |
| Log active | Underline | SEEN 191945 |
| Cinema active | Underline | SEEN 191950, 191953, 192054 |
| Run live | Red dot after Cinema | SEEN all running photos |
| Run finished | INFERRED: no red dot; per prior notes the Scenarios tab label carries "6/11" after the run (other area) |
| Copied | Not seen; INFERRED toast or label change |

Small grains:
- While running, the Scenarios tab carries **no count**; after the run it shows passed/total (prior notes, photo 37). A live count ("Scenarios 2/~70") would have been useful and is absent.
- Red is used for "live" only here; elsewhere live is amber. Red-dot-means-recording is a broadcast convention, so it reads correctly, but it collides with red = failed.

## Interactions
- Tab switch changes the view; the URL in every photo stays `/execution/run-<id>` (no tab in the path), so a copied link likely opens Overview, not the tab you are on (INFERRED from the URL bar; query string not visible).
- Copy link copies the run URL to the clipboard.

## Data it needs
- Whether the run is in flight (status).
- Counts for a live Scenarios label (component 07).

## Copy
- One-word tab names. "Copy link".
- Generic: after copying, "Link copied" for ~2 s, announced politely.

## Our status
**Missing as tabs.** Run detail is one long page: Pipeline card with stages and the log viewer, side column with live view, Cinema, test summary, combined results and Details, then the Scenario list at the bottom — `frontend/src/features/execution/pages/RunDetailPage.tsx:381-507`. No Copy link button (the browser URL works). No live marker. There is no `Tabs` primitive in `react-design-kit` yet (`components/PipelineTabs.tsx:11-17`).

## Research
- WAI-ARIA APG Tabs (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/): `tablist`/`tab`/`tabpanel`, arrow keys move between tabs, Home/End, the live dot needs text ("Cinema, live") because a dot alone fails SC 1.4.1.
- Keep the tab in the URL (`?tab=scenarios`) so "Copy link" and browser back both land on the same view — GitHub's PR tabs (Conversation/Commits/Checks/Files) do this with path segments.
- Clipboard: `navigator.clipboard.writeText` needs a secure context; fall back to selecting a read-only input (https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText). Our labs often run over plain HTTP on a LAN (the reference itself shows "Not Secure"), so the fallback is not optional.

## Realistic build plan
1. **FE: `Tabs` primitive** (M) in the design kit or locally: APG keyboard model, URL-synced (`?tab=`). Depends on nothing; reused by device live view.
2. **FE: split `RunDetailPage` into four panels** (M): Overview (header facts, stage table, details, test summary, combined), Scenarios (component 07/08), Log (component 09), Cinema (component 11). Default tab: Scenarios when executing or finished with results, Overview otherwise (INFERRED better default; reference always opens Overview).
3. **FE: Copy link** (S) with HTTP fallback and a polite "Link copied".
4. **FE: live marker** (S): dot + visually hidden "live" on Cinema and a live count on Scenarios.
5. Tests: arrow keys move focus; `?tab=log` opens Log; copy works with clipboard API absent.

## Acceptance checks
- Visiting `/execution/<id>?tab=cinema` opens Cinema directly; switching tabs updates the URL without a reload.
- Tabs are operable with arrow keys and announce "tab, 3 of 4".
- On a plain-HTTP origin, Copy link still copies (fallback path tested).
- The live marker disappears within one event of the run ending.
