# 03 — Run info card (Overview)

Photo: 192120.

## Purpose

The four facts someone checks when deciding whether a failure is "theirs": which device, which branch, when it started (absolute, so it can be matched against a deploy or an outage), how long, and who started it.

## Anatomy

A bordered card (hairline, rounded) under the tabs, two rows, four equal columns.

Row 1:
1. **DEVICE** — label in small uppercase, bold, letter-spaced, white-ish; value below in regular sans: device model ("<phone model>").
2. **BRANCH** — label as above; value in **monospace** ("Development").
3. **STARTED** — value in monospace, *absolute* local date-time `03/12/2026, 16:33:19` (day/month/year, 24-hour, seconds). No relative "x ago".
4. **DURATION** — value in monospace `42m 14s` (same number as the header; repeated).

Row 2:
5. **TRIGGERED BY** — small round avatar (photo/initials), then the person's display name in medium weight. The person here is *not* the viewer (the viewer's name is in the top bar) — it is the run's own trigger.

Large empty space on the right of row 2. No host, variant or suite fields here (they are in the header line, 01).

## States and variants

| State | Look | Seen? |
|---|---|---|
| Finished | all five filled | SEEN 192120 |
| Running | DURATION ticks; STARTED filled | prior notes (191939) |
| Queued | STARTED/DURATION presumably "—" | INFERRED |
| Triggered by a schedule | avatar replaced by a schedule name/icon | INFERRED (scheduler fires exist; not seen here) |
| Device removed since | value probably still shows the stored name | INFERRED |

No colour states — it is neutral reference data.

## Interactions

None visible. Device is plain text (not a link) in the photo — INFERRED no link. We already link the device; keep that.

## Data it needs

| Field | Ours |
|---|---|
| Device model | `snapshot.deviceModel` / `deviceName`, fallback `deviceUdid` (`execution-run.model.ts:88, 180-181`) |
| Branch | `branch` |
| Started | `startedAt` |
| Duration | `startedAt` / `endedAt` |
| Triggered by | `triggeredBy` (`:95`, a user id/name string), `source` (`manual`/`schedule`/`rerun`, `:141`), `scheduleId` (`:143`) |

Missing: an avatar/display-name lookup for `triggeredBy` (it is a string today; check what the auth module stores before deciding).

## Copy

Uppercase short labels: DEVICE, BRANCH, STARTED, DURATION, TRIGGERED BY. Values plain. For a scheduled run: "Schedule · <name>" (suggested).

## Our status — Partial

`RunDetailPage.tsx:450-497` (Details card): Project, Failure kind, Branch, Variant, Stopped by, Rerun of, Suite, Variants run together, Device (link, shows UDID), Host, Duration, Started, Ended.

- **Started/Ended are relative** (`formatRelative`, `:494-495`) — the absolute time is not shown anywhere. A relative time is useless for "did this fail during last night's outage?".
- **Triggered by is not shown at all** although `triggeredBy` is on the run (`types.ts:32`).
- Device shows the UDID, not the model.
- Ours is richer elsewhere (failure kind, stopped by, rerun of, group siblings) — keep those.

## Research

- Show absolute and relative together: absolute as the visible value, relative in a `title`/tooltip, or the reverse with `<time datetime="…">` so assistive tech and copy/paste get the ISO value ([MDN `<time>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/time)).
- Date format: the reference uses day/month/year, which is ambiguous for US readers. Use the browser locale via `Intl.DateTimeFormat` with explicit seconds, or ISO-like `2026-12-03 16:33:19` for an engineering tool.
- Avatars need a text name next to them (they have it); avatar `alt=""` since the name is adjacent.

## Realistic build plan

1. **FE — info card** (S): DEVICE (model, linked), BRANCH (mono), STARTED (absolute via `Intl.DateTimeFormat`, relative in tooltip, `<time>`), DURATION, TRIGGERED BY (name; "Schedule" / "Rerun of …" variants from `source`). Keep our extra fields below in a second row or a "More" disclosure.
2. **BE — trigger display name** (S, may be zero): confirm whether `triggeredBy` is already a display name; if it is a user id, add a lookup in the run read path (service layer, not the route).
3. **Tests** (S): absolute time renders in a fixed TZ in tests; schedule-triggered run shows the schedule.

## Acceptance checks

- STARTED shows an absolute date and time with seconds; hovering or focusing shows the relative time.
- TRIGGERED BY shows a person's name for manual runs, the schedule for scheduled runs, and the original run for reruns.
- Device shows the model name and still links to the device page.
- No field shows "undefined" or an empty string; missing values show "—".
