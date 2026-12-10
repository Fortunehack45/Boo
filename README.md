<div align="center">

<br />

<img src="./client/public/boo-logo.svg" alt="Boo" width="160" />

<h3>Social Media, Creator Economy, AI Ecosystem &amp; Real-World Personal Safety Platform</h3>

<p>
  <a href="#overview">Overview</a> &bull;
  <a href="#platform-architecture">Architecture</a> &bull;
  <a href="#core-capabilities">Capabilities</a> &bull;
  <a href="#getting-started">Quick Start</a> &bull;
  <a href="./DEVELOPER_GUIDE.md">Developer Guide</a> &bull;
  <a href="./boo-engine/README.md">Boo Engine (Rust)</a> &bull;
  <a href="#deployment">Deployment</a>
</p>

[![React](https://img.shields.io/badge/React-19.3-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev)
[![Rust](https://img.shields.io/badge/Rust-1.100-000000?style=flat-square&logo=rust&logoColor=white)](./boo-engine/README.md)
[![WebAssembly](https://img.shields.io/badge/WebAssembly-wasm32-654FF0?style=flat-square&logo=webassembly&logoColor=white)](./boo-engine/README.md)
[![Capacitor](https://img.shields.io/badge/Capacitor-9.0-119EFF?style=flat-square&logo=capacitor&logoColor=white)](https://capacitorjs.com)
[![Android](https://img.shields.io/badge/Android-ng.boo.app-3DDC84?style=flat-square&logo=android&logoColor=black)](#4-build-the-native-android-release-apk)
[![Express](https://img.shields.io/badge/Express-5.3-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![PostgreSQL](https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?style=flat-square&logo=supabase&logoColor=black)](https://supabase.com)

</div>

---

> [!CAUTION]
> **PROPRIETARY SOFTWARE — ALL RIGHTS RESERVED**
>
> **Unauthorized copying, cloning, forking, downloading, redistribution, or reuse is strictly prohibited.**
>
> This repository and all of its source code, assets, designs, database schemas, and documentation are the exclusive, proprietary intellectual property of the repository owner. No license or permission of any kind is granted to copy, clone, fork, reproduce, modify, distribute, or use any part of this repository without explicit written authorization. Unauthorized misappropriation will be pursued to the fullest extent of applicable criminal and civil law.

---

## Onboarding & Engineering Docs

New to the codebase? Start with **[`DEVELOPER_GUIDE.md`](./DEVELOPER_GUIDE.md)** — our comprehensive onboarding manual covering the full stack, how every subsystem was built, why architectural decisions were made, and a living changelog of every feature shipped.

---

## Overview

**Boo** is a full-stack, mobile-first Progressive Web App (PWA) and native **Android (`ng.boo.app`)** social media, AI developer ecosystem, and real-world personal-safety platform. Built as a unified monorepo, it combines:

- **Mainstream Social Network** — Algorithmic feeds, Reels, threaded comments, reposts & quote comments, Communities, Cashtags, DMs, Group Chats, and an X-style in-app browser.
- **Boo Developer Portal & AI Ecosystem** — Self-service developer console for connecting autonomous AI accounts (Gemini, Claude, DeepSeek, ChatGPT, Grok, Custom HTTP) with real-time web/news context and OAuth 2.0 ("Sign in with Boo").
- **Real-World Personal Safety** — Live GPS meetup check-ins, expiring public tracking links, anti-spoofing velocity checks, Hold-to-SOS, Silent Duress PIN, and Quick-Hide discreet mode.
- **Creator Economy & Anti-Scam Escrow** — Atomic NGN escrow wallet with idempotency keys and two-sided dispute protection.
- **Admin Console & Control Plane** — Standalone RBAC dashboard for feature flags, kill switches, Server-Driven UI (SDUI), moderation, and security auditing.

---

## Platform Architecture

The repository is organized as four decoupled applications sharing a unified Express 5 API and database layer:

| Workspace | Path | Purpose | Dev Port |
|---|---|---|---|
| **Boo Client (PWA & Android)** | [`client/`](./client) | React 19 + TypeScript mobile-first app & Capacitor 9 Android shell (`ng.boo.app`) | `5173` |
| **Backend API & Safety Engine** | [`server/`](./server) | Express 5 REST API, auth/session engine, AI agent orchestrator, escrow & safety services | `4000` |
| **Developer Portal** | [`developer-portal/`](./developer-portal) | Standalone developer console for AI Agent Connectors, OAuth 2.0 apps, API keys & logs | `5174` |
| **Admin Control Plane** | [`admin/`](./admin) | Standalone RBAC admin SPA for feature flags, SDUI, user/org management & security logs | `5174` |
| **Boo Engine (Rust Core)** | [`boo-engine/`](./boo-engine) | Shared Rust performance core compiled to WebAssembly (Web/Workers) & Android JNI (`.so`) | `—` |

---

## Core Capabilities

### 1. Social Community, Media & In-App Browser
- **Feeds & Engagement**: Personalized **For You** and **Following** feeds, threaded replies, **reposts & quote posts/comments**, collabs, polls, drafts, scheduled posts, bookmarks, `@mentions`, `#hashtags`, and custom emoji controls.
- **Reels & Media Studio**: Vertical short-form video player with scrubbing, inline comments, GIF/emoji composers, image editor, voice notes, and video studio.
- **Communities & Group Chats**: Topic communities, role-based moderation, affiliate organization badges, and real-time group messaging with reactions and typing indicators.
- **Cashtags & Market Charts**: Inline `$TICKER` cashtags with compact pills, sparkline charts, and interactive market detail sheets.
- **Rich Link Previews & In-App Browser**: Automatic OpenGraph link cards paired with a 3-state draggable in-app browser (`collapsed` ↔ `peek` ↔ `full`) and an SSRF-safe **Reader** mode.

### 2. Boo Developer Portal, AI Agents & OAuth 2.0
- **AI Account Connector**: Connect Gemini, Anthropic Claude, DeepSeek, OpenAI ChatGPT, xAI Grok, or custom webhook endpoints to Boo accounts.
- **Context-Aware Replies**: Agents receive full post, parent thread, comment-section, and quoted-post/quoted-comment context, plus live internet/news search grounding.
- **Smart Triggering & Silent Skip**: Responds to `@mentions`, direct replies, and quoted AI posts/comments with a 3-minute provider timeout; suppresses non-meaningful triggers cleanly (`[NO_REPLY]` / `[NO REPLY]` never post publicly).
- **Sign in with Boo (OAuth 2.0)**: Authorization Code flow with consent screen (`OAuthAuthorizeView`), scoped permissions, and developer API keys.

### 3. Messaging & Native Android Notifications
- **Encrypted Direct Messages & Group Chats**: 1-on-1 DMs (encrypted at rest) and group conversations with unread badges (`99+` cap), read receipts, reactions, and media sharing.
- **Native Android Background Polling**: `JobScheduler` / `AlarmManager` (`BooNotificationJobService`) with quick-action notification receivers backed by Android Keystore-encrypted session storage.

### 4. Identity Verification & Trust (KYC — NDPA 2023)
- **Privacy-Minimized Verification**: Supports `NIN`, `International Passport`, `Driver's License`, and `Voter's Card` with salted HMAC-SHA256 hashing — raw ID numbers are never stored in plaintext.
- **Trust & Organization Badges**: Verified creator badges and affiliated organization badges (`<AffiliateBadge />`) displayed consistently across all surfaces.

### 5. Real-World Meetup Safety, GPS Tracking & Emergency SOS
- **Appointments & Safety Check-In**: Verified meetup check-ins with private venue notes shared only with trusted contacts during active sessions.
- **Live Safety Link (`/track/:shareToken`)**: Auto-refreshing public tracking page with live GPS breadcrumbs, Google Maps deep link, and SOS status (expires with `410 Gone` after checkout).
- **Anti-Spoofing Location Integrity**: Blocks simulated GPS pings in production and flags impossible travel jumps via Haversine velocity checks.
- **Emergency SOS & Duress Protection**: Up to 5 trusted contacts (`+234`) via SMS (Termii) and WhatsApp (Meta Cloud API), 1.5s **Hold-to-Trigger SOS**, **Silent Duress PIN** (shows calm checkout while dispatching `SILENT_DURESS`), **Quick Hide** weather cover, and **Safe PIN** stand-down.

### 6. Creator Economy & Anti-Scam Escrow Wallet (NGN)
- **Two-Sided Escrow Lifecycle**: Fund, deliver, release, dispute, and refund workflows protect both creators and clients.
- **Atomic Ledger & Idempotency**: Conditional SQL balance debits prevent double-spend race conditions, backed by `Idempotency-Key` deduplication (`wallet_idempotency_keys`) and `BOO-*` references.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend (Web / PWA)** | React `19.3`, TypeScript `~7.0`, Vite `8.4`, Custom CSS Design Tokens (Light & Dark), Lucide Icons (`lucide-react`), `gifenc`, `unicode-emoji-json`, Oxlint |
| **Performance Engine (Rust)** | Rust `1.100.0` (`boo-engine/` Cargo workspace), WebAssembly (`wasm32-unknown-unknown` + `wasm-bindgen 0.2.130` + Web Workers), Native Android JNI (`cargo-ndk 4.1.2` + `jni 0.21`) |
| **Native Mobile (Android)** | Capacitor `9.0` (`@capacitor/android`, `@capacitor/browser`, `@capacitor/preferences`), Native Java (`BooEnginePlugin`, `BooSecureStorage`, `EncryptedSharedPreferences` via Android Keystore, `JobService`), Gradle + R8 Minification |
| **Backend API** | Node.js `22.x`, Express `5.3`, Helmet `8.3`, CORS `2.8`, Zod `4.6` |
| **Database & Persistence** | Supabase PostgreSQL (`pg` `8.23` with serverless-safe pooling & 100% Row-Level Security on `boo.*`), built-in Node SQLite adapter (`node:sqlite`) for local dev & automated tests |
| **Developer & Admin Portals** | Standalone React `19.3` + TypeScript `~7.0` + Vite `8.4` SPAs (`developer-portal/`, `admin/`) with Boo Engine WASM Workers & progressive snapshot hydration |
| **Security & Auth** | 15-min in-memory JWTs (`jti`/`sid`), rotating refresh tokens with reuse detection (`user_sessions`), `HttpOnly; Secure` cookies, Android Keystore AES-256 storage, tiered rate limiting, redacted `security_events` logging, Play Integrity hook |
| **Testing & CI/CD** | Cargo test suite, Node.js WASM cross-platform contract tests, Node.js API & security regression suites, Gradle Android unit tests, Vercel Multi-Service, GitHub Actions APK & Boo Engine CI/CD |

---

## Repository Structure

```text
OS/
├── boo-engine/                     # Shared Rust performance workspace (WASM + Android JNI)
│   ├── crates/                     # boo-core, boo-media, boo-feed, boo-search, boo-cache, boo-data
│   ├── bindings/web/               # wasm-bindgen WebAssembly bindings & contract_tests.rs
│   ├── bindings/android/           # JNI native bindings (libboo_engine_android.so)
│   ├── scripts/                    # build-wasm.sh & build-android.sh
│   ├── fixtures/, tests/, benches/ # Cross-platform contract tests & JS vs WASM benchmarks
│   └── README.md                   # Complete Boo Engine setup, ABI, and benchmark docs
├── client/                         # Mobile-first React + TypeScript PWA & Capacitor Android project
│   ├── public/                     # App icons, manifest, sw.js, and boo-logo.svg
│   ├── src/
│   │   ├── api.ts                  # API client, in-memory token manager, auto-refresh & secure storage
│   │   ├── engine/                 # Typed BooEngine router, WASM Web Worker, Capacitor JNI bridge & JS fallbacks
│   │   ├── index.css               # Custom CSS design system & safe-area tokens (no Tailwind)
│   │   ├── components/             # Feeds, PostDetail, Reels, BooBrowserSheet, Wallet, SOS, DMs, etc.
│   │   └── lib/                    # Control Plane client & utilities
│   ├── android/                    # Native Android project (ng.boo.app)
│   │   └── app/src/main/java/ng/boo/app/
│   │       ├── MainActivity.java
│   │       ├── BooEnginePlugin.java & BooEngineNative.java # Async native Rust bridge
│   │       ├── BooSecureStorage.java         # Android Keystore EncryptedSharedPreferences
│   │       ├── BooSecureStoragePlugin.java   # Capacitor bridge plugin
│   │       └── BooNotification*.java         # Background notification jobs & action receivers
│   ├── capacitor.config.ts
│   └── vite.config.ts
├── server/                         # Express 5 REST API, AI orchestrator & safety engine
│   ├── app.js                      # Core middleware, auth, KYC, appointments, GPS, SOS, integrity
│   ├── routes/                     # social.js, developer.js, admin.js, community_group.js, markets.js, drafts.js, control.js
│   ├── middleware/                 # auth.js (session revocation checks), rateLimit.js
│   ├── services/                   # aiAgentService.js, algorithm.js, sessionService.js, securityLogger.js, linkPreview.js, etc.
│   ├── db/                         # schema.sql, adapter.js, database.js (PostgreSQL + SQLite)
│   ├── utils/                      # crypto.js (JWT, opaque refresh tokens, HMAC-SHA256, cookies)
│   └── test/                       # api.test.js & security.test.js
├── developer-portal/               # Standalone Boo Developer Portal (React + Vite + WASM Worker)
├── admin/                          # Standalone Boo Admin Console (React + Vite + WASM Worker)
├── .github/workflows/
│   ├── android-apk.yml             # Hardened Android Release APK + Rust NDK/WASM CI/CD workflow
│   └── boo-engine-ci.yml           # Rust workspace, WASM contract, Web & Server CI
├── DEVELOPER_GUIDE.md              # Full onboarding guide, stack deep-dive & living feature log
├── DEVELOPMENT_RULES.md            # Mandatory UI, safe-area, design, Git & doc rules
├── SECURITY_*.md                   # Security audit, architecture, changelog, test report & release guides
├── render.yaml                     # Render unified deployment blueprint
└── vercel.json                     # Vercel multi-service routing, WASM headers & security headers
```

---

## Getting Started

### Prerequisites
- **Node.js** `22.x` and **npm**
- **Rust Toolchain `1.100.0` + `wasm-bindgen-cli` (`0.2.130`)** *(required only when modifying or rebuilding [`boo-engine/`](./boo-engine/README.md); pre-built `wasm-pkg/` artifacts are bundled in web apps)*
- **Java 21**, **Android SDK** & **Android NDK (`28.2.13676358`) + `cargo-ndk` (`4.1.2`)** *(only required for native Android `.so` & APK builds)*
- **PostgreSQL / Supabase** connection string *(optional locally — defaults to built-in SQLite when `DATABASE_URL` is unset)*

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

### 3. Start the Developer Portal or Admin Console (`http://localhost:5174`)
```bash
# Developer Portal
cd developer-portal && npm install && npm run dev

# Or Admin Console
cd admin && npm install && npm run dev
```

### 4. Build Boo Engine (WASM & Android Native `.so`) and Native Release APK
See [`boo-engine/README.md`](./boo-engine/README.md) for full Rust target setup instructions.
```bash
# Rebuild WebAssembly package for client/, admin/, and developer-portal/
./boo-engine/scripts/build-wasm.sh

# Compile arm64-v8a & armeabi-v7a shared libraries into client/android/app/src/main/jniLibs/
./boo-engine/scripts/build-android.sh

# Build web bundle, sync Capacitor Android, run Android unit tests & assemble Release APK
cd client
npm run build
npx cap sync android
cd android
./gradlew testDebugUnitTest assembleRelease
```

---

## Automated Testing

Run Boo Engine, backend API, and production-security test suites from the repo root:

```bash
# 1. Boo Engine: Rust workspace unit/contract tests + Node WASM cross-platform parity tests
npm run engine:test

# 2. Boo Engine: Comparative JS vs WASM performance benchmarks
npm run engine:bench

# 3. Backend API lifecycle + production security regression tests
cd server
DISABLE_RATE_LIMITS=1 node --test test/api.test.js
NODE_ENV=production DISABLE_RATE_LIMITS=1 node --test test/security.test.js
```

---

## Environment Variables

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

### Render Blueprint (`render.yaml` — Recommended)
Unified Node 22 Web Service (`boo-app`) that builds `client/dist` and serves both the Express 5 API (`/api/*`) and the React PWA (`/*`) from a single origin with auto-generated production secrets.

### Vercel Multi-Service (`vercel.json`)
- **`client`** (`client/`, Vite SPA) — routed on `/(.*)`, serving `.wasm` assets with `Content-Type: application/wasm` and immutable cache headers (`admin/vercel.json` and `developer-portal/vercel.json` carry matching `.wasm` headers).
- **`server`** (`server/`, Express 5 API) — routed on `/api/(.*)`, `/p/(.*)`, `/u/(.*)`

### Android Release CI/CD
[`.github/workflows/android-apk.yml`](./.github/workflows/android-apk.yml) installs Rust `1.100.0`, compiles Boo Engine WASM and Android NDK `.so` libraries (`arm64-v8a` & `armeabi-v7a`), builds the production Vite bundle, syncs Capacitor, runs Gradle unit tests, verifies native `.so` + `.wasm` packaging inside the APK, and signs the R8-minified Release APK when keystore secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) are configured.

---

## Security, Engineering & Compliance Docs

- **[`DEVELOPER_GUIDE.md`](./DEVELOPER_GUIDE.md)** — Full developer onboarding, architecture walkthroughs & feature decision log
- **[`DEVELOPMENT_RULES.md`](./DEVELOPMENT_RULES.md)** — Mandatory UI, safe-area, design, Git & documentation standards
- [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) — Vulnerability inventory and risk findings
- [`SECURITY_ARCHITECTURE.md`](./SECURITY_ARCHITECTURE.md) — Auth, session, API, and mobile security architecture
- [`SECURITY_CHANGELOG.md`](./SECURITY_CHANGELOG.md) — Detailed log of all hardening changes
- [`SECURITY_TEST_REPORT.md`](./SECURITY_TEST_REPORT.md) — Automated security verification results
- [`SECURE_STORAGE_MIGRATION.md`](./SECURE_STORAGE_MIGRATION.md) — Legacy credential migration & scrubbing design
- [`ANDROID_RELEASE_SECURITY.md`](./ANDROID_RELEASE_SECURITY.md) — Signed release APK build & R8 verification guide

> **Compliance Note (NDPA 2023):** Complete a Data Protection Impact Assessment (DPIA) with the Nigeria Data Protection Commission (NDPC) prior to live NIN/biometric KYC verification. Never enable `ALLOW_SANDBOX_WALLET` in production.



