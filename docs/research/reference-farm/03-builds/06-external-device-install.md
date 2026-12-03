# 06 — External device install (QR code + link)

Photos: 20261203_191909 (full), 20261203_191912 (top cropped, same content).

## Purpose
Put the build on a phone that is **not** in the farm — a developer's or tester's own handset — by scanning a QR code or opening a link, without cables or a host agent.

## Anatomy
Right third of the Download & install panel, after a thin vertical divider.
1. Section label "EXTERNAL DEVICE INSTALL" — small uppercase, letter-spaced, bold.
2. **QR code**, large (~170px), black modules on a **white square with rounded corners and a white quiet zone** — the only white block on a dark page, so it draws the eye immediately.
3. To the right of the QR, top-aligned:
   - Instruction, one line, white: "Scan to download the APK directly to a physical device." (platform-specific wording — names the Android package format).
   - **Read-only URL field**: dark input, 1px outline, monospace small text, truncated with an ellipsis at the right.
   - **"Copy" button**: small, outlined, white text, right of the field.
4. The URL visible in the field is a **direct, plain link into the organisation's internal artifact repository** (a raw-repository path). It is not a hub URL, has no visible token or expiry, and would only work for a phone on a network that can reach that repository.

## States and variants
- Android build — SEEN.
- iOS build — not visible. INFERRED: the same block cannot simply link an `.ipa`; iOS needs an `itms-services://` manifest over trusted HTTPS and a build signed for that device (ad hoc with the device registered, or enterprise). The reference may hide the block for iOS or show it and fail; unknown.
- Copy success feedback ("Copied") — not visible.
- Build not available / purged — not visible.

## Interactions
- Scan with a phone camera → browser opens the URL → APK downloads → user installs (Android requires "install unknown apps" permission for the browser).
- "Copy" copies the URL to the clipboard.
- No expiry, regenerate or "send to me" controls.

## Data it needs
- A URL a phone can reach. In the reference it is the source repository URL (in our model, `Build.artifactUrl` / `provenance.sourceUrl`, `backend/src/modules/builds/build.model.ts:42`, `:29`).
- For our design: a hub-served, signed, short-lived URL (see Research). Needs a public-reachable hub base URL in config (`HUB_PUBLIC_URL`-style env), a signing secret, and a token store or stateless HMAC.
- For iOS: a generated manifest plist (bundle id, version, title, ipa URL) — bundle id and title are not in our model.

## Copy
- One imperative line: "Scan to download the <APK|app> to a physical device."
- Add what the reference omits: "Link expires in 15 min", "Works on the same network as the hub" (if true), "Android: allow installs from your browser".
- Copy button feedback: "Copied" for ~2 s, announced via live region.

## Our status — Missing
No QR or external link anywhere: no `qrcode` dependency or usage in `frontend/src` or `backend/src` (grep for `QRCode|qrcode` returns nothing). The only artifact route is agent-token-only (`backend/src/modules/builds/builds.routes.ts:78`). Plan already says "signed, short-lived link only" (`docs/reconciliation-plan-2026-11.md` §11.3 item 11; accountability page 8 row "QR code and direct link…").

## Research
**Why not copy the reference's link:** it exposes the internal storage layout and a credential-free path to every build; anyone who photographs the screen (as happened here) holds a permanent link. OWASP lists insecure direct object references and missing access control as top risks (https://owasp.org/Top10/A01_2021-Broken_Access_Control/).

**Signed short-lived links (generic pattern):**
- Stateless HMAC: URL `GET /dl/<buildId>?exp=<unix>&sig=<hmac(secret, buildId|exp|purpose)>`; server recomputes, compares in constant time, rejects when `now > exp`. Same idea as S3 presigned URLs (https://docs.aws.amazon.com/AmazonS3/latest/userguide/ShareObjectPreSignedURL.html), nginx `secure_link` (https://nginx.org/en/docs/http/ngx_http_secure_link_module.html), and CloudFront/Cloud CDN signed URLs.
- Stateful alternative: random 128-bit token stored with `{ buildId, createdBy, expiresAt, maxUses, usedCount }`; allows revocation and single use, and an audit trail. Better for a lab tool that already has MongoDB; TTL index cleans up.
- Recommended: stateful token, 10–30 min expiry, a small use limit (Range resumes count as one use — key on token, allow retries within expiry), audit to activity log (`createdBy`, IP of fetch), Range support for flaky phone networks, `Cache-Control: no-store`.
- Never put the user's session token in the QR.

**iOS over-the-air:** Apple requires an `itms-services://?action=download-manifest&url=<https manifest>` link, a manifest `.plist`, HTTPS with a certificate the device trusts, and the `.ipa` must not be linked directly (Apple Platform Deployment, "Distribute proprietary in-house apps", https://support.apple.com/guide/deployment/depce7cefc4d/web). Ad hoc builds also need the device UDID in the provisioning profile. Realistically: Android first; iOS only when the org's builds are ad hoc/enterprise signed and the hub has a trusted HTTPS name — otherwise show "Not available for this iOS build" with the reason.

**Android:** sideloading needs the per-app "Install unknown apps" permission (https://developer.android.com/distribute/marketing-tools/alternative-distribution#unknown-sources). Serve with `Content-Type: application/vnd.android.package-archive` and a `.apk` filename, or the browser may save it as a generic file. If the stored artifact is a zip wrapping the APK (the reference's encoded id suggests `.zip` names), the hub must serve the inner APK.

**Comparable tools:** Firebase App Distribution and similar beta-distribution services email/QR an install link per tester, gated by sign-in; device clouds offer QR links tied to a session. Both bind the link to an identity and expire it.

**Accessibility:** QR codes are not usable by everyone; always show the link and Copy next to it (the reference does). Give the QR `alt` text such as "QR code for a 15-minute download link to <app> <version>". Copy button needs a visible focus ring and an announced result.

## Realistic build plan
1. **BE — download token model + route** (M): `DownloadToken { tokenHash, buildId, createdBy, expiresAt (TTL index), maxUses, uses, purpose: 'external-install' }`; `POST /builds/:id/external-link` (RBAC: operator/admin, configurable), returns `{ url, expiresAt }`; `GET /dl/:token` streams with Range, correct MIME, `no-store`. Tests: expiry, reuse, Range, wrong build, purged build (410).
2. **Config — public base URL + feature toggle** (S): `build.externalInstall.enabled`, TTL minutes; refuse to issue links when no public URL is configured (clear error).
3. **FE — QR + link block** (S/M): generate QR client-side. Needs a QR library (e.g. `qrcode`, MIT) — **ask the owner before adding the dependency** (repo rule); a QR encoder is not a 20-line job. Shows expiry countdown and "New link".
4. **BE — APK extraction from zip** (M, only if org artifacts are zipped): unwrap at validation time and store the APK path.
5. **iOS OTA** (L, later): manifest generation, bundle-id extraction, HTTPS check; hide with a reason until done.
6. **Activity** (S): `build_external_link_created` / `_used` events.

Risks: hub not reachable from phones (corporate Wi-Fi vs lab network) — the feature silently fails; detect by recording whether a link was ever fetched and say "not opened yet" in the UI.

## Acceptance checks
- The QR encodes a hub URL with a random token, never the source repository URL or the session token.
- The link stops working after its expiry (HTTP 410) and after the use limit; both are covered by tests.
- An APK downloaded via the link installs on an Android phone and its sha256 matches `Build.checksum`.
- Issuing a link is recorded in the activity log with the issuing user.
- For an iOS build without OTA support, the block states why it is unavailable instead of showing a broken QR.
- The link and Copy button are present and keyboard-operable; copying announces "Copied".
