# 02 · Fan-out hint ("Creates 1 execution: platforms × variants")

Photos: 192437 (create), 192442 (edit).

## Purpose

Tell the user, before they press the button, how much work the form will produce: which platforms and how many variants. It turns an abstract definition into a concrete count.

## Anatomy

1. Single line of small text (~12 px), grey-white, regular weight, directly under the Execution Name input, left-aligned with it.
2. Create mode (192437): "Creates 1 execution: Android + iOS × 1 entity".
3. Edit mode (192442): "Applies to 1 execution: Android + iOS × 3 entities". The verb changes from **Creates** to **Applies to**.
4. No icon, no colour, no link.

## States and variants

| State | Text | Seen |
| --- | --- | --- |
| Create, 1 variant | "Creates 1 execution: Android + iOS × 1 entity" | SEEN 192437 |
| Edit, 3 variants | "Applies to 1 execution: Android + iOS × 3 entities" | SEEN 192442 |
| Singular/plural | "entity" vs "entities" handled | SEEN (both photos) |
| No variant chosen | Probably "× 0 entities" or hidden | INFERRED |
| Single-platform app | Probably "Android × N" | INFERRED |

Note: the count is always "1 execution" (the definition is one thing); the multiplication describes what each **run** will cover. It does not say how many device runs a Run N will start (2 platforms × 3 variants = 6 runs). That number is the one a user actually needs for capacity; the scheduler in the reference does say "each fire launches 6 runs in parallel".

## Interactions

Updates live as variants change (inferred). Not interactive.

## Data it needs

`platforms[]` (from the project config: ours has `platforms` per project in `mobilehub.project.yaml`, check `ConfigService`), `variants.length`.

## Copy

- "Creates 1 execution: <platforms joined by +> × <n> <variant noun>".
- Suggested improvement: "Each run starts 6 device runs: Android and iOS × 3 variants".

## Our status: **Partial**

- The trigger form labels the group option "All variants (N runs, one group)" (`frontend/src/features/execution/components/TriggerRunForm.tsx:440`), which already states the run count. No platform dimension because a run is tied to one device.

## Research

- Previewing the consequence of an action ("This will create 6 jobs") is the same idea as GitHub Actions matrix previews and Buildkite's step counts; a live region is not needed for a passive hint, but if it changes the count while the user edits chips, `aria-live="polite"` on the line lets screen-reader users hear the new total (https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/ARIA_Live_Regions).
- Link the hint to the variant field with `aria-describedby` so it is read with it.

## Realistic build plan

| # | Ticket | Size | Depends |
| --- | --- | --- | --- |
| 1 | Pure function `fanOut(platforms, variants) → { runs, text }` with unit tests (plural, zero, one platform) | S | — |
| 2 | Render under the form, `aria-live="polite"`, verb switches create/edit | S | 1, [01](01-create-execution-form.md) |

## Acceptance checks

- With 2 platforms and 3 variants the hint says 6 device runs per run.
- With 1 variant it says "variant", not "variants".
- With no variant chosen it says what is missing rather than "× 0".
- In edit mode the verb is "Applies to".
