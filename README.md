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
  <a href="#deployment">Deployment</a>
</p>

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
| **Boo Developer Portal** | [`developer-portal/`](./developer-portal) | Standalone developer console for AI Agent Connectors, OAuth 2.0 apps, API keys & logs | `5174` |
| **Admin Control Plane** | [`admin/`](./admin) | Standalone RBAC admin SPA for feature flags, SDUI, user/org management & security logs | `5174` |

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
| **Native Mobile (Android)** | Capacitor `9.0` (`@capacitor/android`, `@capacitor/browser`, `@capacitor/preferences`), Native Java (`BooSecureStorage`, `EncryptedSharedPreferences` via Android Keystore, `JobService`), Gradle + R8 Minification |
| **Backend API** | Node.js `22.x`, Express `5.3`, Helmet `8.3`, CORS `2.8`, Zod `4.6` |
| **Database & Persistence** | Supabase PostgreSQL (`pg` `8.23` with serverless-safe pooling & 100% Row-Level Security on `boo.*`), built-in Node SQLite adapter (`node:sqlite`) for local dev & automated tests |
| **Developer & Admin Portals** | Standalone React `19.3` + TypeScript `~7.0` + Vite `8.4` SPAs (`developer-portal/`, `admin/`) |
| **Security & Auth** | 15-min in-memory JWTs (`jti`/`sid`), rotating refresh tokens with reuse detection (`user_sessions`), `HttpOnly; Secure` cookies, Android Keystore AES-256 storage, tiered rate limiting, redacted `security_events` logging, Play Integrity hook |
| **Testing & CI/CD** | Node.js native test runner (`node --test`), API & security regression suites, Gradle Android unit tests, Vercel Multi-Service, GitHub Actions APK CI/CD |

---

## Repository Structure

```text
OS/
├── client/                         # Mobile-first React + TypeScript PWA & Capacitor Android project
│   ├── public/                     # App icons, manifest, and boo-logo.svg
│   ├── src/
│   │   ├── api.ts                  # API client, in-memory token manager, auto-refresh & secure storage
│   │   ├── index.css               # Custom CSS design system & safe-area tokens (no Tailwind)
│   │   ├── components/             # Feeds, PostDetail, Reels, BooBrowserSheet, Wallet, SOS, DMs, etc.
│   │   └── lib/                    # Control Plane client & utilities
│   ├── android/                    # Native Android project (ng.boo.app)
│   │   └── app/src/main/java/ng/boo/app/
│   │       ├── MainActivity.java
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
├── developer-portal/               # Standalone Boo Developer Portal (React + Vite)
├── admin/                          # Standalone Boo Admin Console (React + Vite)
├── .github/workflows/
│   └── android-apk.yml             # Hardened Android Release APK CI/CD workflow
├── DEVELOPER_GUIDE.md              # Full onboarding guide, stack deep-dive & living feature log
├── DEVELOPMENT_RULES.md            # Mandatory UI, safe-area, design, Git & doc rules
├── SECURITY_*.md                   # Security audit, architecture, changelog, test report & release guides
├── render.yaml                     # Render unified deployment blueprint
└── vercel.json                     # Vercel multi-service routing & security headers
```

---

## Getting Started

### Prerequisites
- **Node.js** `22.x` and **npm**
- **Java 21** & **Android SDK** *(only required for native Android APK builds)*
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

Run the backend functional and production-security test suites from `server/`:

```bash
cd server

# Full API lifecycle tests (auth, KYC, safety check-in, GPS, duress PIN, feed, escrow, control plane)
DISABLE_RATE_LIMITS=1 node --test test/api.test.js

# Production security regression tests (401/revocation, refresh reuse, IDOR, KYC/GPS/wallet prod blocks)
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
- **`client`** (`client/`, Vite SPA) — routed on `/(.*)`
- **`server`** (`server/`, Express 5 API) — routed on `/api/(.*)`, `/p/(.*)`, `/u/(.*)`

### Android Release CI/CD
[`.github/workflows/android-apk.yml`](./.github/workflows/android-apk.yml) builds the production Vite bundle, syncs Capacitor, verifies zero sourcemaps and zero dev-only strings, compiles the R8-minified Release APK, and signs it when keystore secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) are configured.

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



