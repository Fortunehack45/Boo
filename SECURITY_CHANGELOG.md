# Boo Platform Security Hardening Changelog

**Date:** 2026-12-10  
**Scope:** Full-Stack Defense-in-Depth (`server/`, `client/`, `admin/`, `developer-portal/`, `client/android/`, `vercel.json`, Live Supabase `uprkyhbwxtatbzmfxkkp`)  
**Status:** Verified Locally, Migrated on Live Supabase (`0 WARN / 0 ERROR` security advisor lints), and Committed ([`a058619`](https://github.com/Fortunehack45/OS/commit/a058619))

---

## Executive Summary

Every externally reachable surface across Boo Web PWA, Boo Android (`ng.boo.app`), the Express 5 API, the Developer Portal & OAuth 2.0 platform, the Staff Admin Console & Control Plane, and the live Supabase PostgreSQL database was hardened against modern web, API, mobile, and infrastructure attack classes without breaking existing UI/UX, light/dark modes, or Android Keystore session behavior.

---

## Vulnerability Classes Eliminated & Controls Added

| Category | Risk Addressed | Hardening Implemented | Key Files |
|---|---|---|---|
| **SSRF & Open Redirect** | Cloud metadata (`169.254.169.254`), loopback (`127.0.0.1`, `::1`, `localhost`), RFC1918/internal DNS pivots, redirect chasing, `javascript:`/`data:`/`file:` URIs | `validateOutboundUrl` (scheme/port allowlist, IPv4/IPv6/CGNAT/NAT64/Teredo/DNS lookup checks, `redirect: 'error'`); `validateSafeBrowserUrl`; enforced on developer apps (`websiteUrl`, `redirectUris`, `webhookUrl`), AI agents (`apiBaseUrl`, `webhookUrl`, website snapshots, remote media), `/api/link-preview`, `/api/link-reader`, `/api/og/*`, and OAuth authorize UI | [`server/utils/urlSecurity.js`](./server/utils/urlSecurity.js), [`server/routes/developer.js`](./server/routes/developer.js), [`server/services/aiAgentService.js`](./server/services/aiAgentService.js), [`server/routes/social.js`](./server/routes/social.js), [`client/src/components/OAuthAuthorizeView.tsx`](./client/src/components/OAuthAuthorizeView.tsx) |
| **OAuth 2.0 & Token Security** | Authorization code/refresh replay races, timing leaks, scope escalation, unvalidated redirects | Atomic `UPDATE ... WHERE used_at IS NULL` & `revoked_at IS NULL`, constant-time `timingSafeStringEqual` for PKCE `code_challenge` & `client_secret_hash`, strict `ALLOWED_OAUTH_SCOPES` subset enforcement | [`server/routes/developer.js`](./server/routes/developer.js), [`server/utils/urlSecurity.js`](./server/utils/urlSecurity.js) |
| **Media XSS, Paywall Bypass & Deleted Media Leaks** | Stored XSS via inline SVG (`image/svg+xml`), unauthorized direct `/api/media/post/*` access on `subscribers_only` posts, stale media access after post deletion | Strict raster/video/audio `SAFE_MEDIA_MIME_SET` (SVG blocked everywhere including `/api/emojis`), `X-Content-Type-Options: nosniff`, sandbox `Content-Security-Policy`, HMAC-signed `?exp=&sig=` capability URLs + viewer JWT `payload.sub` subscription/author check, immediate `404` when `is_deleted = 1` | [`server/utils/urlSecurity.js`](./server/utils/urlSecurity.js), [`server/routes/social.js`](./server/routes/social.js), [`server/routes/community_group.js`](./server/routes/community_group.js) |
| **Financial & Escrow Races** | Double-spend / double-release TOCTOU races on escrow settle, negative/float edge arithmetic, brute-force safety/wallet PIN guessing | Atomic conditional SQL state transitions (`UPDATE escrow_payments SET status = 'RELEASED' ... WHERE status IN ('HELD', 'DELIVERED')`) BEFORE wallet credit, ANSI `CASE` SQL clamping, `sensitiveLimiter` on escrow/transfer/withdraw/PIN/SOS/checkout endpoints + `SAFETY_PIN_FAILED` telemetry | [`server/routes/social.js`](./server/routes/social.js), [`server/app.js`](./server/app.js) |
| **DM Confidentiality at Rest** | Plaintext DM storage inside `messages.body` | AES-256-GCM encryption at rest (`enc:v1:<iv>:<tag>:<ciphertext>`) across send/edit/share, transparent authenticated participant decryption on thread/list reads, redacted audit telemetry | [`server/routes/social.js`](./server/routes/social.js), [`server/utils/crypto.js`](./server/utils/crypto.js) |
| **XSS & Header / Origin / SSR Spoofing** | Script breakout in SSR HTML/OG meta tags (`</script>`, attributes), spoofed `X-Forwarded-Host` / `X-Forwarded-For`, cacheable private API responses, browser framing/MIB sniffing | `escapeScriptJson`, `sanitizePublicOrigin` allowlist, Express `trust proxy` aligned to edge proxy headers (`x-vercel-forwarded-for`, `cf-connecting-ip`, `true-client-ip`), global `Cache-Control: no-store, no-cache, must-revalidate, private` on sensitive endpoints, strict Vercel CSP + `X-Frame-Options` + HSTS + `Permissions-Policy` | [`server/app.js`](./server/app.js), [`server/services/securityLogger.js`](./server/services/securityLogger.js), [`server/routes/social.js`](./server/routes/social.js), [`server/routes/community_group.js`](./server/routes/community_group.js), [`vercel.json`](./vercel.json), [`admin/vercel.json`](./admin/vercel.json), [`developer-portal/vercel.json`](./developer-portal/vercel.json) |
| **Admin Console & Control Plane RBAC** | Non-owner admin privilege escalation, stale sessions after demotion/deletion, URL query-string DM passphrases leaking into logs, prototype pollution, timing attacks on cron secret | Owner-only (`ADMIN_EMAILS`) gate on granting/revoking `role = 'admin'`, self-demotion block, immediate `revokeAllUserSessions` + OAuth revocation on role change/delete, blocked `?passphrase=`/`?decryptKey=` query params (`400`) in favor of `X-Boo-Audit-Passphrase` + `ADMIN_DM_DECRYPT_AUDIT` log, hashed admin IP audit, `Object.create(null)` + `/^[a-zA-Z0-9_-]{1,64}$/` blocking `__proto__` on experiment tracking, `timingSafeStringEqual` for `CRON_SECRET`, login scrypt dummy hash timing equalization | [`server/routes/admin.js`](./server/routes/admin.js), [`server/routes/control.js`](./server/routes/control.js), [`server/app.js`](./server/app.js) |
| **SPA Token & Snapshot Hygiene** | Persistent `localStorage` tokens & PII caches exposed to XSS in Admin Console & Developer Portal | In-memory-only access tokens, automatic `HttpOnly` refresh-cookie session restore (`restoreAdminSession`, `restoreDevSession`), server cookie revocation on logout (`adminLogout`, `devLogout`), `sessionStorage`-scoped non-PII overview snapshots, automatic scrubbing of legacy `boo_admin_*` / `boo_dev_*` keys from `localStorage` (preserving theme), `X-Boo-Audit-Passphrase` header in Admin UI | [`admin/src/api.ts`](./admin/src/api.ts), [`admin/src/App.tsx`](./admin/src/App.tsx), [`developer-portal/src/api.ts`](./developer-portal/src/api.ts), [`developer-portal/src/App.tsx`](./developer-portal/src/App.tsx) |
| **Android Capacitor Surface** | Arbitrary external origin navigation inside Capacitor WebView | Restricted `server.allowNavigation` allowlist (`boo.ng`, `*.boo.ng`, Vercel backend) | [`client/capacitor.config.ts`](./client/capacitor.config.ts) |
| **Supabase PostgreSQL Least Privilege** | Public/anon/authenticated `EXECUTE` permission on `SECURITY DEFINER` function `public.rls_auto_enable()` | Revoked `EXECUTE` from `PUBLIC`, `anon`, and `authenticated` via live migration; added default-`0` AI access columns to `boo.ai_agents` | Live Supabase [`uprkyhbwxtatbzmfxkkp`](https://supabase.com/dashboard/project/uprkyhbwxtatbzmfxkkp) |

---

## Developer-Gated AI Multimodal & Account Intelligence Architecture

All deep Boo context & visual inspection capabilities default **OFF (`0` / `false`)** and are independently switchable in the Developer Portal (`developer-portal/src/App.tsx`) and enforced server-side in `server/services/aiAgentService.js` + `server/routes/developer.js`:

| Column / Flag | Default | Scope Granted When Enabled | Safety Guarantees |
|---|---|---|---|
| `allow_boo_context` | `0` (`false`) | Public feed search, recent public posts, stats, trending hashtags | Excludes `subscribers_only = 1` and `is_deleted = 1` posts |
| `allow_post_media` | `0` (`false`) | Inline image inspection (OpenAI/Grok/Groq/DeepSeek/Custom Vision, Gemini `inlineData`, Anthropic `image`) + video inspection (`gemini` inline video, `ffmpeg` keyframes when available, poster frame fallback, webhook `thread.media`) + automatic 400/422 text fallback | SSRF-validated remote media (`redirect: 'error'`), strict `SAFE_MEDIA_MIME_SET`, byte caps, media stripped completely from prompts/webhooks when OFF |
| `allow_account_profiles` | `0` (`false`) | Account bios, badges, affiliations, counts, and recent public posts (`ownPosts`) | Never includes `email`, `phone`, `dob`, credentials, or subscriber/deleted posts; `_rawDossierPosts` is non-enumerable |
| `allow_bio_websites` | `0` (`false`) | Account `website_url`, `profile_links`, bio URLs & SSRF-safe live HTML title/meta/excerpt snapshots | Validated through `validateOutboundUrl(..., { isProd, resolveDns: true })` with `redirect: 'error'` and 1.8s timeout |
| `allow_account_mentions` | `0` (`false`) | Searches posts & comments across Boo where accounts are `@mentioned`, tagged (`post_tags`), or discussed | Public posts/comments only (`subscribers_only = 0`, `is_deleted = 0`) |

---

## Verification Evidence

- **Supabase Security Advisors (`uprkyhbwxtatbzmfxkkp`):** **0 `WARN`**, **0 `ERROR`** (only intentional `INFO` `rls_enabled_no_policy` across 60 backend-only tables).
- **Server Security Suite (`NODE_ENV=production DISABLE_RATE_LIMITS=1 node --test server/test/security.test.js`):** **12/12 passed, 0 failed**.
- **Server Functional & AI Suite (`DISABLE_RATE_LIMITS=1 npm --prefix server test`):** **12/12 passed, 0 failed**.
- **Boo Engine Rust + WASM Suite (`npm run engine:test`):** All Rust workspace unit tests + **6/6** WASM cross-platform contract tests passed.
- **Frontend Builds & Android Sync:** `client` (`npm run lint && npm run build`), `admin` (`tsc --noEmit && vite build`), `developer-portal` (`tsc --noEmit && vite build`), `npx cap sync android`, and `jq empty vercel.json admin/vercel.json developer-portal/vercel.json` all exited `0`.
