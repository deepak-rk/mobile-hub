# 01 — Catalogue header (title, Activity, tabs, platform chips, totals)

Photo: 20261203_191902 (top third of the page).

## Purpose
Orients the user on the Builds page and answers three questions before any card is read: how many apps and builds exist, how much disk they use, and "has anything happened since I last looked" (the Activity button). The tabs and chips narrow the card grid below.

## Anatomy
Top-left to bottom-right:
1. **Page title** "Builds" — large, bold, white, sentence case.
2. **Subtitle** directly below, one line, regular weight, light grey-white: "App build management — download and install builds on devices" (an em dash joins the noun phrase to the verb phrase).
3. **Activity button**, far right, vertically level with the tabs row, not the title:
   - Rounded rectangle, blue 1px outline, transparent fill, blue text.
   - Left: pulse/heartbeat line icon (blue).
   - Label "Activity", medium weight.
   - Count chip "18": small rounded rectangle, dark navy fill, white text, tabular digits.
   - "NEW" pill: fully rounded, green fill, dark green text, uppercase, small, letter-spaced. It sits inside the button, to the right of the count.
4. **Tabs row**: "All Builds" (selected: bold white, 2px blue underline) and "Downloaded" (unselected: white, semi-bold, no underline). A thin full-width hairline (blue-grey) runs under the tab row to the right edge; the active underline sits on top of it.
5. **Platform chips row** (below the tabs, left-aligned):
   - "All 10": pill, **white fill, dark text** (selected state), no icon, count in a lighter weight after the label.
   - "iOS 9": pill, dark fill with a 1px blue-grey outline, white text, platform glyph icon before the label.
   - "Android 6": same treatment as iOS, with the platform glyph.
   - Note: chip counts are app counts, and iOS + Android (15) exceeds All (10), because most apps ship on both platforms. The chip does not say "apps"; the numbers only make sense once you notice that.
6. **Totals line**, inline after the chips, white, medium weight: "443 builds · 234359.2 MB on disk". Middle dot separator. **The size is never scaled to GB** (about 229 GB rendered as six digits of MB) — a readability defect worth not copying.
7. **Floating action button** (bottom-right corner of the viewport, outside this header but always present): circular, blue fill, white open-book glyph. Present on every page in the photo set (191902–191919); most likely a docs/help launcher. Not labelled.

## States and variants
- Tab selected vs unselected — SEEN (191902): bold + underline vs plain.
- Chip selected vs unselected — SEEN (191902): white fill/dark text vs dark fill/outline. Selection is shown by fill inversion, which also works without colour (luminance flip).
- Activity with unseen items — SEEN: count chip + green "NEW" pill. With nothing new — INFERRED: "NEW" pill hidden, count either hidden or shown without emphasis.
- Activity count of 0 — INFERRED: button stays but quiet.
- "Downloaded" tab selected — INFERRED: same grid, filtered to apps/builds held on the hub; totals probably recalc to the filtered set (not visible).
- Loading / error / empty — not visible.

## Interactions
- Clicking a tab swaps the grid (All vs only builds already downloaded to the hub). Whether this is a route change or local state is not visible; the URL in 191902 is the bare `/builds`.
- Clicking a chip filters the cards by platform; single-select (one chip filled at a time).
- Activity opens a feed of build events (fetched, downloaded, installed). The panel itself is not in this photo set — INFERRED. Opening it probably clears "NEW".
- No search box at catalogue level (search exists only one level down, in the build table).

## Data it needs
- App count, per-platform app counts, total builds, total bytes on disk.
  - Ours: `Build` rows (`backend/src/modules/builds/build.model.ts:32-67`): `project`, `platform`, `status`, `sizeBytes`. Disk used = sum of `sizeBytes` where `status === 'ready'` (purged rows hold no file).
- "Downloaded" filter = `status === 'ready'` in our model.
- Activity feed: needs build-related activity events. Our `activity` collection (`backend/src/modules/activity/activity.model.ts`) has kinds for runs, devices, hosts and schedules only (`ACTIVITY_KINDS`, lines ~10-18) — no `build_fetched`, `build_corrupt`, `build_installed`, `build_purged`. Its per-user `seenAt` record (same file, ~line 72) already gives us "NEW" semantics.

## Copy
- Subtitle states the job in plain words: "<noun> management — <verb> and <verb> builds on devices".
- Totals: "<n> builds · <size> on disk" — scale the unit (GB/TB) and keep one decimal.
- Chip labels: "<Platform> <count>"; consider a tooltip "<n> apps with <platform> builds" to explain why counts overlap.

## Our status — Partial
- Title/subtitle: Present — `frontend/src/features/builds/pages/BuildsPage.tsx:44-50` (subtitle is about checksums, not the user's job).
- Totals: Partial — a `Readout` with ready / transferring / corrupt / project counts (`BuildsPage.tsx:57-64`); no total bytes on disk, no build total.
- Platform chips: Missing (the catalog lists platforms per card, `ProjectCatalog.tsx:132-144`, but there is no filter).
- All / Downloaded tabs: Missing.
- Activity button + build events: Missing (no build kinds in `activity.model.ts`).
- Help FAB: out of scope for this area.

## Research
- Tabs: WAI-ARIA APG Tabs pattern — `role="tablist"`, arrow-key movement, `aria-selected` (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/). If the tabs only filter the same grid, a segmented control/radio group is arguably more honest than tabs; either way state must not be colour-only (the bold weight + underline here satisfies WCAG 1.4.1 Use of Color, https://www.w3.org/WAI/WCAG22/Understanding/use-of-color).
- Filter chips: use `aria-pressed` toggle buttons or a radio group; announce the result count via a polite live region (WCAG 4.1.3 Status Messages, https://www.w3.org/WAI/WCAG22/Understanding/status-messages).
- "NEW"/unseen counts: the GitHub notifications model (unread count + mark-as-read on open) is the familiar mental model. Expose the count to screen readers ("Activity, 18 new").
- Byte formatting: use binary or decimal consistently and scale the unit (`Intl.NumberFormat` with `unit: 'gigabyte'`, https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat/NumberFormat#unit).

## Realistic build plan
1. **FE — totals line** (S): sum `sizeBytes` of ready builds, `formatBytes` (already used in `ProjectVersionTable.tsx:55`). No backend change. Dep: none.
2. **FE — platform filter chips** (S): derived from `summarizeProjects`; URL-synced like `project` (`useSearchParamsState`). Note the "one app per deployment" decision (`docs/reconciliation-plan-2026-11.md` §Phase 1): with one app the chips filter platforms/variants inside one app rather than apps; design for both.
3. **FE — All / Downloaded switch** (S): filter on `status === 'ready'`. Risk: "Downloaded" means "on the hub"; agent caches are a different thing (see 05) — keep the word precise.
4. **BE — build activity kinds** (M): add `build_fetched`, `build_corrupt`, `build_purged`, `build_installed` to `ACTIVITY_KINDS`, emit from `builds.service.ts` and `install-runs.service.ts`, with `dedupeKey`. Tests: one per emitter.
5. **FE — Activity button + panel filtered to build kinds** (M): reuse the existing activity feed component/route if the header bell already renders one; add `kind` filter to `GET /activity`. Dep: 4.
6. **Tests**: unit for totals/byte scaling; RTL for chip filtering + URL sync; backend tests for activity emission.

Risk: chip counts overlapping (cross-platform apps) confuses users; label them or show apps-per-platform in a tooltip.

## Acceptance checks
- Totals read "<N> builds · <X.X> GB on disk" and equal the sum of `sizeBytes` over `status: 'ready'` builds; never more than 4 significant digits before the unit.
- Selecting "iOS" shows only cards with at least one iOS build; the URL carries the filter; reload keeps it.
- "Downloaded" shows only builds whose artifact is on the hub; a purged build disappears from it.
- The Activity control announces "Activity, N new" to a screen reader; after opening the panel, the count resets for that user only.
- Chip and tab selection is distinguishable in greyscale.
