# 11 — Agent logs modal

## Purpose
Read a host's own logs from the hub, without remote-desktop or SSH to the box: is the agent heartbeating, did Appium register, why did the last update fail. This is the first thing anyone supporting a lab asks for.

## Anatomy
(191829, 191832)
1. Overlay: page behind **dimmed** (darkened, still legible), not blurred. Modal centred, ~1000 px wide, ~65 % of viewport height, rounded, blue-tinted fill, 1 px lighter border.
2. Header row:
   1. Small green dot (live).
   2. Title "Agent logs · <host>" bold white.
   3. Native `<select>` for the source, outlined; default "Agent".
   4. Mono caption "500 lines · live".
   5. Close button at the far right: ✕ inside a rounded square outline.
3. Source menu (191832), native macOS-style list: "✓ Agent" (selected, blue highlight), "Appium", "Agent errors", "Farm boot", "Deployer".
4. Body: monospace, white on the modal fill, no syntax colouring, one line per entry, no wrapping seen (lines fit), newest at the **bottom**, scroll container. Line format: `[<ISO-8601 UTC with ms>Z] [agent] <message>`.
5. Visible messages (generic): "Heartbeat sent — 6 android" about once a minute; "Registered with hub as <ip>:<port> (machineId=<hex id>)" and "Appium server registered with hub: <ip>:4723" every 5 minutes.
6. No search, no level filter, no pause/resume, no download, no wrap toggle, no "jump to latest" visible.

## States and variants
- Live tail of the Agent source — SEEN.
- Source menu open — SEEN.
- Empty source (e.g. no errors), host offline, permission denied, loading — INFERRED.
- Paused (user scrolled up) — INFERRED; no indicator seen.
- Timestamps are UTC ("Z"); the OS clock in the same photo is local UTC+4. The modal does not say "UTC" — SEEN as a gap.

## Interactions
- "View logs" on a Versions-tab row opens it (191829 pointer on "View logs").
- Source select swaps the stream.
- Close via ✕; Esc and click-outside not visible.
- "live": new lines append at the bottom (last line 15:17:31Z ≈ the 7:18 PM clock).

## Data it needs
- Today the agent writes only to stdout/stderr: the launcher spawns it with `stdio: 'inherit'` (`backend/src/agent/agent-launcher.ts:111`) and nothing in `backend/src/agent/` writes a log file. **There is nothing on the host to tail.**
- Required, agent side: an in-memory ring buffer per source (agent, launcher/update, Appium per device, errors) capped by lines and bytes, plus optionally a rotated file. Appium output already passes through the process supervisor (`backend/src/common/process-supervisor.ts`), which is the place to tee it.
- Transport: the agent has no inbound port; the hub cannot pull. Options: (a) a "log request" job the agent picks up on its poll and answers with the last N lines, then streams for a bounded time; (b) the agent pushes into a hub-side capped buffer only while a viewer is subscribed. (a) fits our existing job-poll design (`device-jobs`, `claimNextJob` at `backend/src/modules/device-jobs/device-jobs.service.ts:109`).
- Masking: we have a redactor for run logs (`createRedactor`, `backend/src/modules/execution/run-environment.ts:160-172`) — reuse the idea for agent lines: known secrets (agent token, hub JWTs, configured secret env), plus patterns.

## Safe design (the core of this component)
1. **Authorisation**: admin only to start (logs reveal internal addresses, machine ids, paths, possibly user names). Our roles are `admin` and `operator` (`requireRole('operator','admin')` × 24, `requireRole('admin')` × 9 in `backend/src/`); reads elsewhere are public — this must **not** be public.
2. **Masking before leaving the host**: redact the agent token, `Authorization:` headers, JWT-shaped strings (`eyJ…\.…\.…`), URL credentials (`//user:pass@`), `token=`/`key=`/`secret=` query params, and every value from the configured secret env. Mask on the agent *and* again on the hub (defence in depth); never log the unmasked line anywhere on the hub.
3. **Caps**: last 500 lines, max 256 KB per response, max line length 2 KB (truncate with "…[truncated]"). Live follow ends after 10 minutes or when the modal closes; the user can resume.
4. **Rate**: one live session per host per user; at most N concurrent per hub. Lines batched (e.g. every 500 ms) rather than one WS message per line.
5. **Read-only**: no command input in this view, ever. Source is a fixed enum validated with zod — never a path from the request (same rule as the tarball route, `agent-releases.ts`: "served by name from the manifest, never by a path").
6. **Audit**: "<user> viewed <source> logs on <host>" in activity.
7. **Rendering**: text only, no HTML; strip ANSI escapes or convert to a safe span set; virtualise the list (frontend guideline in `frontend/CLAUDE.md`).

## Copy
- Header: "Agent logs · <host>" + "last 500 lines · following" / "paused — 37 new lines" (button "Jump to latest").
- Time zone stated: "times in UTC" toggle to local.
- Empty: "No lines in this source yet." Offline: "This host is offline; showing the last lines it sent at 14:02." (only if cached) or "Host offline — logs unavailable."
- Masked token shown as "•••• (masked)".

## Our status
**Missing.** Accountability row: "Agent logs readable from the hub, live tail, per source … 'G' — Not built: logs stay on the host. Needs a capped, read-only log job with token masking; plan 11.2" (`docs/accountability-2026-11.html:395`). Our own rollout panel points users at a log they cannot reach: "its agent log says which" (`frontend/src/features/hosts/components/AgentReleasesPanel.tsx`, note under the table). Run logs already have masking and a viewer (execution module) to borrow from.

## Research
- Masking in CI logs: GitHub Actions masks registered secrets and values added with `::add-mask::` (https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/workflow-commands-for-github-actions#masking-a-value-in-a-log); it notes masking is best-effort for transformed values — so prefer not logging secrets at all and treat masking as the second line.
- OWASP Logging Cheat Sheet — what never to log (tokens, session ids, passwords) and protect log access (https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).
- Live tail UX: pause on scroll-up with a "jump to latest" control (common to GitHub Actions, Grafana Loki live tail https://grafana.com/docs/grafana/latest/explore/logs-integration/).
- Accessibility: modal per APG Dialog (focus trapped, Esc closes, focus returns to "View logs") — https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/. Log region `role="log"` (implicit `aria-live="polite"`) — but a fast tail floods screen readers; set `aria-live="off"` while following and announce only "N new lines" every few seconds (WCAG 2.2 SC 2.2.2 Pause, Stop, Hide — auto-updating content needs a pause, https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html).

## Realistic build plan
1. Agent — ring buffers per source (agent, update/launcher, appium, errors) with line/byte caps; tee console output and supervisor output into them; mask on write. **M**. Risk: `console` is the agent's interface (`backend/CLAUDE.md`); wrap rather than replace.
2. Agent — launcher: capture the child's stdout/stderr (switch `stdio: 'inherit'` to pipe + forward) so update/rollback lines are kept. **S**. Risk: losing output if the launcher dies; keep forwarding to its own stdout.
3. BE — `POST /api/hosts/:machineId/logs` (admin) creates a log request; agent picks it up on its poll and uploads the masked snapshot; follow mode keeps a short-lived session pushed to the viewer over WS. **L**. Dep: 1. Risk: poll latency (first lines arrive after one poll interval — say so in the UI).
4. BE — hub-side second-pass masking + caps + audit event. **S**.
5. FE — `AgentLogsDialog`: source select, follow/pause, jump to latest, UTC/local toggle, copy, virtualised list, states (loading, empty, offline, denied). **M**. Dep: Dialog primitive.
6. Tests: masking (token, JWT, URL creds, configured secrets, overlapping secrets — reuse the longest-first rule), caps (line and byte), source enum rejects a path, non-admin gets 403. **M**.

## Acceptance checks
- A non-admin cannot open logs (no button; API returns 403).
- A line containing the agent token or a JWT is shown masked; the raw value appears nowhere in hub logs or responses.
- No response exceeds 500 lines / 256 KB; a 10 KB line is truncated.
- Follow mode stops by itself after 10 minutes; scrolling up pauses and shows "N new lines".
- Esc closes the dialog and focus returns to the button that opened it.
- Times show their zone.
