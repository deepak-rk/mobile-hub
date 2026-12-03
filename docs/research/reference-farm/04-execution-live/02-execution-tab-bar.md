# 02 — Execution tab bar (counts and NEW badges)

Photo: 191929.

## Purpose
Switch between the five views of the Execution area — what is running, how to start something, what happened, saved definitions, schedules — while showing how much is in each, and flagging recently added features.

## Anatomy
Left-aligned row under the KPI tiles, thin rule below the whole row:
1. **"🕓 Current runs"** + count pill "6" (small rounded square, amber fill, dark number). Active: white bold text and a blue underline spanning the label.
2. **"▷ Trigger new"** — play-outline icon, no count.
3. **"↺ History"** + count pill "200" (grey/blue-grey fill). 200 looks like a page cap, not a true total (INFERRED: a round number with 66 runs today and 194 failed).
4. **"⚗ Runner"** (flask/beaker icon) + **NEW** badge: small outlined/filled green pill, uppercase, letter-spaced.
5. **"📅 Scheduler"** (calendar icon) + **NEW** green badge.

Below the tab bar, a section label for the active tab: **"● RUNNING · 6"** — amber dot, amber uppercase letter-spaced text, followed by a thin horizontal rule to the right edge. This groups the cards by state (only RUNNING is visible; QUEUED would presumably be another section).

## States and variants
| State | Look | Evidence |
|---|---|---|
| Active tab | White bold, blue underline | SEEN 191929 (Current runs) |
| Inactive | Lighter weight white/grey | SEEN |
| Count pill, live tab | Amber fill | SEEN ("6") |
| Count pill, history | Neutral fill | SEEN ("200") |
| NEW feature | Green "NEW" pill | SEEN (Runner, Scheduler) |
| Zero live runs | INFERRED: pill shows 0 or hides; empty-state text in the section |
| Queued section | INFERRED: "● QUEUED · N" in blue |

Small grains: the live count pill uses the same amber as the Running tile and nav badge — one colour means "live" across three places. The History count is neutral because history is not urgent.

## Interactions
- Click switches the view; URL changes (INFERRED from other pages using `/execution/...` paths).
- NEW badges presumably disappear after a release window or after first visit (INFERRED; unknown which).
- Section headers are not interactive (no chevron).

## Data it needs
- Live count and history count: we have both from one query (`RunListPage.tsx:38-40`). A true history total needs a count from the server once history is paginated.
- NEW: a static feature flag with an expiry date, or "seen" per user (local storage is fine for a per-viewer convenience).

## Copy
- Tab labels are verb/noun pairs: "Current runs", "Trigger new", "History", "Runner", "Scheduler".
- Section label pattern: `● STATE · N`, uppercase.
- If a count is capped, say so ("200+"), never a bare cap.

## Our status
**Partial.**
- Tabs exist: Trigger / Current (n) / History (n) / Board / Schedules — `frontend/src/features/execution/components/PipelineTabs.tsx:18-62`. Counts are in parentheses, not pills; no icons; no live colour.
- Implemented as a button group with `aria-pressed`, not ARIA tabs, by design (`PipelineTabs.tsx:11-17`).
- State-grouped section labels on Current: Missing (Current is a table: `RunListPage.tsx:238`). Devices already groups by state (§10.3 items 10–11), so the pattern exists elsewhere in our UI.
- NEW badges: Missing (not needed until features ship; low value).
- "Runner" (saved executions): Missing — covered by area 08.

## Research
- WAI-ARIA APG Tabs pattern (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/): if these become real tabs, use `role="tablist"`, arrow-key movement, `aria-selected`, and include the count in the accessible name ("Current runs, 6"). URL-synced view switches can legitimately stay as links/buttons; what matters is a consistent pattern.
- GitHub's repo tabs show counts in neutral pills ("Issues 12"); GitHub Actions highlights in-progress with an amber spinner — same "amber = live" convention (https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows/monitoring-workflows/using-the-visualization-graph).
- "NEW" badges should be text, not colour alone, and should expire; permanent NEW badges turn into noise (Nielsen Norman on feature announcement badges: https://www.nngroup.com/articles/indicators-validations-notifications/).

## Realistic build plan
1. **FE: count pills** in `PipelineTabs` (S): replace "(n)" with a pill; live tab pill uses `--status-running`; accessible name keeps the number.
2. **FE: Current tab grouped by state** (M): "RUNNING · n" then "QUEUED · n" sections, each with the run cards from component 03. Depends on 03.
3. **BE: true history total** (S) once history is paginated (`X-Total-Count` or `{ items, total }`). Show "200+" if capped.
4. NEW badge: skip until a feature actually ships; then a per-viewer seen flag with expiry (S).
5. Tests: tab accessible names include counts; zero live runs shows the empty state, not an empty section header.

## Acceptance checks
- The Current tab label shows the live count in an amber pill; screen readers announce "Current runs, 6".
- Current is sectioned RUNNING then QUEUED, each header with its own count; an empty section is not rendered.
- A capped history count reads "200+".
