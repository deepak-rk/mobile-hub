# 01 — Modal frame (mode tabs, Simple/Detailed, Full forecast, Esc)

Photos: 192306, 192312, 192356, 192405, 192417, 192419, 192421, 192424, 192427.

## Purpose
One overlay where the user re-plans a single schedule without leaving the Execution page. It holds four views of the same proposed plan (Grid, Ask, Capacity, Forecast). The proposal survives switching between them, and nothing is saved until **Apply to schedule** (footer, see 12).

## Anatomy
1. **Overlay.** A large dark-navy modal over the Execution page. The app's top nav is still visible, dimmed, above the modal's top edge. Rounded corners and a thin lighter-blue border.
2. **Title (top-left).** A white four-point sparkle icon, then "Scheduling Assistant" in bold sentence case. After it comes the schedule name in regular weight, slightly muted (in the photos it is the name of a nightly full-suite schedule).
3. **Mode tabs.** A segmented group in a rounded container with a slightly lighter fill. There are four tabs, and each has two lines:
   - Grid / "drag & fix"
   - Ask / "plain English"
   - Capacity / "agent load"
   - Forecast / "will it run?"
   The first line is bold and white. The second line is small and muted, in lower case. The selected tab has a darker filled tile (SEEN: Grid in 192306, Ask in 192417, Capacity in 192424, Forecast in 192427). The subtitle line says what each view answers, so the tabs need no tooltip.
4. **Simple | Detailed (top-right).** A two-segment toggle. "Detailed" is selected, with a solid mid-blue fill and white text. "Simple" is unselected, with an outline and white text. Simple mode is never shown in the photos.
5. **"Full forecast ↗".** An outline button with a north-east arrow, meaning it leaves the modal. It probably opens the scheduler-wide Forecast page (the scheduler toolbar has a "Forecast ↗" button too, see area 06). This is INFERRED.
6. **"Esc ✕".** An outline button that shows the keyboard shortcut as its own label.
7. **Persistent regions.** The facts header (02), the verdict banner (03), the right column (Suggestions 07, Devices 08) and the footer (12) stay on screen in every mode (SEEN in 192417 Ask, 192424 Capacity, 192427 Forecast). Only the centre panel changes.
8. **Scroll.** The modal body scrolls vertically. In 192421 and 192424 the facts header has scrolled up, and the verdict banner is cut off at the top edge. **The verdict is not sticky.** If the user scrolls, they can lose the banner the owner wants to be impossible to miss. See "Realistic build plan".

## States and variants
| State | Look | Seen? |
|---|---|---|
| Grid selected | dark tile on Grid | SEEN 192306 |
| Ask selected | dark tile on Ask, cursor on the tab | SEEN 192417 |
| Capacity selected | dark tile on Capacity | SEEN 192424 |
| Forecast selected | dark tile on Forecast | SEEN 192427 |
| Detailed | blue segment | SEEN, all photos |
| Simple | probably hides the per-device grid, leaving the verdict, day picker, all-devices lane and suggestions | INFERRED, not visible |
| Unsaved proposal | footer reads "Proposed 09:45 · 22:45" against "Saved 13:40 · 22:40" | SEEN 192356 |
| Closing with unsaved changes | no confirmation is visible | INFERRED: should ask "Discard proposed changes?" |
| Loading | not visible | INFERRED: skeleton rows; keep the verdict area showing "Checking…" |

## Interactions
- Clicking a tab swaps only the centre panel, and the proposal is kept. Keyboard: Left and Right arrows inside the tablist (APG Tabs pattern).
- Esc or "Esc ✕" closes the modal. If a proposal differs from the saved times, confirm first (INFERRED; it is safer than the reference, which does not visibly ask).
- "Full forecast ↗" navigates away. If a proposal exists, warn or open in a new tab.
- Simple/Detailed is a density preference. Remember it per user (localStorage is fine).

## Data it needs
- Schedule id and name (`schedules.name`), plus the proposal held in client state: `{ times[], devices[] }`.
- Nothing new on the backend for the frame itself.

## Copy
- Each tab has a two-line label: a verb or noun, then the question it answers ("will it run?"). Keep this pattern.
- Put the shortcut in the button label ("Esc ✕"), not only in a tooltip.

## Our status
**Missing.** We have no assistant. The only schedule UI is `frontend/src/features/schedules/components/ScheduleDialog.tsx` (129 lines): name, repeat kind and save, plus a `role="alert"` error box (lines 121-123) that shows the 409 text. The schedules page is `frontend/src/features/schedules/pages/SchedulesPage.tsx`.

## Research
- WAI-ARIA APG Dialog (Modal): focus trap, Esc closes, focus returns to the opener. https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
- APG Tabs: `role="tablist"`, arrow-key movement, `aria-selected`. https://www.w3.org/WAI/ARIA/apg/patterns/tabs/ The two-line label works as the accessible name if both spans sit inside the tab, for example "Forecast, will it run?".
- The Outlook Scheduling Assistant is the closest familiar model: a tab inside the meeting form, attendee rows against a time grid, and AutoPick for a suggested time. https://support.microsoft.com/office/use-the-scheduling-assistant-and-room-finder-for-meetings-in-outlook-2e00ac07-cef1-47c8-9b99-77372434d3fa
- Google Calendar "Find a time" shows guests' calendars side by side for one day: https://support.google.com/calendar/answer/6294878. Both tools work one day at a time with a separate "suggested times" list, as this assistant does.

## Realistic build plan
| # | Ticket | Size | Depends | Risk |
|---|---|---|---|---|
| F1 | `SchedulingAssistant` modal shell: tabs, Esc, focus trap, discard-confirm, Simple/Detailed persisted | S | design-kit Dialog | Focus trap inside a modal that holds a drag surface |
| F2 | Proposal store (zustand slice or `useReducer`): `saved`, `proposed`, `pickedDevices`, `selectedDay`, all derived values memoised | M | 13 engine | Keeping four views consistent |
| F3 | Make the verdict + facts strip sticky at the top of the scroll area, or put it in the modal header | S | 03 | Vertical space on 13" screens |
| F4 | Entry points: "Scheduling Assistant" button in the schedule editor, plus the 409 error opening the assistant pre-loaded with the clash | S | 13 (structured 409) | — |

## Acceptance checks
- Pressing Esc with no changes closes the modal and returns focus to the button that opened it.
- Pressing Esc after moving a fire asks before discarding. Cancel keeps the modal open with the proposal intact.
- Switching Grid → Forecast → Grid keeps the proposed times and the picked devices.
- Arrow keys move between tabs, and a screen reader reads each tab as "<name>, <question>, tab, n of 4".
- While the user scrolls the modal body, the verdict stays visible (or a compact copy appears).
