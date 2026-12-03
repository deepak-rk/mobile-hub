# 01 — App shell header (every page)

Photos: 191656, 191702 (Devices), 191752, 191755, 191757 (Live View, top of page), 191804, 191806 (Live View scrolled — header still pinned).

## Purpose

One strip that answers, on every page: where am I, is the lab healthy, is anything asking for my attention, which environment am I acting on, and who am I signed in as.

## Anatomy (left to right)

1. **Logo mark** — small square app glyph, full colour.
2. **Product name** — bold, white, ~16px, followed by a **version tag** `v5` in a lighter, smaller, muted weight (no pill, plain text).
3. **Primary nav** — five text items: Devices · Infrastructure · Builds · Execution · Analytics. Sentence case, medium weight, white at ~85 % opacity. **Active item**: full white plus a **blue underline bar** (~3px, rounded ends) sitting on the header's bottom border, roughly the width of the word. No icons in the nav.
4. *(gap — flexible space)*
5. **Fleet-stale signal** — `● 10/14 agents stale`. Small **red dot**, then text in *italic*, light weight, white. Read as "stale/total". Not a pill — plain inline text. No count of devices, only agents.
6. **Refresh icon** — circular-arrows glyph, no border, immediately right of the stale text. Inferred: re-polls the fleet now.
7. **Bell** — outlined square icon button (rounded ~6px, 1px border), bell glyph, with a **small red dot** at the top-right corner. Dot only — no number.
8. **Theme / settings icon** — outlined square icon button, sun-like glyph (rays). Most likely the theme toggle; could be settings. Not opened in any photo — **uncertain**.
9. **Environment badge** — `PROD`: uppercase, bold, letter-spaced, **green text on a dark green-tinted fill with a green 1px outline**, small radius. Same height as the icon buttons.
10. **User chip** — outlined pill: circular gradient avatar (pastel, no initials visible) + full display name in bold white. No role, no caret visible.

Layout: single row, ~56px tall, dark navy background a shade darker than the page, 1px hairline bottom border. **Sticky**: in 191804/191806 the page is scrolled (device frame top cut off) and the header is still at the top — SEEN.

## States and variants

| State | Look | Source |
|---|---|---|
| Fleet partly stale | red dot + "10/14 agents stale" | SEEN 191656 et al. |
| All fresh | probably green dot / "0/14 stale" or hidden | INFERRED |
| Fleet unknown (fleet request failed) | not shown in photos | INFERRED — must not read as "0 stale" |
| Unread notifications | red dot on bell | SEEN all |
| No unread | bell without dot | INFERRED |
| Environment PROD | green badge | SEEN. Note: PROD in **green** — green normally means "safe"; for the production environment a warning tone is the more common convention. Worth not copying |
| Other environments (UAT/DEV) | INFERRED: different tone per env |
| Active nav item | white + blue underline | SEEN (Devices on all 7 photos, including the Live View, which is a child of Devices) |
| Execution with live runs | amber count badge on the nav item (per prior notes, other photos) | NOT SEEN in this area's photos |
| Scrolled | header pinned | SEEN 191804 |

Small grains the prior notes missed:
- The header says **10/14 agents stale** while the Devices page says **"4 agents"** right below it. Two different "agent" counts on one screen (agents with devices vs. all registered agents) with no label telling them apart.
- With 10 of 14 agents stale, the Devices tiles still read **0 Offline**. Either the stale agents own no devices, or stale agents' devices are not marked offline. The photos cannot tell which; either way the page never connects the two numbers.
- The Live View (a Devices sub-page) keeps **Devices** underlined — child routes keep the parent's nav state.

## Interactions

- Nav items: links; active via route prefix (`/devices` and `/device/<key>` both light Devices).
- Stale signal: inferred link to Infrastructure; refresh icon inferred to re-fetch now.
- Bell: inferred to open notifications.
- Theme icon: inferred toggle.
- Env badge: static.
- User chip: inferred menu (sign out). Not opened.
- Live updates: stale count changes without reload (inferred from the refresh affordance; cadence not visible).

## Data it needs

- Fleet: hosts with `status` and `lastHeartbeatAt` → our `hosts` collection (`backend/src/modules/hosts`), served by `GET /api/hosts`.
- Unread count: our activity module (`GET` unread, `frontend/src/features/activity/api/activity.api.ts`).
- Environment label + tone: **missing** — no config or env var carries it.
- User: `useAuth()` → `user.name`, `user.role`.

## Copy

- `N/M agents stale` — compact ratio. Ours reads `N hosts · M stale`, which is clearer about what N is.
- Env badge: one uppercase word.

## Our status — Partial

| Piece | Status | Evidence |
|---|---|---|
| Logo + name | Present | `frontend/src/app/AppShell.tsx:93-95` |
| Version tag next to name | Missing | not rendered in `AppShell.tsx` |
| Nav with active state | Present (two-row layout: bar, then nav) | `AppShell.tsx:126-136`; "Hosts" instead of "Infrastructure" (`:28`); modules hidden when switched off (`:81-83`) |
| Fleet-stale signal | Present | `frontend/src/features/hosts/components/FleetHealth.tsx:12-24` — "N hosts · M stale", stale count coloured, links to `/hosts`, hidden while unknown (good), polled every 10 s (`features/hosts/api/hosts.api.ts:17`) |
| Refresh-now icon | Missing | — (10 s poll makes it low value) |
| Bell | Present, richer (count, 99+) | `features/activity/components/ActivityBell.tsx:6-19` (file lines) |
| Theme toggle | Present | `AppShell.tsx:108-117` with aria-label naming the target theme |
| Environment badge | **Missing** | nothing in `frontend/src` or `backend/src/config` names a deployment environment |
| User chip | Present (name + role + Sign out, no avatar) | `AppShell.tsx:38-65` |
| Sticky header | Not checked here — see `AppShell.module.css` | — |

## Research

- Environment indicators: the common pattern is a coloured banner/badge whose colour is **strongest for production** (red/amber), e.g. GOV.UK "phase banner" convention for environment/phase tagging (https://design-system.service.gov.uk/components/phase-banner/). Grafana and Kibana expose a configurable instance name/colour for the same reason. Using green for PROD weakens the warning.
- Visibility of system status (Nielsen heuristic #1): https://www.nngroup.com/articles/visibility-system-status/ — a persistent fleet signal is a textbook case.
- Accessibility:
  - Colour not the only signal (WCAG 1.4.1, https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html): the stale count must be in text (it is, in both apps). The bell's dot-only unread signal fails this unless the button's accessible name carries it — ours does (`Activity, N unread`).
  - Non-text contrast 3:1 for the icon-button outlines (WCAG 1.4.11).
  - A sticky header must not hide the focused element when tabbing down the page (WCAG 2.2 SC 2.4.11 Focus Not Obscured, https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) — use `scroll-padding-top` equal to the header height.
  - Live count changes: don't announce every poll; `aria-live` only on transitions (e.g. first agent goes stale).

## Realistic build plan

| # | Ticket | Size | Notes / risks |
|---|---|---|---|
| 1 | Backend: serve `environment: { label, tone }` from env (`HUB_ENVIRONMENT_LABEL`, `HUB_ENVIRONMENT_TONE` = `prod`/`staging`/`dev`) on the existing public config/features endpoint | S | Per-host wiring is env, not YAML (repo rule). Absent → no badge (do not default to "PROD") |
| 2 | Frontend: env badge in the header bar, warning tone for `prod` | S | Needs a contrast check in both themes |
| 3 | Frontend: hub version next to the logo (from the existing hub info endpoint if present; else add `version` to it) | S | Check `GET /api/hosts/hub` first |
| 4 | Frontend: label the two agent counts consistently — header "N hosts · M stale", Devices subtitle "N devices on M hosts" | S | Copy only |
| 5 | Optional: avatar initials in the user chip | S | Cosmetic; skip unless asked |
| 6 | Tests: header renders env badge only when configured; FleetHealth hidden while loading (exists?) | S | — |

## Acceptance checks

- With `HUB_ENVIRONMENT_LABEL` unset, no environment badge renders; with `PROD` + tone `prod`, a badge reading `PROD` renders in the warning tone in light and dark themes, contrast ≥ 4.5:1.
- While `GET /api/hosts` is pending or failed, the fleet signal shows nothing (never "0 stale").
- The fleet signal's text changes within 10 s of a host going stale, without reload.
- Scrolling a long page keeps the header visible, and a focused control is never hidden under it.
- On `/devices/:udid`, the Devices nav item is marked active (`aria-current="page"`).
