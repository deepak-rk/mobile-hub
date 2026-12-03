# 02 — App card (catalogue grid)

Photo: 20261203_191902 (10 cards, 4 per row; third row cut off at the bottom).

## Purpose
One card per app. Lets the user find an app, see its freshest build and how heavily it is used on the farm, and jump straight into that app's per-platform build list.

## Anatomy
Card: rounded rectangle, slightly lighter navy than the page, 1px blue-grey border, generous padding; 4 equal columns; rows of equal height within a row.

1. **App icon** (top-left, ~40px rounded square):
   - Real icon when the artifact supplies one (several cards).
   - Otherwise a **two-letter monogram** on a coloured rounded square: white uppercase letters, bold; fill colour differs per app (orange, coral-red, salmon). Letters are the first two letters of the app name.
   - One card shows a **pale cyan square with no visible letters** and one a faded white/grey glyph — looks like an icon that failed to load or a near-white icon on a light tile. Unclear; worth designing a deliberate fallback so this cannot happen.
2. **Display name** right of the icon: bold, white, title-ish case as the app spells it.
3. **Short identifier** under the name: smaller, lighter, monospace-looking (the app's internal short code/variant key). Sometimes identical to the name in a different case.
4. **Platform pills row** under the header:
   - "IOS ›" and "ANDROID ›": small rounded rectangles, uppercase, wide letter-spacing, tiny type, trailing chevron/arrow.
   - Android pill: **green fill, dark green text** in most cards.
   - iOS pill: **white/light-grey outline style, grey text** — or very faded (barely legible) on some cards.
   - Cards with only one platform show only one pill (e.g. an iOS-only app shows only "IOS ›", an Android-only app only "ANDROID ›").
   - Interpretation (INFERRED): green = the platform whose build is shown in the facts below / the latest-built platform; outline = present but secondary. Prior notes said "greyed when absent"; the photo shows absent platforms are simply **not rendered**, and the faded pill is a present-but-not-featured platform. Mark as uncertain.
5. **Facts grid**, 2 × 2, label above value:
   - "Latest" → version in bold monospace (e.g. `26.12.0`).
   - "Build" → `#<number>` in bold monospace.
   - "Uploaded" → relative time, bold ("15h ago", "1d ago", "10d ago").
   - "Builds" → "<count> · <size> MB", bold, size again unscaled MB (e.g. 47503.7 MB).
   - Labels are regular weight, white-ish; values bolder. Left column left-aligned; right column starts mid-card.
6. **Usage badges** (bottom-left, only when non-zero):
   - "↓ N downloaded": small pill, **teal/green fill**, white/dark text, down-arrow glyph.
   - "✓ N installed": small pill, **yellow fill**, dark text, check glyph.
   - One card shows "✓ 30 installed" as a **white/grey outlined** pill instead of yellow — an unexplained variant (possibly a hover/focus state, possibly "installed but not on the latest build"). Not resolvable from the photo.
   - Cards with nothing downloaded/installed show no badge row at all (no "0 installed" pill) — the card is simply shorter in content.
7. A mouse cursor hovers over one card's "Builds" value in the photo; no visible hover change on the card.

Ordering: not alphabetical and not strictly by upload time (15h, 1d, 17h, 16h / 13h, 12h, 10d, 7d …). Possibly config order. Unknown.

## States and variants
- With real icon vs monogram — SEEN (191902).
- Two platforms vs one platform — SEEN.
- Badges present vs absent — SEEN.
- Installed badge yellow vs outlined — SEEN, meaning unknown.
- Platform pill featured (green) vs secondary (outline/faded) — SEEN.
- Hover/focus — not visible; INFERRED the whole card or the pills are links.
- App with builds still downloading, or latest build corrupt — not visible. Our model has these (`status: 'downloading' | 'validating' | 'corrupt'`); the reference card has no status at all.
- Empty catalogue — not visible.

## Interactions
- Each platform pill is a link to `/builds/<platform>/<app>` (the URL pattern seen in 191905). The arrow glyph is the affordance.
- Whether clicking the card body navigates is not visible.
- No live update visible; "Uploaded 15h ago" implies periodic refresh or render-time relative formatting.

## Data it needs
| Field | Ours |
|---|---|
| App display name, short code | `Build.project` only (`build.model.ts:33`). No display name or short code; project config may have one — check `mobilehub.project.yaml` schema. |
| Icon | Missing. Could be extracted from the APK/IPA at fetch time (aapt/`bundletool dump`, `Info.plist` + asset catalog) — non-trivial. |
| Latest version / build number | `version`; `provenance.buildNumber` (`build.model.ts:23-30`), usually null except webhook provider. |
| Uploaded | `provenance.sourceTimestamp` (when source reports it), else `createdAt`. |
| Build count + size | count rows; sum `sizeBytes`. |
| Downloaded count | count of `status === 'ready'`. |
| Installed count | `GET /device-installs/projects/:project/installed-counts` exists (`frontend/src/features/builds/api/builds.api.ts` `useInstalledCounts`) but returns per-build counts for one project; a catalogue-wide total needs an aggregate endpoint. |
| Variant | `Build.variant` (`build.model.ts:40`). |

## Copy
- Facts labels are single words: Latest, Build, Uploaded, Builds.
- Badges: "<arrow> N downloaded", "<check> N installed" — verb in past tense, no "devices".
- Do not render zero badges.

## Our status — Partial
`frontend/src/features/builds/components/ProjectCatalog.tsx:113-157`: one card per project, name as a button, status badge of the latest build, a meta line per platform ("Latest <ver> · N builds"), footer "N builds · N on disk · N purged" and "Last build <relative>". Missing: icon/monogram, per-platform links (the name sets `?project=`), build number, size, downloaded/installed badges.

## Research
- Monogram avatars: derive colour deterministically from the name hash and check contrast of white text on each fill (WCAG 1.4.3, 4.5:1 for the small letters, https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum). Several of the observed fills (salmon, pale cyan) would fail with white text.
- Card as a link: follow the "block link" pattern — one real `<a>` (on the title), stretched via CSS, so screen readers do not read the whole card as a link name (https://inclusive-components.design/cards/).
- Platform pills that differ only by green vs grey fail 1.4.1 if the colour carries meaning; add text ("latest") or an icon.
- Comparable: Firebase App Distribution and App Center list apps as cards with icon, latest release and release count; both extract the icon from the binary.

## Realistic build plan
1. **FE — monogram fallback** (S): deterministic palette from project name; contrast-checked fills only.
2. **FE — per-platform links** (S): pills route to the build list for that platform (needs 03's route). Dep: 03 routing.
3. **FE — facts grid** (S): Latest, Build (from `provenance.buildNumber`, dash when null), Uploaded (`sourceTimestamp ?? createdAt`), Builds (count · scaled size).
4. **BE — catalogue summary endpoint** (M): `GET /builds/summary` aggregating per project+platform: count, bytes, ready count, latest build, installed-device total (join `InstallRun`/installed state). Avoids shipping every `Build` row to the browser — `GET /builds` returns the full list today (`builds.routes.ts:41-44`), which will not scale to hundreds of builds.
5. **BE/agent — icon extraction** (L, optional): parse the APK manifest/IPA plist at fetch time, store a small PNG. Risk: tooling dependency per platform; keep behind the monogram fallback. Ask before adding a dependency (repo rule).
6. **Tests**: summary aggregation test with purged/corrupt rows; RTL snapshot of card with and without badges.

Risk: the "one app per deployment" decision makes this grid usually one card; keep the card, but consider showing variants (brands) as the second level instead.

## Acceptance checks
- A project with no icon shows a two-letter monogram whose text passes 4.5:1 contrast.
- Each platform present has its own link, reachable by Tab, named "<App> <Platform> builds".
- Zero downloaded/installed counts render no badge; non-zero render with icon + text.
- A project whose newest build is `corrupt` or `downloading` says so on the card (an improvement over the reference).
- Card data comes from one summary request, not the full build list.
