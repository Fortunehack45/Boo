# Boo — Security Hardening Changelog (`SECURITY_CHANGELOG.md`)

**Date:** 2026-12-07

## Implemented Security Changes

### 1. Authentication, Rotating Sessions & Secure Storage (`SEC-01`, `SEC-02`)
- **`server/utils/crypto.js`**: Reduced JWT access token TTL to 15 minutes (`900s`) with `jti`/`iat` claims; added opaque 256-bit refresh tokens (`brt_*`) hashed with HMAC-SHA256; added IP hashing & cookie parsing; added production secret validation (`BOO_TOKEN_SECRET`, `BOO_KYC_PEPPER`, `BOO_DM_KEY`).
- **`server/services/sessionService.js` (NEW)**: Implemented server-side session issuance, refresh-token rotation, **refresh-token reuse detection** (revokes entire token family on replay and logs `REFRESH_TOKEN_REUSE_DETECTED`), `HttpOnly; Secure; SameSite=None` refresh cookies, and single/all session revocation.
- **`server/middleware/auth.js`**: Enforced server-side `user_sessions` revocation checks on `sid`-bound access tokens; removed 90-day stateless sliding re-issuance.
- **`server/app.js`**: Added `POST /api/auth/refresh`, `POST /api/auth/migrate-session`, `POST /api/auth/logout`, `POST /api/auth/logout-all`, `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:sessionId`, and `POST /api/integrity/verify`.
- **`client/src/api.ts`, `client/src/components/AuthView.tsx`, `client/src/App.tsx`**: Eliminated `localStorage` and plaintext Capacitor `Preferences` token persistence. Access tokens now live strictly in JS memory; refresh tokens use Android Keystore (`BooSecureStorage`) on Android and `HttpOnly` cookies on Web. Added automatic `401` refresh retry and one-time legacy `aegis_ng_token` / `boo_saved_accounts` migration & scrubbing.

### 2. Backend Authorization, Rate Limiting, CSP & Logging (`SEC-07`, `SEC-08`)
- **`server/services/securityLogger.js` (NEW)**: Added structured `security_events` logger with `X-Request-Id` tracing, hashed IPs, and strict secret/PII redaction.
- **`server/middleware/rateLimit.js` (NEW)**: Added tiered sliding-window rate limiters (`auth`, `sensitive`, `tracking`, `location`) plus non-blocking `sosMonitor` so emergency SOS is never blocked.
- **`server/app.js`**: Scoped `110mb` JSON body parser strictly to media-capable paths (`2mb` global default); configured Helmet Content Security Policy; disabled `x-powered-by`; sanitized `/api/health` in production.
- **`server/routes/admin.js`**: Logged all `403` unauthorized admin attempts (`ADMIN_ACCESS_DENIED`) and restricted bootstrap fallback email when `ADMIN_EMAILS` is explicitly set.

### 3. KYC, Location & Wallet Hardening (`SEC-03`, `SEC-04`, `SEC-05`)
- **KYC (`server/app.js`, `client/src/components/KycPanel.tsx`)**: Rejected `sandboxAutoApprove: true` and `POST /api/kyc/sandbox-approve` with `403` in production (logging `KYC_MANIPULATION_ATTEMPT`); stripped sandbox controls from production JS bundles via `import.meta.env.DEV`.
- **Location (`server/app.js`, `client/src/App.tsx`)**: Stripped `Sim GPS` UI & loop from production bundles (`import.meta.env.DEV`); rejected `source: 'SIMULATED'` with `403` in production; enforced active check-in status on `/api/appointments/:id/location`; added Haversine impossible-travel jump detection (`SUSPICIOUS_JUMP`); expired `/api/track/:shareToken` (`410 Gone`) after checkout/cancellation.
- **Wallet (`server/routes/social.js`)**: Gated `/api/wallet/deposit` and `/api/wallet/release-pending` behind `ALLOW_SANDBOX_WALLET=true` in non-prod; converted `withdraw` and `transfer` to atomic conditional SQL debits (`WHERE user_id = ? AND available_balance_ngn >= ?`); added `Idempotency-Key` deduplication backed by `wallet_idempotency_keys`; rebranded refs to `BOO-*`.

### 4. Android, Capacitor & Frontend Release Hardening (`SEC-06`, `SEC-09`)
- **`BooSecureStorage.java` & `BooSecureStoragePlugin.java` (NEW)**: Android Keystore-backed `EncryptedSharedPreferences` (`androidx.security:security-crypto`) for refresh tokens, per-account credentials, and background notification auth tokens (`MainActivity.java`, `BooNotificationJobService.java`, `BooNotificationAlarmReceiver.java`, `BooNotificationActionReceiver.java`).
- **`build.gradle`, `proguard-rules.pro`, `AndroidManifest.xml`, `network_security_config.xml`, `capacitor.config.ts`, `.github/workflows/android-apk.yml`**: Enabled R8 `minifyEnabled true` & `shrinkResources true`; set `debuggable false`, `allowBackup="false"`, `usesCleartextTraffic="false"`, HTTPS-only Network Security Config, runtime `FLAG_DEBUGGABLE` WebView debugging guard, trusted `allowNavigation` origins, env-driven release signing, and hardened CI release APK workflow.
- **`client/vite.config.ts`**: Disabled production source maps (`sourcemap: false`) and verified `0` dev-only strings in `client/dist`.

### 5. Database & Supabase RLS
- Added non-destructive `user_sessions`, `wallet_idempotency_keys`, and `security_events` tables to `server/db/schema.sql`, `server/db/adapter.js`, and live Supabase Postgres (`boo` schema).
- Enabled Row-Level Security (`RLS`) on 100% of `boo.*` tables in Supabase Postgres.
