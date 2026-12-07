<div align="center">

# Boo

### Verified 18+ Social Community, Creator Economy & Real-World Personal Safety Platform

[![React](https://img.shields.io/badge/React-19.3-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev)
[![Capacitor](https://img.shields.io/badge/Capacitor-9.0-119EFF?style=flat-square&logo=capacitor&logoColor=white)](https://capacitorjs.com)
[![Android](https://img.shields.io/badge/Android-ng.boo.app-3DDC84?style=flat-square&logo=android&logoColor=black)](#android--native-mobile)
[![Express](https://img.shields.io/badge/Express-5.3-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![PostgreSQL](https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?style=flat-square&logo=supabase&logoColor=black)](https://supabase.com)

</div>

---

> **STRICT LEGAL WARNING & CRIMINAL LIABILITY NOTICE — ALL RIGHTS RESERVED**
>
> **UNAUTHORIZED COPYING, CLONING, FORKING, DOWNLOADING, REDISTRIBUTION, OR REUSE IS STRICTLY PROHIBITED.**
>
> This repository and all of its source code, assets, designs, database schemas, and documentation are the **exclusive, proprietary intellectual property** of the repository owner. **No license or permission of any kind** is granted to copy, clone, fork, reproduce, modify, distribute, or use any part of this repository.
>
> **ANY PERSON OR ENTITY WHO COPIES, CLONES, OR MISAPPROPRIATES THIS REPOSITORY WITHOUT EXPLICIT WRITTEN AUTHORIZATION WILL FACE SEVERE LEGAL CONSEQUENCES, INCLUDING:**
> - **Heavy criminal prosecution and severe criminal charges** (including cybercrime, unauthorized access, and intellectual property theft offenses) that can result in **imprisonment / jail time**; and
> - **Massive civil damages, statutory penalties, and monetary fines** pursued to the fullest extent of applicable law.
>
> By viewing this repository, you acknowledge that all activity is subject to enforcement and that unauthorized cloning or copying will be met with immediate legal and criminal action.

---

## Overview

**Boo** is a full-stack, mobile-first Progressive Web App (PWA) and native **Android (`ng.boo.app`)** social and personal-safety platform engineered for verified adults (18+). It combines a rich real-time social community, private messaging, creator monetization with anti-scam escrow, live real-world meetup safety check-ins, emergency SOS escalation, and a standalone Admin Control Plane—all hardened for production security and privacy.

---

## Core Platform Capabilities

### 1. Social Community, Media & In-App Browser
- **Feeds & Engagement**: Personalized **For You** and **Following** feeds, threaded replies, quote posts, reposts, collabs, private bookmarks, user `@mentions`, `#hashtags`, multi-media uploads, drafts, and scheduled posts.
- **Cashtags & Live Market Charts**: Inline `$TICKER` cashtags with compact pills and interactive square chart cards that can be attached directly to posts and viewed in search.
- **Rich Link Previews & X-Style In-App Browser**: Automatic OpenGraph link preview cards (hiding raw URL clutter across posts, DMs, and group chats) paired with a 3-state draggable in-app browser (`collapsed` ↔ `peek` ↔ `full`) and an SSRF-safe **Reader / One-Page PDF** article mode.
- **Multi-Modal Authenticity Guard**: SynthID / AI-generated media screening (image, video, audio) and face-required profile photo verification.

### 2. Messaging & Real-Time Notifications
- **Encrypted Direct Messages & Group Chats**: Private 1-on-1 DMs and group conversations with unread badges (`99+` cap), read receipts, media sharing, and embedded link previews.
- **Native Android Background Notifications**: Background polling via `JobScheduler` / `AlarmManager` with quick-action notification receivers backed by Android Keystore-encrypted session storage.

### 3. Identity & Age Verification (18+ KYC — NDPA 2023)
- **Strict 18+ Enforcement**: Server-side age verification enforced on registration.
- **Pseudonymous Profiles**: Public handles and display names protect users' legal identities.
- **Privacy-Minimized ID Verification**: Supports `NIN`, `International Passport`, `Driver's License`, and `Voter's Card` with salted HMAC-SHA256 hashing—**raw ID numbers are never stored in plaintext**. Adapter-ready for Nigerian KYC providers (Prembly, Smile ID, Youverify).
- **Phase 2 Health Pass Schema**: `accredited_labs` and `health_passes` tables are provisioned for zero-disclosure sexual-health verification with MLSCN-accredited labs (storing only `VALID/EXPIRED` pass status and verification date—never raw lab results).

### 4. Real-World Meetup Safety, GPS Tracking & Emergency SOS
- **Appointments & Safety Check-In**: Verified appointment booking with private venue notes shared only with trusted contacts during active check-ins.
- **Live Safety Link (`/track/:shareToken`)**: Auto-refreshing public tracking page for trusted contacts with live GPS breadcrumbs, Google Maps deep link, and SOS status (automatically expires with `410 Gone` after checkout or cancellation).
- **Anti-Spoofing Location Integrity**: Blocks simulated GPS pings in production and flags physically impossible travel jumps via Haversine velocity checks.
- **Emergency SOS & Duress Protection**:
  - Up to 5 trusted emergency contacts (`+234`) with SMS (Termii) and WhatsApp (Meta Cloud API) dispatch adapters.
  - **Hold-to-Trigger SOS** (1.5s press prevents accidental alerts) and **Silent SOS**.
  - **Silent Duress PIN**: Entering the Duress PIN during checkout displays a calm "Checked Out" confirmation on screen while silently dispatching an urgent `SILENT_DURESS` alert with GPS coordinates to trusted contacts.
  - **Quick Hide (Discreet Cover)**: One-tap toggle switches the screen to a neutral weather screen.
  - **Safe PIN Stand-Down**: Resolving an active SOS requires the user's Safe PIN.

### 5. Creator Economy & Anti-Scam Escrow Wallet (NGN)
- **Two-Sided Escrow Lifecycle**: Fund, deliver, release, dispute, and refund workflows protect both creators and clients.
- **Atomic Ledger & Idempotency**: Conditional SQL balance debits prevent double-spend race conditions, backed by `Idempotency-Key` request deduplication (`wallet_idempotency_keys`) and `BOO-*` transaction references.

### 6. Standalone Admin Console & Control Plane
- Dedicated React + TypeScript Admin SPA (`admin/`) with RBAC (`ADMIN_EMAILS`), remote configuration, feature flags, kill switches, Server-Driven UI (SDUI), scheduled rollouts, ETag caching, and security event visibility.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend (Web / PWA)** | React `19.3`, TypeScript `~7.0`, Vite `8.4`, Lucide Icons (`lucide-react`), `gifenc`, `unicode-emoji-json`, Oxlint |
| **Native Mobile (Android)** | Capacitor `9.0` (`@capacitor/android`, `@capacitor/browser`, `@capacitor/preferences`), Native Java (`BooSecureStorage`, `EncryptedSharedPreferences` via Android Keystore, `JobService`), Gradle + R8 Minification |
| **Backend API** | Node.js `22.x`, Express `5.3`, Helmet `8.3`, CORS `2.8`, Zod `4.6` |
| **Database & Persistence** | Supabase PostgreSQL (`pg` `8.23` with serverless-safe pooling & 100% Row-Level Security on `boo.*`), built-in Node SQLite adapter for local development & automated tests |
| **Admin Console** | Standalone React `19.3` + TypeScript + Vite `8.4` application (`admin/`) |
| **Security & Auth** | 15-min in-memory JWTs (`jti`/`sid`), rotating refresh tokens with reuse detection (`user_sessions`), Web `HttpOnly; Secure` cookies, Android Keystore AES-256 encryption, tiered rate limiting, structured redacted `security_events` logging, Play Integrity verification hook |
| **Testing** | Node.js native test runner (`node --test`), API lifecycle suite (`api.test.js`), production security regression suite (`security.test.js`), Gradle Android unit tests |
| **CI/CD & Hosting** | Vercel Multi-Service (`vercel.json`), GitHub Actions (`.github/workflows/android-apk.yml` for hardened signed Release APKs) |

---

## Repository Structure

```text
OS/
├── client/                         # Mobile-first React + TypeScript PWA & Capacitor Android project
│   ├── src/
│   │   ├── api.ts                  # API client, in-memory token manager, auto-refresh & secure storage bridge
│   │   ├── components/             # Feed, PostDetail, BooBrowserSheet, AuthView, KycPanel, Wallet, SOS, DMs
│   │   └── lib/                    # Control Plane client & utilities
│   ├── android/                    # Native Android project (ng.boo.app)
│   │   └── app/src/main/java/ng/boo/app/
│   │       ├── MainActivity.java
│   │       ├── BooSecureStorage.java         # Android Keystore EncryptedSharedPreferences
│   │       ├── BooSecureStoragePlugin.java   # Capacitor bridge plugin
│   │       └── BooNotification*.java         # Background notification jobs & action receivers
│   ├── capacitor.config.ts
│   └── vite.config.ts
├── server/                         # Express 5 REST API & safety engine
│   ├── app.js                      # Middleware, auth, KYC, appointments, GPS, SOS, integrity routes
│   ├── routes/                     # social.js (feed, DMs, wallet, reader), admin.js (RBAC control plane)
│   ├── middleware/                 # auth.js (session revocation checks), rateLimit.js (tiered + SOS monitor)
│   ├── services/                   # sessionService.js, securityLogger.js, linkPreview.js
│   ├── db/                         # schema.sql, adapter.js, database.js (PostgreSQL + SQLite)
│   ├── utils/                      # crypto.js (JWT, opaque refresh tokens, HMAC-SHA256, cookies)
│   └── test/                       # api.test.js & security.test.js
├── admin/                          # Standalone Boo Admin Console (React + Vite)
├── .github/workflows/
│   └── android-apk.yml             # Hardened Android Release APK CI/CD workflow
├── vercel.json                     # Vercel multi-service routing & security headers
└── SECURITY_*.md                   # Security audit, architecture, changelog, test report & release guides
```

---

## Security & Production Hardening

Boo undergoes continuous security auditing and enforces defense-in-depth across web, Android, API, and database layers:

- **Zero Plaintext Token Storage**: No auth tokens in `localStorage`, Capacitor `Preferences`, or unencrypted Android `SharedPreferences`.
- **Rotating Sessions & Reuse Detection**: 15-minute access tokens + rotating refresh tokens with automatic token-family revocation on reuse.
- **Hardened Android Release Builds**: R8 code & resource shrinking (`minifyEnabled true`, `shrinkResources true`), zero `.map` files, `allowBackup="false"`, `usesCleartextTraffic="false"`, `network_security_config.xml`, and runtime `FLAG_DEBUGGABLE` WebView debugging guards.
- **Database Isolation**: 100% Row-Level Security (RLS) enabled across all `boo.*` tables in Supabase PostgreSQL.

Full engineering documentation is included in the repository:
- [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) — Vulnerability inventory and risk findings
- [`SECURITY_ARCHITECTURE.md`](./SECURITY_ARCHITECTURE.md) — Auth, session, API, and mobile security architecture
- [`SECURITY_CHANGELOG.md`](./SECURITY_CHANGELOG.md) — Detailed log of all hardening changes
- [`SECURITY_TEST_REPORT.md`](./SECURITY_TEST_REPORT.md) — Automated security verification results
- [`SECURE_STORAGE_MIGRATION.md`](./SECURE_STORAGE_MIGRATION.md) — Legacy credential migration & scrubbing design
- [`ANDROID_RELEASE_SECURITY.md`](./ANDROID_RELEASE_SECURITY.md) — Signed release APK build & R8 verification guide

---

## Getting Started

### Prerequisites
- **Node.js** `22.x` and **npm**
- **Java 21** & **Android SDK** (only required for building native Android APKs)
- **PostgreSQL / Supabase** connection string (optional locally; defaults to SQLite when `DATABASE_URL` is unset)

### 1. Start the Backend API (`http://localhost:4000`)
```bash
cd server
npm install
npm run dev
```

### 2. Start the Web / PWA Client (`http://localhost:5173`)
```bash
cd client
npm install
npm run dev
```

### 3. Start the Standalone Admin Console (`http://localhost:5174`)
```bash
cd admin
npm install
npm run dev
```

### 4. Build the Native Android Release APK
```bash
cd client
npm run build
npx cap sync android
cd android
./gradlew testDebugUnitTest assembleRelease
```

---

## Automated Testing

Run the full backend functional and production-security test suites:

```bash
cd server

# Full API lifecycle tests (registration, KYC, safety check-in, GPS, duress PIN, feed, escrow, control plane)
DISABLE_RATE_LIMITS=1 node --test test/api.test.js

# Production security regression tests (401/revocation, refresh reuse, IDOR, KYC/GPS/wallet prod blocks)
NODE_ENV=production DISABLE_RATE_LIMITS=1 node --test test/security.test.js
```

---

## Environment Variables

Configure the following variables in your hosting provider (Vercel, Render, Railway, etc.) for production deployments:

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes (Prod) | Supabase / PostgreSQL connection string (use Transaction Pooler on serverless) |
| `BOO_TOKEN_SECRET` | Yes (Prod) | 64+ char random secret for signing JWTs |
| `BOO_KYC_PEPPER` | Yes (Prod) | 64+ char random pepper for HMAC-SHA256 KYC ID hashing |
| `BOO_DM_KEY` | Yes (Prod) | Secret key for Direct Message encryption at rest |
| `ADMIN_EMAILS` | Recommended | Comma-separated list of authorized Admin Console emails |
| `CLIENT_URL` | Recommended | Public frontend origin (used for CORS and shareable links) |
| `TERMII_API_KEY` | Optional | Termii SMS gateway API key for emergency SOS alerts |
| `WHATSAPP_TOKEN` | Optional | Meta WhatsApp Cloud API token for trusted-contact alerts |
| `PLAY_INTEGRITY_PACKAGE_NAME` | Optional | Android package (`ng.boo.app`) for Play Integrity verification |

---

## Deployment

### Multi-Service Web & API (`vercel.json`)
- **`client`** (`client/`, Vite SPA) — routed on `/(.*)`
- **`server`** (`server/`, Express 5 API) — routed on `/api/(.*)`, `/p/(.*)`, `/u/(.*)`

### Android Release CI/CD
The GitHub Actions workflow [`.github/workflows/android-apk.yml`](./.github/workflows/android-apk.yml) builds the production Vite bundle, syncs Capacitor, verifies zero sourcemaps and zero dev-only strings, compiles the R8-minified Release APK, and signs it when keystore secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) are configured.

---

## Compliance & Production Readiness (Nigeria)
- **Legal Counsel**: Review platform positioning with Nigerian legal counsel under the Criminal Code Act / Penal Code and Cybercrimes Act.
- **NDPA 2023**: Complete a Data Protection Impact Assessment (DPIA) with the Nigeria Data Protection Commission (NDPC) prior to live NIN/biometric KYC or Phase 2 health-pass verification.
- **Secrets Hygiene**: Rotate all production secrets (`BOO_TOKEN_SECRET`, `BOO_KYC_PEPPER`, `BOO_DM_KEY`, keystore passwords) and never enable `ALLOW_SANDBOX_WALLET` in production.
