# 02 — "NEW" mini-badge and floating help button

Photos: 191752, 191755, 191757, 191804, 191806 (NEW badges on Reboot, Screenshot and the reproducible-state switch); help button on all seven photos.

## Purpose

- **NEW badge**: tell returning users that a control appeared since they last looked, at the control itself, without a changelog page.
- **Help button**: one always-reachable entry to help / the guided tour, on every page.

## Anatomy

### NEW badge
1. Tiny rounded rectangle (~22×12px), **solid green fill**, text `NEW` in white/near-white, uppercase, ~7px, bold, letter-spaced.
2. **Placement on buttons** (Reboot, Screenshot): pinned to the **top-right corner of the button, overlapping its border** — half outside the button, like a notification badge.
3. **Placement on a heading** (the reproducible-state card title): **inline**, right after the title text, vertically centred, slightly translucent green fill with green text (lower contrast than the button variant — the text is hard to read in 191752).
4. No icon, no dismiss control, no tooltip visible.

### Help button
1. Circle ~44px, **solid blue fill**, white **open-book** glyph.
2. Fixed to the **bottom-right** of the viewport, ~24px from the right edge, floating over content.
3. In 191656 it **overlaps the right edge of the last card column** (the card's border runs under it). In 191702 it sits over the table's right margin, just clear of the Action column.

## States and variants

| State | Look | Source |
|---|---|---|
| NEW on an outline button | solid green corner badge | SEEN 191752 (Reboot, Screenshot) |
| NEW inline on a title | tinted green inline badge | SEEN 191752, 191804 |
| Badge expired / seen | no badge | INFERRED (no evidence of how it expires) |
| Help idle | blue circle | SEEN all |
| Help hover / open | not seen | INFERRED (opens help or tour) |

## Interactions

- NEW: none visible. Inferred to disappear after a time window or a release; no per-user "seen" evidence.
- Help: click opens help/tour (prior notes: the reference has recorded in-product tours). Not opened in these photos.

## Data it needs

- NEW: a feature id + the date (or version) it shipped; optionally per-user "seen" state. We have neither for controls; our tour has a seen-once store (`frontend/src/features/tour/seen.ts`).
- Help: list of tours (`frontend/src/features/tour/tours.ts`), docs link.

## Copy

- `NEW` only. No "what's new" text was visible.

## Our status

| Piece | Status | Evidence |
|---|---|---|
| NEW badge on controls | **Missing** | no `NEW` badge component in `frontend/src` (only an Activity list "new" marker, `features/activity/pages/ActivityPage.tsx:44-51`, which marks unread notifications, not features) |
| Help / tour entry | **Present, different form** | header ghost button `tour` (`frontend/src/app/AppShell.tsx:100-107`), first-visit auto-open (`:75`), tour in `features/tour/Tour.tsx` |
| Floating help button | Missing (deliberately not needed while the header button exists) | — |

## Research

- "New" badges are a well-known feature-discovery pattern; the usual guidance is: time-box them (2–6 weeks or one release), keep them few (badge fatigue), and remove on first use. NN/g on feature discovery / "new" indicators: https://www.nngroup.com/articles/indicators-validations-notifications/ (indicator vs notification distinction).
- Floating action buttons: Material guidance treats a FAB as the single primary action of a screen (https://m3.material.io/components/floating-action-button/overview); using it for help competes with page content and, as photo 191656 shows, covers it.
- Accessibility:
  - A NEW badge inside a button changes the accessible name to "Reboot NEW" — use visually-shown text with `aria-hidden` and append ", new" through a visually-hidden span, or `aria-describedby`.
  - The badge's small text must still meet 4.5:1 (the inline translucent variant in the reference likely fails).
  - A fixed button must not obscure focused content (WCAG 2.2 SC 2.4.11, https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) — reserve right padding or keep help in the header (ours).
  - Target size ≥ 24×24 CSS px (SC 2.5.8) — met by both.

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Frontend: `NewBadge` component with `since` date; renders only within N days (constant, e.g. 30) of `since`; SR text ", new" | S | No backend. Keep the list of new features in one file next to the tour definitions so it is reviewed at release |
| 2 | Frontend: hide a badge once the user has used the control (localStorage key per feature, try/catch) | S | Optional; time-box alone is acceptable |
| 3 | Do **not** add a floating help button; keep `tour` in the header, maybe rename to a `?` icon button with label "Help and tour" | S | Avoids content overlap |
| 4 | Tests: badge hidden after the window; accessible name contains ", new" while shown | S | Use a fixed clock |

Risk: badges that never expire are worse than none. The `since` date is mandatory, not optional.

## Acceptance checks

- A control registered as new on date D shows a NEW badge until D + 30 days and not after (fake timers).
- The button's accessible name is "Reboot, new" (or similar) while the badge shows, and "Reboot" after.
- At 360px width no badge is clipped and none overlaps a neighbouring control.
- No fixed-position element covers page content at the bottom-right at 1280×800 or at phone width.
