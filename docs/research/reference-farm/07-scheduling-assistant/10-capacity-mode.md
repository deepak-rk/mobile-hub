# 10 — Capacity mode ("agent load")

Photo: 192424.

## Purpose
Answers "If I add my runs here, does any host get saturated?". It shows per-host load over the day and how much the proposal adds, so the user can spread picks across hosts.

## Anatomy
1. **Card** in the centre column. Header line: **"How busy is each agent?"** (bold) + regular "Bar height = share of its devices running something (p90)". The day picker (04) sits at the right, **without status dots**.
2. **One band per host** (4 in the photo), stacked:
   1. Left label block: a **green dot** + host name in bold; "**8 devices · 21% booked**"; "**2 of yours here**" (the proposal's picks on this host). The numbers across hosts: 8/21%/2, 8/22%/2, 6/0%/1, 7/35%/1. The picks total 6, which matches.
   2. Right: a **bar chart** on a slightly lighter track, one bar per time bucket. There are about 8 bars per 4 h, so the buckets are **30 min**. Bars are light-blue, flat-topped, touching each other with thin gaps.
   3. **Proposed load** is drawn as **dashed-outline, lighter segments stacked on top** of the bars, around 09:45–11:15 and 22:45–24:00. This matches the proposed fires through p90. The host with 0% booked shows *only* dashed segments.
3. **Shared x-axis** at the bottom: "00, 04, 08, 12, 16, 20, 24" in monospace.
4. **Footer caption** (regular): "Dashed = your proposed run adds to that agent. Spread picks over several agents so none is saturated at once."
5. **No y-axis, no scale, no 100% or saturation line.** Bar height is relative, and the reader cannot tell 50% from 100%. Large empty stretches (about 11:30–16:30) have no bars at all for any host.

## States and variants
| State | Look | Seen? |
|---|---|---|
| Normal | blue bars + dashed proposed tops | SEEN |
| Host with nothing booked | only the dashed proposal | SEEN (0% host) |
| **Saturated bucket** (proposal pushes a host to 100%, or devices run out) | INFERRED: the bucket turns red with a ⚠ in the host label, "Full at 22:30–23:30"; ties into the verdict only when it causes a device clash | INFERRED |
| Host offline / not taking schedules | INFERRED: band greyed, "offline" in text |
| Past part of today | INFERRED: dimmed before a now line (none is visible) |

## Interactions
- The day picker switches the day.
- Hovering a bar (INFERRED) shows "22:30–23:00 · 6 of 8 busy (p90) · +2 yours".
- Clicking a host (INFERRED) could filter the grid to that host's devices.

## Data it needs
- Per host per bucket: devices busy (through p90) / devices on the host, plus the proposal's contribution split out.
- Host device counts: `devices` grouped by `machineId`.
- Bookings from 13. **Missing:** other schedules' p90 and host display names in one payload.

## Copy
- "How busy is each host? Bar height = share of its devices running something (p90)."
- "Dashed = what your proposed runs add. Spread picks over several hosts so none is full at once."
- Prefer "host" over "agent" if that is our term (it is in `frontend/src/features/hosts`).

## Our status
**Missing.** `recharts` is available (`frontend/package.json:27`) for the bars, but plain CSS bars are simpler and lighter for 4×48 buckets.

## Research
- Add a visible scale: a 100% reference line per band, or labels on the band ("peak 75%"). A bar chart without a scale invites misreading. Use the `dataviz` guidance for stat bands.
- Stacked bars with a patterned (dashed or hatched) "added" segment are a standard way to show *planned vs existing*. The dashed outline alone is weak at small sizes. Use a lighter fill **and** a pattern.
- Accessibility: provide a text or table alternative ("Peak load per host: Host A 75% at 22:30…") and do not rely on bar height alone (WCAG 1.1.1 for charts): https://www.w3.org/WAI/tutorials/images/complex/

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| B1 | Bucketed load per host (30 min × 48) from the bookings + proposal, computed client-side from the assistant payload | S | 06-B1 | — |
| F1 | `CapacityBands` (CSS bars, 100% line, dashed+pattern proposed tops, red saturated buckets, table alternative) | M | B1 | — |

## Acceptance checks
- A host where all devices are busy 22:30–23:00 shows a bar touching the 100% line in that bucket, and the label reads "full" in text.
- Each host's "N of yours here" sums to the picked device count.
- A screen reader can reach a per-host summary ("peak 75% at 22:30, +25% from your runs").
