# Boo — Secure Storage Migration Guide (`SECURE_STORAGE_MIGRATION.md`)

## Overview
Previously, Boo persisted long-lived JWT tokens in plaintext across:
1. `localStorage['aegis_ng_token']`
2. `localStorage['boo_saved_accounts']` (including raw `.token` per account)
3. Capacitor `Preferences` (`SharedPreferences`)
4. Native Android `SharedPreferences` (`boo_notify_prefs` → `auth_token`)

## New Architecture
- **Short-lived Access Token (15 min)**: Held strictly in JS memory (`memoryAccessToken` in `client/src/api.ts`). Never written to disk or browser storage.
- **Android Refresh Tokens & Multi-Account Credentials**: Stored in **Android Keystore-backed `EncryptedSharedPreferences`** (`BooSecureStorage.java` + `BooSecureStoragePlugin.java`, using `MasterKey.KeyScheme.AES256_GCM`, `AES256_SIV` keys, `AES256_GCM` values). Background notification polling (`BooNotificationJobService`) reads exclusively from `BooSecureStorage`.
- **Web Refresh Tokens**: Stored in `HttpOnly; Secure; SameSite=None` cookies (`boo_rt`, scoped to `Path=/api/auth`) managed solely by the backend.
- **Saved Accounts Metadata**: `boo_saved_accounts` stores ONLY public display metadata (`id`, `username`, `display_alias`, `avatar_url`, `kyc_status`, `org_verified`, `affiliated_org`) with zero tokens.

## Automatic One-Time Legacy Migration Flow
On startup (`hydrateStoredToken()` in `client/src/api.ts`):
1. Detects legacy `aegis_ng_token` in `localStorage` or Capacitor `Preferences`.
2. Exchanges it once via `POST /api/auth/migrate-session` for a 15-minute access token + rotating refresh token (stored in Keystore on Android or `HttpOnly` cookie on Web).
3. Migrates any legacy `boo_saved_accounts[].token` entries into isolated `account_rt_<userId>` keys in Android Keystore.
4. Permanently deletes `aegis_ng_token` and scrubs all `.token` fields from `localStorage` and Capacitor `Preferences`.
5. If migration fails or the legacy token is expired, fails securely to the sign-in screen without leaving plaintext credentials behind or hanging on a loading screen.
