# 01 · Create execution form

Photos: 192437 (create mode, empty), 192442 (same card in edit mode, see [09](09-edit-execution.md)).

## Purpose

Define a **saved, named execution**: a reusable definition (branch, optional suite, variants, tag expression) that spans both platforms and every chosen variant. Creating it does not start anything; it adds a row to the executions table ([06](06-executions-table.md)), which is later run as Run 1, Run 2, ... from the summary page ([10](10-summary-header-and-actions.md)).

Inferred from the hint line and from the table: no device is chosen here. Device choice happens at run time (not visible in these photos).

## Anatomy (192437, left to right)

1. **Card** spanning the page width, dark navy fill slightly lighter than the page, 1 px slate border, rounded corners (~8 px).
2. **Card title** "Create Test Execution": bold, white, sentence-ish title case, ~15 px; a full-width hairline rule below it separates title from fields.
3. **Field row**: five fields and one button on a single horizontal line, labels above inputs, all labels bold white ~13 px.
   1. **Execution Name** + red asterisk (required). Text input, outlined, placeholder "e.g. Smoke Run" (grey). Widest-but-one field.
   2. **Branch** + red asterisk. A select/combobox showing "Search 30 branches..." (the count of known branches is in the placeholder) with a chevron. A **blue circular-arrows refresh icon** sits right-aligned on the label line, above the chevron. See [03](03-branch-picker-with-refresh.md).
   3. **Suite** with a small **NEW** pill (light fill, tiny letter-spaced uppercase text) and **no asterisk** (optional). Select "Select suite" + chevron. See [04](04-suite-and-tag-expression.md).
   4. **Entity** (variant) + red asterisk. Multi-select whose closed state shows **chips**: one chip pre-filled (variant icon + bold name, blue fill). Chevron at right. See [05](05-variant-multi-select.md).
   5. **Tag** + red asterisk. Text input, placeholder "@Regression or @Sanity or @Smoke" (a Cucumber tag expression example, three tags joined by `or`).
   6. **Create Execution** button at the far right, aligned to the inputs' baseline. In 192437 it is a **muted slate fill with dim text**: reads as disabled (required fields empty). Right edge is cut off in the photo.
4. **Fan-out hint** under the name field, small grey-white text: "Creates 1 execution: Android + iOS × 1 entity". See [02](02-fan-out-hint.md).

## States and variants

| State | Look | Seen / inferred |
| --- | --- | --- |
| Empty, defaults | Placeholders; one variant chip pre-selected; button muted | SEEN 192437 |
| Edit mode | Same card, title changes, button becomes "Save changes" (blue fill), caption about next run | SEEN 192442 |
| Valid, ready to create | Button turns primary blue (same as "Save changes") | INFERRED |
| Submitting | Button busy/disabled | INFERRED (not visible) |
| Duplicate name | Not visible. Unknown whether names must be unique | INFERRED risk |
| Field error (bad tag expression, branch gone) | Not visible | INFERRED |
| Branches unavailable | Not visible | INFERRED |

The red asterisks are the only required-field signal visible. Colour is the only distinction between asterisk and label (it is also a glyph, so acceptable).

## Interactions

- Type a name; search/pick branch; refresh branch list; pick suite; add/remove variant chips; type a tag expression; Create.
- Hint updates live as variants change (inferred from "× 1 entity" vs "× 3 entities" in 192442).
- After create: presumably the row appears at the top of the table (table is newest first, 192437).
- Platforms are not a field: the hint says "Android + iOS" with one variant chosen, so both platforms are implied by the project/app. Unknown whether a single-platform execution is possible.

## Data it needs

| Field | Reference | Ours |
| --- | --- | --- |
| name | required free text | `RunPreset.name` exists but is a preset key (`backend/src/modules/presets/presets.ts:30`, unique) |
| project | implicit (one app) | `project` on preset and run |
| branch | required | `branch` (`presets.ts:32`, `branchRefSchema`) |
| suite | optional | `suite` is required and is one string that is a tag, feature or name (`backend/src/modules/execution/automation-commands.ts:101-117`) |
| variants[] | required, multi | runs take `variants[]` at trigger (`backend/src/modules/execution/execution.routes.ts:67`); preset holds one `variant` (`presets.ts:33`) |
| tag expression | required | only via `suite` starting with `@` |
| platforms | implicit both | none; platform comes from the chosen device |
| createdBy, createdAt | shown in table | preset has `savedBy`, timestamps |
| device | not in the form | preset and every run require a device (`execution.routes.ts:60`, `deviceUdid: z.string().min(1)`) |

Missing: a `SavedExecution` record, a separate tag-expression field, platforms list, and run-time device allocation.

## Copy

- Example placeholders, not instructions: "e.g. Smoke Run", "@Regression or @Sanity or @Smoke".
- Branch placeholder carries a count: "Search N branches...".
- NEW pill on a recently added field.
- Hint states the consequence of the form in counts before you commit.

## Our status: **Partial**

- Trigger form exists and covers branch (with remote branch list), suite (discovered), variant incl. "All variants (N runs, one group)" — `frontend/src/features/execution/components/TriggerRunForm.tsx:420-440`.
- Shared presets save a named form state — `backend/src/modules/presets/presets.ts:12-44`, loaded in the form at `TriggerRunForm.tsx:162`.
- But the trigger form **starts a run now** on **one device** (`TriggerRunForm.tsx:561` disables submit without a device). There is no "create a definition without running it".

## Research

- CI tools separate a **pipeline definition** from its **runs**: GitHub Actions workflows vs workflow runs (`run_number`, `run_attempt` in the `github` context, https://docs.github.com/en/actions/learn-github-actions/contexts#github-context); Jenkins jobs vs numbered builds (https://www.jenkins.io/doc/book/pipeline/); Buildkite pipelines vs builds (https://buildkite.com/docs/pipelines). The create form here is the "new pipeline" step.
- Form accessibility: visible labels tied to inputs, required marked in text too (`aria-required` and e.g. "required" in the accessible name, not only a red asterisk), errors linked with `aria-describedby` (WCAG 2.2 SC 3.3.1, 3.3.2: https://www.w3.org/TR/WCAG22/#labels-or-instructions).
- A disabled submit with no reason is a known usability problem; prefer enabled button + inline errors on submit, or a visible reason next to it (https://www.smashingmagazine.com/2021/08/frustrating-design-patterns-disabled-buttons/).
- Single-row 5-field forms do not fit narrow screens; wrap to a grid below ~1200 px.

## Realistic build plan

| # | Ticket | Size | Depends | Risk |
| --- | --- | --- | --- | --- |
| 1 | Backend: `SavedExecution` model (see [09](09-edit-execution.md) for versioning) + `POST /api/executions/saved` with zod body, operator/admin role | M | decision on presets vs new collection | Overlap with presets confuses users; decide and document |
| 2 | Backend: validate variants against project config, branch via `branchRefSchema`, tag expression syntax (parse `and/or/not/()`) | S | 1 | A homemade parser that disagrees with Cucumber; consider `@cucumber/tag-expressions` (new dependency, ask first) |
| 3 | Frontend: `CreateExecutionForm` reusing the branch/suite/variant pieces of `TriggerRunForm` (extract, do not duplicate) | M | 1 | TriggerRunForm is 627 lines; extraction can regress the trigger flow |
| 4 | Frontend: Runner tab in `PipelineTabs` | S | 3 | none |
| 5 | Tests: route validation, form submit, disabled/enabled logic | S | 1-3 | |

## Acceptance checks

- Creating with name, branch, ≥1 variant and a tag expression returns 201 and the row appears first in the table; **no run is started**.
- Missing name, branch, variant or tag returns 400 with the field named; the form shows the error next to that field.
- An invalid tag expression (`@a and or @b`) is refused before save.
- The hint reflects platforms × variants as variants change.
- A viewer (no operator role) sees the table but no create form, or a disabled form with a reason.
