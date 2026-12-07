# Boo — Comprehensive Application Security Audit (`SECURITY_AUDIT.md`)

**Audit Date:** 2026-12-07  
**Application:** Boo (`ng.boo.app` — React 19 / TypeScript / Vite 8 / Capacitor 9 Android / Express 5 / SQLite + Supabase Postgres `boo` schema / Standalone Admin Console)  
**Scope:** Full-stack discovery across `client/`, `server/`, `admin/`, `client/android/`, `.github/workflows/`, and live database schema prior to security hardening.

---

## 1. Executive Summary

Prior to hardening, Boo's core product architecture is well-structured, with server-side `scrypt` password/PIN hashing, AES-256-GCM DM encryption, privacy-minimized KYC document hashing (`HMAC-SHA256`), and Zod schema validation on several routes. However, **ten concrete high-impact vulnerabilities** were confirmed in the source code and release pipeline:

- **4 Critical** (plaintext token storage across 3 layers, hardcoded dev secret fallbacks & 90-day non-revocable JWTs, production KYC self-approval backdoors, and unverified wallet self-minting + non-atomic TOCTOU balance debits)
- **3 High** (production GPS simulation & non-expiring tracking links, zero rate limiting & 110MB global JSON body limit, and debug-signed/unminified Android release pipeline with `allowBackup="true"`)
- **3 Medium** (hardcoded admin email fallback in source, unhardened Vite production bundle config, and missing automated security regression tests)

---

## 2. Detailed Vulnerability Inventory

### SEC-01 — Plaintext Authentication Token Persistence Across 3 Storage Layers
- **Severity:** Critical
- **Locations:**
  - `client/src/api.ts:672-775` (`aegis_ng_token`, `boo_saved_accounts` in `localStorage` and Capacitor `Preferences`)
  - `client/android/app/src/main/java/ng/boo/app/MainActivity.java:233-260` (`AndroidNotify.syncSession`)
  - `client/android/app/src/main/java/ng/boo/app/BooNotificationJobService.java:76` (`SharedPreferences` `boo_notify_prefs`)
- **Risk & Exploitation:** Any XSS on web, rooted device access, ADB backup (`allowBackup="true"`), or malware with file access can extract reusable bearer tokens for the active user **and every saved account** in `boo_saved_accounts`.
- **Remediation:** Move access tokens to JS memory only (15-min TTL). On Android, store refresh tokens and per-account credentials in **Android Keystore-backed `EncryptedSharedPreferences`** (`BooSecureStorage`) and route `BooNotificationJobService` through the same encrypted store. On Web, use `HttpOnly; Secure` rotating refresh cookies. Implement one-time legacy migration and scrub plaintext keys.

### SEC-02 — Hardcoded Secret Fallbacks & 90-Day Non-Revocable Stateless JWTs
- **Severity:** Critical
- **Locations:** `server/utils/crypto.js:3-4,30,78`, `server/middleware/auth.js:44-48`
- **Risk & Exploitation:** If `AEGIS_TOKEN_SECRET`, `AEGIS_KYC_PEPPER`, or `AEGIS_DM_KEY` is omitted in production, attackers can forge arbitrary admin JWTs using the public repo default string. Furthermore, 90-day stateless JWTs cannot be revoked on logout, theft, or password change.
- **Remediation:** Fail fast on startup in production if required secrets are missing or match dev defaults. Issue 15-minute JWT access tokens bound to a `user_sessions` row (`sid`, `jti`), backed by opaque 256-bit rotating refresh tokens with reuse detection, server-side logout/logout-all revocation, and automatic session invalidation on password change.

### SEC-03 — Production KYC Self-Approval Backdoors
- **Severity:** Critical
- **Locations:** `server/app.js:304-370`, `client/src/components/KycPanel.tsx:26,40,56,148`
- **Risk & Exploitation:** Any authenticated user can send `{"sandboxAutoApprove": true}` to `POST /api/kyc/submit` or call `POST /api/kyc/sandbox-approve` in production to immediately grant themselves `kyc_status = 'VERIFIED'`.
- **Remediation:** Reject `sandboxAutoApprove` and return `403` on `/api/kyc/sandbox-approve` in production (gated strictly behind `ALLOW_KYC_SANDBOX=true` in non-production). Log production manipulation attempts as `KYC_MANIPULATION_ATTEMPT`. Strip sandbox UI controls from production bundles via `import.meta.env.DEV`.

### SEC-04 — Wallet Self-Minting, Non-Atomic Debits (TOCTOU) & Missing Idempotency
- **Severity:** Critical
- **Locations:** `server/routes/social.js:3558-3644, 3909`
- **Risk & Exploitation:**
  1. `POST /api/wallet/deposit` credits up to ₦10,000,000 directly into `available_balance_ngn` with zero payment provider verification.
  2. `POST /api/wallet/release-pending` lets any user self-release pending escrow without payer confirmation.
  3. `POST /api/wallet/withdraw` and `POST /api/wallet/transfer` check balance in a `SELECT` and deduct in a separate `UPDATE` — concurrent requests can double-spend the same balance.
  4. No `Idempotency-Key` deduplication against retries/replays.
- **Remediation:** Gate self-deposit and self-release behind `ALLOW_SANDBOX_WALLET=true` in non-production. Use atomic conditional SQL debits (`WHERE user_id = ? AND available_balance_ngn >= ?`) verifying `changes === 1`. Enforce `Idempotency-Key` deduplication backed by `wallet_idempotency_keys`.

### SEC-05 — Production GPS Simulation & Non-Expiring Live Tracking Links
- **Severity:** High
- **Locations:** `server/app.js:591-703`, `client/src/App.tsx:1041,2579`
- **Risk & Exploitation:** Production clients ship the `Sim GPS` control and backend accepts `source: 'SIMULATED'` without verifying appointment state or detecting impossible jumps. `GET /api/track/:shareToken` continues serving precise GPS history even after checkout or cancellation.
- **Remediation:** Tree-shake `Sim GPS` out of production bundles (`import.meta.env.DEV`). Reject `source: 'SIMULATED'` in production (`403`), require active appointment status (`CHECKED_IN`/`OVERDUE`/`SOS_ACTIVE`), detect impossible travel jumps (>300 km/h) with `integrity_status` telemetry, and expire `/api/track/:shareToken` (`410 Gone`) after checkout/cancellation.

### SEC-06 — Debug-Signed / Unminified Android Releases & WebView Exposure
- **Severity:** High
- **Locations:** `.github/workflows/android-apk.yml:49-68`, `client/android/app/build.gradle:31-35`, `AndroidManifest.xml:5`, `MainActivity.java:287-301`
- **Risk & Exploitation:** GitHub Actions published `app-debug.apk` (`debuggable=true`, `minifyEnabled false`, WebView remote debugging enabled). `android:allowBackup="true"` allows ADB extraction of app data. No `network_security_config.xml` restricts cleartext traffic.
- **Remediation:** Enable R8 shrinking/obfuscation (`minifyEnabled true`, `shrinkResources true`) with targeted ProGuard keep rules; set `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, and `network_security_config.xml`; enforce `WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)`; add env-driven release signing in Gradle & CI; restrict Capacitor `allowNavigation`.

### SEC-07 — Missing Rate Limiting, Oversized Global JSON Limit & Disabled CSP
- **Severity:** High
- **Locations:** `server/app.js:61-95`
- **Risk & Exploitation:** Unlimited brute-force on `/api/auth/login`, enumeration on `/api/track/:shareToken`, abuse on KYC/wallet/location endpoints, memory exhaustion via global `110mb` JSON parser on non-upload routes, and raw `dbError` leak on `/api/health`.
- **Remediation:** Add tiered sliding-window rate limiting (strict on auth/KYC/wallet, moderate on tracking/location/messaging, non-blocking anomaly monitoring on SOS). Tighten global JSON limit to `2mb` (keeping larger limit only on media upload routes). Configure Helmet CSP and sanitize `/api/health`.

### SEC-08 — Hardcoded Admin Email Fallback & Unmonitored Admin 403s
- **Severity:** Medium
- **Locations:** `server/routes/admin.js:4-21`
- **Risk & Exploitation:** Source code unconditionally appends a personal email to `adminEmails` regardless of environment config, and failed admin access attempts are not logged as security events.
- **Remediation:** Respect `ADMIN_EMAILS` env var and database `role = 'admin'` without hardcoded source fallbacks in production; log all unauthorized admin access attempts to `security_events`.

### SEC-09 — Unhardened Vite Production Bundle
- **Severity:** Medium
- **Locations:** `client/vite.config.ts`
- **Risk & Exploitation:** Production builds do not explicitly disable source maps or strip debug statements.
- **Remediation:** Explicitly set `build.sourcemap = false` and drop `debugger` / debug logging in production Vite builds.

### SEC-10 — Baseline Test Regressions & Missing Security Test Suite
- **Severity:** Medium
- **Locations:** `server/test/api.test.js:42,59`
- **Baseline:** 6/8 passing, 2 failing (stale fixtures missing required `username`). Zero dedicated tests for session rotation, reuse detection, RBAC, IDOR, KYC sandbox rejection, GPS simulation rejection, or wallet double-spend.
- **Remediation:** Fix stale fixtures in `api.test.js` and add comprehensive `server/test/security.test.js`.
