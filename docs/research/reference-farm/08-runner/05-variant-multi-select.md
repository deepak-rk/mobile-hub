# 05 · Variant multi-select (the reference's "Entity")

Photos: 192437 (one chip), 192442 (three chips, wrapped).

## Purpose

Pick which app variants the execution covers. Each chosen variant multiplies the work ([02](02-fan-out-hint.md)) and becomes a row in the summary's variant section ([13](13-breakdown-bars.md)).

## Anatomy

1. Label "Entity" + red asterisk.
2. Control box (outlined, chevron right) containing **chips**:
   - Chip: small rounded rectangle, blue fill, variant app icon at left (round), bold short name.
   - In 192442, three chips wrap onto **two lines**, growing the control taller than its neighbours (fields are top-aligned, so the row height changes).
3. No visible "x" on chips in the photos (resolution too low to be sure).
4. Pre-selected in create mode: one chip already present (a default variant). (192437)

## States and variants

| State | Seen |
| --- | --- |
| One default selected | SEEN 192437 |
| Three selected, wrapping | SEEN 192442 |
| None selected (required error) | INFERRED |
| Open list with checkboxes / "All" | INFERRED |
| Project without variants | INFERRED: field should not show |

## Interactions

Open list, toggle variants, remove a chip (inferred). Hint updates.

## Data it needs

Variants from the project config: ours declares `variants:` per project and the trigger form reads `selectedProject?.variants` (`frontend/src/features/execution/components/TriggerRunForm.tsx:83`). Runs accept `variant` or `variants[]` (`backend/src/modules/execution/execution.routes.ts:66-68`), one run per variant sharing a `groupId` (`backend/src/modules/execution/execution-run.model.ts:151`). No per-variant icon in config.

## Copy

Field label uses the domain word. Ours says "variant"; keep it.

## Our status: **Partial**

Single select with an "All variants (N runs, one group)" option (`TriggerRunForm.tsx:420-440`); no arbitrary subset (e.g. 2 of 3).

## Research

- Multi-select patterns: a listbox with `aria-multiselectable="true"` or a group of checkboxes is simplest and most accessible (https://www.w3.org/WAI/ARIA/apg/patterns/listbox/). Chips inside an input are harder: each chip's remove button needs a name ("Remove variant B").
- With only a handful of variants (config-declared), a row of checkboxes / toggle chips is clearer than a dropdown and needs no new dependency.

## Realistic build plan

| # | Ticket | Size | Depends |
| --- | --- | --- | --- |
| 1 | Frontend: checkbox group of the project's variants (toggle chips styling), "all" shortcut | S | — |
| 2 | Use it in trigger form too (send `variants[]` for any subset; backend already accepts) | S | 1 |
| 3 | Tests: subset of 2 sends 2 variants; zero blocks submit with message | S | 1 |

## Acceptance checks

- Choosing 2 of 3 variants creates/defines exactly those 2.
- Each control is reachable by Tab and toggled by Space; state is announced.
- A project with no variants hides the field and sends none.
