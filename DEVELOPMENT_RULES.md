# Boo Development Rules

## 0. Read Rules & Developer Guide First (Mandatory)
- **Before doing anything on any task, ALWAYS read [`DEVELOPMENT_RULES.md`](./DEVELOPMENT_RULES.md) and [`DEVELOPER_GUIDE.md`](./DEVELOPER_GUIDE.md) first** so every architectural decision, database convention, UI rule, and workflow constraint is followed from the start.

## 1. Mobile Status Bar & Safe-Area Insets (Mandatory)
- **No header or top bar in the web app or mobile (Capacitor Android/iOS) app may ever overlap or enter the device status bar.**
- Every full-screen page, fixed overlay (`position: fixed; inset: 0`), or sticky top header (`position: sticky; top: 0`) MUST include `var(--safe-top, 0px)` in its top padding or height calculation:
  - Example for sticky/fixed headers:
    ```css
    padding: calc(10px + var(--safe-top, 0px)) 14px 10px;
    ```
  - Or reuse `.chat-header` / `.top-bar` classes from `client/src/index.css`, which already apply `height: calc(... + var(--safe-top))` and `padding-top: var(--safe-top)`.
- Every bottom composer, action bar, or full-screen scroll container MUST also respect `var(--safe-bottom, 0px)` (`env(safe-area-inset-bottom)`).
- **No Duplicate Headers or Excess Top Spacing on Sub-Pages:** Full-screen pages and sub-pages that render their own `←` back header (such as `CreatorStudioPanel`, `DraftsPanel`, `ProfilePanel`) MUST hide the main `top-bar` in `App.tsx`, use a single compact sticky header with `var(--safe-top, 0px)`, center the page title where appropriate, and keep tight, consistent spacing (`8px–12px`) between the header and the start of page content across the main page and all sub-pages.

## 2. Styling & UI Consistency
- Boo uses custom CSS variables in `client/src/index.css` (`--bg-canvas`, `--bg-subtle`, `--border-hairline`, `--ink-primary`, `--ink-secondary`, `--ink-muted`) — **do not rely on Tailwind utility classes**, as Tailwind is not enabled in the client build.
- Respect each user's `avatar_shape` (`circle` vs `square`) when rendering `<Avatar />` across feeds, profiles, and group chats.

## 3. Affiliate Badges Everywhere (Mandatory)
- **Whenever a user profile with an approved `affiliated_org` appears anywhere in the app**, their `<AffiliateBadge org={...} />` MUST be rendered right next to their name/verification badge — including feeds, replies, Reels, Search, Share Post modal, DMs, Group Chats, Community member lists, Cashtag market sheets, Notifications, and Profile headers.
- Do not gate `<AffiliateBadge />` behind `kyc_status === 'VERIFIED'`; render it independently whenever `affiliated_org` (or `author_affiliated_org`) is present.
- Every server endpoint returning user/profile rows (such as `/api/profiles`, `/api/search`, `/api/posts`, `/api/messages`, `/api/groups`) MUST attach `org_verified`, `avatar_shape`, and `affiliated_org`.

## 4. Clean Native Design — No Glows, No Unnecessary Borders, Tonal Separation (Mandatory)
- **Never use AI-ish design patterns**: no neon glows, no colored outer glow `box-shadow`s, no decorative gradients, and no excessive 1px border boxes around every card, pill, icon, or input.
- **Prefer tonal surface color differences over border lines** to separate adjacent elements and containers — e.g. `var(--bg-subtle)` or `var(--chat-card-bg)` against `var(--bg-canvas)` in both Light Mode and Dark Mode.
- Reserve hairline dividers strictly for structural list/feed separators where needed; avoid boxing cards, chips, or modal surfaces with redundant borders.
- **No broken, incomplete, badly sized, or misaligned UI/UX components anywhere in the app**: verify spacing, alignment, overflow/truncation, touch targets, and both Light & Dark modes visually before shipping.
- Every new screen or component MUST work natively in both Light Mode and Dark Mode using Boo's CSS tokens.

## 5. GitHub Commits, Pushes & APK Workflow — Explicit Approval Only (Mandatory)
- **Do NOT commit or push changes to GitHub (`git commit`, `git push`) unless the user explicitly says to save/commit/push to GitHub.**
- Keep all completed work local, verified with lint/build/tests, and wait for the user's explicit instruction before saving to GitHub or triggering remote builds.
- **Whenever the user explicitly instructs to save/commit/push to GitHub, ALWAYS also start the Android APK workflow (`gh workflow run android-apk.yml --ref main`) so the APK build runs alongside the push.**
  - **Exception (Docs-Only Changes):** If the changes being saved only modify documentation/markdown files (e.g., `README.md`, `DEVELOPER_GUIDE.md`, `DEVELOPMENT_RULES.md`, `SECURITY_*.md`) with no changes to app/server code or Android assets, **do NOT** start the Android APK workflow.

## 6. Living Developer Documentation (Mandatory)
- **Whenever a new feature, architectural change, or major fix is implemented, ALWAYS update [`DEVELOPER_GUIDE.md`](./DEVELOPER_GUIDE.md)** (under the **Feature & Architecture Decision Log** and any affected subsystem sections) with:
  - **Commit code (hash)** — **NEVER leave `*(pending commit)*` after saving to GitHub.** Immediately after committing/pushing a feature or fix, update [`DEVELOPER_GUIDE.md`](./DEVELOPER_GUIDE.md) with the actual commit hash (and push that docs-only update without triggering the APK workflow per Rule 5),
  - **What** was implemented,
  - **Why** it was implemented (problem solved & design rationale), and
  - **How** it works (key files, endpoints, database tables, and gotchas).
- Update [`README.md`](./README.md) as well whenever top-level capabilities, workspace apps, environment variables, or setup steps change, so new developers never start with zero knowledge.



## 7. Platform Security & Zero-Trust Engineering Rules

Every feature, endpoint, UI surface, native plugin, and AI integration in Boo MUST uphold these security rules:

1. **SSRF & Outbound URL Safety (`server/utils/urlSecurity.js`):**
   - Never fetch, proxy, preview, probe, or pass user-supplied URLs to server HTTP clients or `ffmpeg` without `validateOutboundUrl(..., { isProd, allowLocalhostInTest, resolveDns: true })` and `redirect: 'error'`.
   - Block cloud metadata endpoints (`169.254.169.254`, `metadata.google.internal`, etc.), loopback (`127.0.0.0/8`, `::1`, `localhost`), RFC1918/CGNAT/link-local/NAT64 ranges, non-HTTP(S) schemes (`javascript:`, `file:`, `data:` on links), and arbitrary ports.
   - Use `validateSafeBrowserUrl` for clickable links, app redirects, and OAuth `redirect_uri` handling (`client/src/components/OAuthAuthorizeView.tsx`).
2. **OAuth 2.0 & Cryptographic Comparisons:**
   - Validate authorization codes (`used_at IS NULL`) and refresh tokens (`revoked_at IS NULL`) atomically via conditional `UPDATE` statements before issuing tokens.
   - Always use constant-time `timingSafeStringEqual` when comparing secrets, PKCE verifiers, webhook HMAC signatures, and `CRON_SECRET`.
   - Enforce `ALLOWED_OAUTH_SCOPES` and ensure requested scopes are a strict subset of the registered app's scopes.
3. **Media XSS, Paywalls & Deleted Content:**
   - Allow only `SAFE_MEDIA_MIME_SET` raster images, video, and audio; block `image/svg+xml` everywhere (posts, avatars, custom emojis, community/group media).
   - Serve binary media with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox` (plus `sanitizePublicOrigin` and `escapeScriptJson` on SSR `/p/:postId`, `/u/:username`, and `/api/og/*`).
   - Protect `subscribers_only = 1` media behind HMAC-signed `?exp=&sig=` capability tokens or authenticated viewer/author subscription checks, and return `404` immediately when `is_deleted = 1`.
4. **Escrow, Wallet & PIN Protections:**
   - Perform atomic conditional SQL state transitions (`UPDATE ... WHERE status IN (...)`) BEFORE crediting balances or writing completion ledger entries, and keep wallet math free of integer overflows/negative debits via ANSI `CASE` SQL.
   - Apply `sensitiveLimiter` / `authLimiter` and log `SAFETY_PIN_FAILED` / `AI_AGENT_TARGET_AUTH_FAILED` telemetry on security-critical routes (`/api/wallet/*`, `/api/escrow/*`, `/api/settings/pins`, `/api/checkout`, `/api/sos/:id/resolve`, `/api/developer/ai-agents`).
5. **Direct Message Confidentiality & Admin Audit Hygiene:**
   - Encrypt DM text at rest using AES-256-GCM (`encryptMessage` / `decryptMessage` in `server/utils/crypto.js`) before inserting/updating `messages.body`.
   - Never pass admin DM decryption passphrases in URL query parameters (`?passphrase=`, `?decryptKey=` must return `400`). Require `X-Boo-Audit-Passphrase` headers or `POST /api/admin/messages/audit` and record `ADMIN_DM_DECRYPT_AUDIT` security events.
6. **Admin RBAC, Session Revocation & Prototype Safety:**
   - Only designated owner admins (`ADMIN_EMAILS`) may grant or revoke `role = 'admin'`; admins cannot demote themselves.
   - Any role change or user deletion MUST immediately call `revokeAllUserSessions` and revoke active OAuth tokens (`revoked_at`) so compromised sessions terminate immediately.
   - Return `Cache-Control: no-store, no-cache, must-revalidate, private` on all sensitive endpoints (`app.js`), keep `ADMIN` / `DEV` tokens in memory only + `HttpOnly` refresh cookies, never cache PII in `localStorage` (non-PII overview only in `sessionStorage`, scrubbing legacy `localStorage` keys), use `Object.create(null)` + key allowlists against `__proto__`/`constructor`/`prototype` pollution, and keep `ADMIN` IP audit logs HMAC-hashed (`hashIp`).
7. **Deployment Headers, Capacitor & Supabase Least Privilege:**
   - Maintain strict `Content-Security-Policy`, `X-Frame-Options`, `Strict-Transport-Security`, and `Permissions-Policy` in `vercel.json`, `admin/vercel.json`, and `developer-portal/vercel.json`.
   - Keep `server.allowNavigation` in `client/capacitor.config.ts` strictly scoped to Boo origins.
   - Keep RLS enabled on all Supabase tables and revoke `PUBLIC`/`anon`/`authenticated` `EXECUTE` privileges on any `SECURITY DEFINER` database helper functions (`public.rls_auto_enable()`).
8. **Developer-Gated AI Data & Media Access (Default OFF):**
   - All deep AI data & visual access switches (`allow_post_media`, `allow_account_profiles`, `allow_bio_websites`, `allow_account_mentions`, `allow_boo_context`, `allow_user_location`) MUST be toggleable ON/OFF in the Developer Portal (`developer-portal/`), default **OFF** unless explicitly enabled (`allow_web_search`, `reply_in_posts/comments/collabs/quotes` excepted where documented), and strictly exclude private, `subscribers_only = 1`, `is_deleted = 1`, email, phone, DOB, or internal credential fields (`_rawDossierPosts` must stay non-enumerable).
