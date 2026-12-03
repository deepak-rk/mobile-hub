# 12 — Deploy / sync progress modal

## Purpose
After "Sync to hub", show that the update is actually happening on that host, step by step, within a known time budget, with the host's own output — so the operator knows whether to wait, retry or go look at the machine.

## Anatomy
(191852 at 0 s, 191856 at 3 s)
1. Overlay: the page behind is **blurred** heavily (different from the logs modal, which only dims).
2. Modal, ~500 px wide, rounded, bright blue fill, lighter border, centred.
3. Header: "Syncing <host>" bold white; under it a small mono-ish id "deploy-<13-digit epoch ms>-<8 hex>"; ✕ close at the top right (plain, no outline).
4. Timer row: "Elapsed: 0s" left, "299s remaining" right (small, bold); 3 s later "Elapsed: 3s" / "297s remaining" — a 300 s budget counting down.
5. Thin full-width progress bar under the timer row (track pale; fill not distinguishable at 1 %).
6. Stepper, six rows, each a small circle + label:
   1. "Requesting deploy" — done: green check circle, green text (191856). At 0 s the circle is pale/white with a check (just completing).
   2. "Queued — waiting for agent" — current: blue filled circle with "2", bold white text, and "in progress…" right-aligned in small grey.
   3. "Agent picked up job" — pending: dim circle with "3", dim text.
   4. "git fetch + pull".
   5. "npm install".
   6. "Restarting agent".
7. "AGENT LOGS" label (uppercase, bold, small) appears only once there is a line (absent at 0 s, present at 3 s), above a dark inset box with mono text: "[hub] Deploy queued for commit <sha> on <branch>". The line wraps inside the box.
8. No Cancel button, no "Run in background", no link to the full log.

## States and variants
- Step 1 done, step 2 in progress — SEEN.
- Logs box hidden until first line — SEEN.
- Later steps, success, failure on a step, timeout at 0 s remaining, agent never picks up — INFERRED. The host in the photo was "stale" for days (08), so it was most likely offline: this modal would sit at step 2 until the budget ran out. The UI let the operator start a deploy that could not succeed.
- Closed while running — INFERRED: the ✕ is available; whether the deploy continues and where you see it again is not shown.

## Interactions
- Opened by "Sync to hub" / "Re-sync farm" (08, 09).
- Live updates of step state, elapsed/remaining every second, log lines appended.
- ✕ closes. Esc / click-outside not visible.

## Data it needs
- A deploy job record: id, host, target version, requested by/at, step list with per-step state and timestamps, deadline, log lines (capped), outcome and reason.
- We have **no job record** for agent updates. Our rollout is pull-based: admin sets a global desired version (`PUT /api/agent-releases/desired`), each idle host's heartbeat is offered the release (`agentUpdateFor` in `backend/src/modules/agent-releases/agent-releases.ts`), the agent downloads the tarball, verifies SHA256, installs and restarts on trial with automatic rollback (`backend/src/agent/self-update.ts`, `agent-launcher.ts` — `TRIAL_MS`, `kind: 'rollback'`). The hub only learns the result when the host reports a new `agentVersion` (`versionHistory`).
- Our steps differ from the reference (no git, no `npm install` on the host): offered → downloading → verifying checksum → installing → restarting → on trial → confirmed (or rolled back). Better: no build toolchain or repo credentials needed on hosts.

## Safe design
1. **Preflight before queueing**: refuse or warn if the host is offline ("will start when it next checks in"), blocked, busy with a run (we already hold the update until idle — say so), or on a protocol the release does not support.
2. **Timeouts per step, not only overall**: e.g. pickup ≤ 2 heartbeats, download ≤ size-based budget, trial window as configured. Overall deadline shown; on expiry the job ends as "timed out at <step>", and the agent must not keep going silently (it should abandon a stale offer it receives after the deadline).
3. **Idempotent**: one active deploy per host; a second click joins the existing job instead of creating another.
4. **Integrity**: release served only from the manifest by name with SHA256 verified on the host (already true).
5. **Authz**: admin only (already true for the rollout route). Audit who started it.
6. **Logs**: same masking and caps as 11; deploy logs keep the last ~200 lines per job and are retained with the job.
7. **Closing the modal never cancels**; a small "1 deploy running" indicator lets the user reopen it. A separate explicit "Cancel" is offered only before the host picks the job up (after that, the agent's trial/rollback is the safe path).
8. **Fleet-wide**: "Update all" runs one host first (canary) and only continues if it confirms (see 08).

## Copy
- Title "Updating <host> to <version>"; id short and copyable.
- Steps in plain words; the current one with "in progress…"; a failed one in red with the reason ("checksum mismatch", "agent did not restart within 60 s — rolled back to <prev>").
- Offline case up front: "<host> is offline. The update will start when it reconnects; you can close this."
- Remaining time: "about 4 min left" rather than a raw second count; seconds only in the last minute.

## Our status
**Partial.** Accountability row: "Deploy progress per host … 'P' — Releases roll out on the heartbeat with per-host state (2026-11-30). No step list, countdown or live log; plan 11.2" (`docs/accountability-2026-11.html:396`). Present: release manifest + SHA256, idle-only offers, trial + rollback, per-host version history and "on rollout / updating or held back" (`frontend/src/features/hosts/components/AgentReleasesPanel.tsx`). Missing: job record, steps, deadline, live log, per-host trigger, outcome reason on the hub.

## Research
- CI step UIs (GitHub Actions, Buildkite) show per-step status + duration and expand the log of the active or failed step; that layout fits this modal better than one shared log box.
- Progress semantics: a countdown bar is a *deadline* indicator, not progress; expose it as `role="timer"` text or `role="progressbar"` with `aria-valuetext="1 min elapsed of 5"` (https://www.w3.org/TR/wai-aria-1.2/#progressbar). Do not announce every second; announce step changes via a polite live region (WCAG 2.2 SC 4.1.3).
- Blurred backdrops are expensive on low-end GPUs and can harm readability for some users; respect `prefers-reduced-transparency` where supported, and keep one overlay style across modals (the reference mixes dim and blur).
- Stepper a11y: an ordered list with each item's state in text ("done", "current", "pending"), `aria-current="step"` on the current one.
- Modal behaviour: APG Dialog (https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

## Realistic build plan
1. BE — `AgentDeploy` model {machineId, version, requestedBy, steps[{name, state, at}], deadline, outcome, reason, log[] capped}; `POST /api/hosts/:machineId/deploy` (admin), one active per host. **M**.
2. BE — heartbeat offers the deploy's version to that host (takes precedence over the global rollout); deadline sweeper marks timed-out jobs. **M**. Dep: 08 task 1.
3. Agent — report step transitions and short log lines on the existing heartbeat/poll (offered, downloading, verified, installed, restarting) and, after restart, the trial result. **M**. Risk: the agent restarts mid-job — the new process must report "on trial" then "confirmed" against the same deploy id (persist it in the launcher pointer file).
4. BE+agent — rollback reason reported on the next heartbeat after rollback. **S**.
5. FE — `DeployDialog` with steps, deadline, per-step log, close-without-cancel, reopen indicator; offline preflight message. **M**. Dep: Dialog primitive.
6. Tests: offline host → job waits and times out with "not picked up"; restart mid-job keeps the deploy id; double click joins; checksum failure ends as failed with reason. **M**.

## Acceptance checks
- Starting a deploy on an offline host says so before anything is queued.
- Closing the dialog does not cancel; reopening shows the same job.
- A checksum mismatch ends the job as failed at "verifying" with that reason.
- A release that fails to start is rolled back and the job shows "rolled back to <prev>" within one heartbeat of the rollback.
- After the deadline the job shows "timed out at <step>" and the agent ignores the stale offer.
- Step changes are announced once each; the timer is not announced every second.
