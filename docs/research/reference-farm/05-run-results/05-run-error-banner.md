# 05 — Run-level error banner (Overview)

Photo: 192120.

## Purpose

State the run's terminal error once, loudly, above the stage detail — so a reader who stops reading after the tiles still learns that the run ended in an error, and what kind.

## Anatomy

1. A full-width box between the TEST SUMMARY card and the stage table.
2. Border: 1px, **red/pink**; background: a faint red wash over the page blue (reads as dark maroon-blue).
3. Text: `Process exited with code 1` — **monospace**, red/pink, regular weight, left-aligned, one line, generous vertical padding (~20px). No icon, no title, no close button, no action.

## States and variants

| State | Look | Seen? |
|---|---|---|
| Failed run with a terminal error | red box, mono message | SEEN 192120 |
| Passed run | banner absent | INFERRED |
| Long multi-line error | wraps? truncated? | UNKNOWN |
| Infra failure (device lost, install failed) | same box, different text — the stage table carries the same text on the failing stage | INFERRED |

## Interactions

None visible.

## Observation — what the banner actually says

The text is the **process exit code**. For a test runner, exit code 1 is the *normal* consequence of any failing test. Here the 5 "broken" scenarios caused it. So the loudest element on the Overview restates, in less useful words, what the tiles already say — and it reads like a crash. It also duplicates the stage table's ERROR cell word for word (06). A newcomer will read "process exited" as "the runner crashed".

That is the design flaw worth not copying: a banner should say *why the run is red* in triage terms, not echo the exit code.

## Data it needs

| Ours | Where |
|---|---|
| `failureKind` test / infra / precondition | `execution-run.model.ts:98, 278`; labels at `RunDetailPage.tsx:35-39` |
| `errorClass` (what stopped it) | `:100, 279` |
| failing stage + `stage.error` | `stages[]` |
| first grouped failure message | `testSummary.failures[0]` |

All present.

## Copy

Suggested banner by kind:
- **test**: "5 tests failed or broke — the suite reported failures." + the top grouped message ("3× getGlobalTransactions HTTP 504"), link "See scenarios".
- **infra**: "The run could not complete: <errorClass in words> during <stage>. Not counted in pass rate." + stage error.
- **precondition**: "The run never started: <reason>. Not counted in pass rate."
- Exit code as secondary mono detail only: "runner exit code 1".

## Our status — Partial

- No banner. `failureKind` is shown as a Details row "Failure: Test failure — the suite reported failures" (`RunDetailPage.tsx:456-458`), `errorClass` as "Stopped by" (`:461`), stage errors inline under each stage (`:416`).
- We already hold the *better* information than the reference; it is not surfaced prominently.

## Research

- GitHub Actions shows an "Annotations" box at the top of a failed run with each error and a link to the line that produced it — the banner and the log link in one (annotations are created by `::error file=…,line=…::` workflow commands) ([workflow commands](https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/workflow-commands-for-github-actions)).
- Buildkite: failed builds open on an "Issues" tab listing failures first ([changelog: build issues tab](https://buildkite.com/changelog/166-introducing-the-build-issues-tab)).
- Accessibility: use `role="alert"` only for something that appears while the user is on the page (a live run failing). For a page loaded already-failed, a static region with a heading is right; announcing on load is noise. Don't rely on red alone — prefix with a status word or icon with text.

## Realistic build plan

1. **FE — RunOutcomeBanner** (S): rendered when `status === 'failed'`; message by `failureKind`; secondary line with failing stage + `stage.error` (or exit code); link to Scenarios (test) or to the log line of the stage failure (infra, once 10/11 exist). Neutral info styling for a cancelled run ("Cancelled by <user>").
2. **FE — live failure announce** (S): if the run transitions to failed while open, announce once via a polite live region.
3. **Tests** (S): one case per failure kind; cancelled; passed renders nothing.

## Acceptance checks

- A run that failed because tests failed says so in words and names the top failure message; the exit code, if shown, is secondary.
- An infra failure names the stage and is labelled as not counted in pass rate.
- A passed run shows no banner.
- The banner is understandable with colour removed (text carries the kind).
