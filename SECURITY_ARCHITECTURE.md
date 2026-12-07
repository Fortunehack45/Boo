# Boo — Security Architecture (`SECURITY_ARCHITECTURE.md`)

## 1. Trust Boundaries

```mermaid
flowchart LR
  subgraph Client["Untrusted Client (Web / Android WebView)"]
    UI["React + TS (In-Memory 15m Access Token)"]
    KS["Android Keystore EncryptedSharedPreferences (BooSecureStorage)"]
    CK["Web HttpOnly Secure Cookie (boo_rt)"]
  end

  subgraph Backend["Authoritative Security Boundary (Express 5 on Vercel)"]
    RL["Request ID + Helmet CSP + Tiered Rate Limiter"]
    AUTH["requireAuth + user_sessions Revocation Check"]
    RBAC["requireAdmin + Ownership / IDOR Guards"]
    WALLET["Atomic SQL Wallet Debits + Idempotency Keys"]
    LOC["Location Active-State + Impossible-Travel Guard"]
    LOG["Structured Security Logger (Redacted)"]
  end

  subgraph DB["Supabase Postgres (boo schema, 100% RLS Enabled)"]
    T1["user_sessions"]
    T2["wallet_idempotency_keys"]
    T3["security_events"]
    T4["users / wallets / appointments / messages"]
  end

  UI -->|Bearer 15m JWT| RL --> AUTH --> RBAC --> DB
  UI -->|Native Bridge| KS
  UI -->|POST /api/auth/refresh| CK --> AUTH
  RBAC --> WALLET --> DB
  RBAC --> LOC --> DB
  AUTH --> LOG --> T3
```

## 2. Session & Token Lifecycle
- **Access Token**: 15-minute HS256 JWT containing `{ sub, role, sid, jti, iat, exp }`. Stored strictly in JS memory — never persisted to `localStorage`, `sessionStorage`, or plaintext `SharedPreferences`.
- **Refresh Token**: 256-bit opaque token (`brt_*`), stored server-side only as `HMAC-SHA256` hash in `user_sessions`. Rotated on every `/api/auth/refresh` call.
- **Reuse Detection**: Presenting any already-rotated or revoked refresh token immediately revokes all sessions sharing the same `family_id` and records a `critical` `REFRESH_TOKEN_REUSE_DETECTED` event.

## 3. Required Production Environment Variables
- `BOO_TOKEN_SECRET` (or `AEGIS_TOKEN_SECRET`) — 32+ byte random signing secret
- `BOO_KYC_PEPPER` (or `AEGIS_KYC_PEPPER`) — 32+ byte random HMAC pepper for NIN/ID hashing
- `BOO_DM_KEY` (or `AEGIS_DM_KEY`) — 32+ byte AES-256-GCM DM encryption key
- `ADMIN_EMAILS` — comma-separated list of authorized admin emails
- `STRICT_PROD_SECRETS=1` — optional hard startup enforcement if any secret is missing
- `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` — GitHub Actions secrets for signed Android release APKs
- `GOOGLE_PLAY_INTEGRITY_CREDENTIALS_JSON`, `PLAY_INTEGRITY_PACKAGE_NAME` — optional Play Integrity verifier credentials
