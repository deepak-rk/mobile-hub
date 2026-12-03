# 12 — Owner picker

Photo: 20261203_192245 (blurry; hint text legible with effort). The owner also shows as a pill in the detail header (192233) and drives the "All owners" filter (192221).

## Purpose

Make one named person accountable for a schedule, and put that person's name on every run the schedule starts, so a failing nightly run has someone to ask.

## Anatomy

1. **Label** "Owner" — sentence case, unlike every other label in the form (inconsistency).
2. **Current owner chip** — rounded, outlined; white circle avatar, "{person} - {team}" bold, and a small **×** to remove.
3. **Search input** — full width, **monospace** placeholder "Search to replace the owner". Typing searches a people directory.
4. **Hint** — small dim text under the input, one line: "Optional – one owner per schedule. Their name shows as "Triggered by" on this schedule's runs. Checked on {the organisation's source-control directory}." Three facts in one sentence: it is optional, there is exactly one, it is what "Triggered by" shows; plus where names are validated.

## States and variants

| State | Seen? |
|---|---|
| Owner set (chip) | SEEN |
| No owner (only the search input) | INFERRED (optional) |
| Searching (results list) | INFERRED |
| No match / directory unreachable | INFERRED; needs honest wording |
| Owner left the directory later | INFERRED: chip should show "not found in directory" |
| Viewer | read-only | INFERRED |

## Interactions

- Type → suggestions from the directory (debounced). Pick one → replaces the chip (one owner only).
- × → clears the owner.
- In the detail header, the owner pill shows "{person} · {team}" (middle dot there, hyphen in the form chip — another small inconsistency).

## Data it needs

- `owner: { id, name, team? } | null` on the schedule.
- A directory to search. Ours: local users only — `email, name, role` (`backend/src/modules/auth/user.model.ts:6-9`); **no team**, and **no user-search endpoint** was found (grep for `/api/users` in `backend/src` found nothing). The reference validates against an external source-control people directory; we have no such integration and the repo's config-driven rule says it should be an adapter, not hard-wired.
- "Triggered by": runs record `triggeredBy` (`backend/src/modules/execution/execution.service.ts:81`), and the scheduler sets it to `createdBy` (`backend/src/modules/schedules/schedules.service.ts:154`). So today the creator is the "owner" implicitly and cannot be changed.

## Copy

- "Owner (optional) — one person. Shown as Triggered by on this schedule's runs."
- Placeholder: "Search people by name or email".
- No match: "No one found for '{q}'."
- Directory down: "Can't reach the people directory. Keep the current owner or try again."

## Our status

**Missing** (implicit owner = creator via `createdBy`, not shown in the UI and not editable). Filter "All owners" therefore impossible.

## Research

- Combobox with list autocomplete per ARIA APG (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/): `aria-expanded`, `aria-activedescendant`, results announced with a count.
- GitHub CODEOWNERS / Backstage catalog `owner` field: ownership as a single owner reference (user or group). Backstage allows a group as owner, which survives people leaving: https://backstage.io/docs/features/software-catalog/descriptor-format/#specowner-required . Worth considering "owner can be a team" before shipping person-only.
- Keep the creator separately (audit) from the owner (accountability); the reference's "Triggered by = owner" blurs who actually clicked Run now. For manual fires, show the clicker, not the owner.

## Realistic build plan

| # | Ticket | Size | Depends on | Risk |
|---|---|---|---|---|
| T1 | BE: `owner: { userId } | null` on schedules (default = createdBy on migration); fire uses owner for `triggeredBy` on scheduled fires, the clicking user on manual fires | S | none | Migration of existing docs |
| T2 | BE: `GET /api/users?q=` (operator+), returns id, name, email; capped at 10 | S | none | Expose minimal fields only |
| T3 | FE: owner combobox (chip + search + hint) in the form; owner pill in the header; owner filter in the toolbar | M | T1, T2 | none |
| T4 | (Later, only if asked) directory adapter (source-control org members) behind an interface, like build providers | L | owner request | External API, rate limits, privacy |
| T5 | Tests: route role guard on user search; fire `triggeredBy` scheduled vs manual; combobox keyboard | S | T1-T3 | none |

## Acceptance checks

- Setting an owner changes "Triggered by" on the next scheduled fire's runs to that person; a Run now by someone else shows the clicker.
- Removing the owner falls back to the creator (or "Schedule") — documented and tested.
- The owner filter lists only owners that exist on schedules.
- The people search never returns password hashes or roles to viewers (403 for viewers).
