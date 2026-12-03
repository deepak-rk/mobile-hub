# 09 · Edit execution (changes apply from the next run)

Photo: 192442 (blurred but legible).

## Purpose

Change a saved execution's branch, suite, variants or tag, while making clear that **history is not rewritten**: past runs keep the inputs they ran with.

## Anatomy (192442)

1. The **same card** as the create form, replacing it in place at the top of the Runner tab (no modal, no new page). The table stays below.
2. Title: "Edit Test Execution — <execution name>" (bold, em dash, the name in the same weight).
3. **Caption** under the title, small grey: "Changes to the branch, suite, entity or tag apply from the next run (Run 2). Run 1, its results, and earlier runs are not affected." It **names the next run number** and the current one.
4. Fields pre-filled: Execution Name (editable), Branch (+ refresh icon), Suite (NEW pill, filled), Entity (three chips wrapped on two lines), Tag (filled).
5. Hint: "Applies to 1 execution: Android + iOS × 3 entities".
6. **Save changes**: primary blue fill, enabled (right edge, partly cut off).
7. No Cancel button visible (may be off-screen right). INFERRED.
8. The caption lists branch, suite, entity, tag — **not the name**. Renaming is presumably not "versioned".

## States and variants

| State | Seen |
| --- | --- |
| Editing an execution at Run 1 | SEEN 192442 |
| Unchanged (Save disabled?) | INFERRED |
| Editing while a run is in flight | INFERRED: the caption logic suggests the in-flight run is not affected; not visible |
| Conflict (someone else edited) | INFERRED, not visible |

## Interactions

Open edit from a row (control not visible); change fields; Save; presumably returns to create mode.

## Data it needs — versioned definition

Proposed model (assumption; not in code):

```
SavedExecution {
  name, project, createdBy, createdAt,
  runCounter,                 // last Run N issued
  version,                    // increments on each content edit
  current: { branch, suite?, tagExpression, variants[], platforms[] },
  revisions: [{ version, at, by, changes }]   // capped, for "what changed"
  counts                      // cached tree counts for the table
}
ExecutionRun.savedExecution = { id, runNumber, version, attempt }
```

Each launch copies `current` into the runs it creates; our runs already freeze their inputs (`snapshot`, `commands`, `branch`, `suite`, `variant` on `ExecutionRun`, `backend/src/modules/execution/execution-run.model.ts:133,165`). So "edits apply from the next run" is **free** on the run side; what is new is the definition record and its version stamp.

Open question for the status tree: when variants or tag change, old nodes for removed variants/scenarios stay in the tree. The reference's caption says earlier **results** are unaffected; the summary counts after an edit are not visible. Decide: on version change, either (a) keep nodes but mark those outside the new selection as "out of scope" (hidden from counts), or (b) reset the tree. (a) is safer.

## Copy

- The caption is the key microcopy: names the next run number, names the fields affected, and says what stays. Keep it.
- Our wording: "Changes to branch, suite, variants or tags apply from Run 2. Run 1 and its results stay as they ran."

## Our status: **Missing**

Presets can be overwritten by name (`backend/src/modules/presets/presets.ts:65-71`, upsert) but have no versions, no run link, and no statement about past runs. Runs are immutable already.

## Research

- **GitHub Actions**: a run uses the workflow file at the triggering commit; re-running a run re-uses that same workflow version (`run_attempt` increments), editing the file affects only new runs — https://docs.github.com/en/actions/managing-workflow-runs/re-running-workflows-and-jobs .
- **Jenkins**: job config is read at build start; finished builds keep their own record; Job Configuration History plugin keeps diffs per save — https://plugins.jenkins.io/jobConfigHistory/ .
- **Buildkite**: pipeline settings vs per-build uploaded steps; each build records the steps it ran — https://buildkite.com/docs/pipelines/defining-steps .
- **GitLab**: pipeline definition is `.gitlab-ci.yml` at the commit; pipelines are immutable records — https://docs.gitlab.com/ee/ci/pipelines/ .
- Common pattern: **mutable definition + immutable run that snapshots the resolved definition + monotonically numbered runs + attempts for retries.** Show "edited after this run" on old runs whose version < current.
- Optimistic concurrency for edits: send `version`, reply 409 if it changed (same approach as HTTP `If-Match`).

## Realistic build plan

| # | Ticket | Size | Depends | Risk |
| --- | --- | --- | --- | --- |
| 1 | Backend: `SavedExecution` model + CRUD routes (operator/admin to change, anyone to read) | M | owner decision: presets vs new collection | duplication with presets |
| 2 | Backend: `PATCH` with `expectedVersion` → 409 on conflict; increments `version`, appends capped revision | S | 1 | |
| 3 | Backend: stamp `savedExecution {id, runNumber, version, attempt}` on runs | S | 1 | |
| 4 | Frontend: edit mode of the create card, caption naming next Run N, Save/Cancel | M | 1, [01](01-create-execution-form.md) | |
| 5 | Frontend: on old runs, "Definition changed after this run (v2 → v4)" note | S | 3 | |
| 6 | Tree scope policy on edit (out-of-scope nodes hidden) | M | [12](12-summary-tiles.md) ticket 1 | subtle counting bugs; test against real Mongo |
| 7 | Tests: edit during an in-flight run does not alter that run's inputs; conflict returns 409 | S | 2-3 | |

## Acceptance checks

- After editing the branch, Run N+1 checks out the new branch; Run N's record still shows the old branch.
- A rerun of Run N uses Run N's inputs, not the edited ones.
- Two concurrent edits: the second gets 409 and the UI says someone else changed it.
- The caption shows the correct next run number.
- Renaming does not bump the version.
