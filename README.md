# Boo — Verified 18+ Social Community & Personal Safety Platform (Nigeria)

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

A mobile-first Progressive Web App (PWA) and Node.js/Express + SQLite full-stack platform designed for consenting adults (18+) in Nigeria—combining verified pseudonymous social profiles, creator subscriptions, live meetup safety check-ins, real-time GPS tracking, and emergency SOS alerts to trusted contacts.

## Phase 1 Modules Implemented

1. **Identity & Age Verification (18+ KYC — NDPA 2023 Privacy-Minimized)**
   - Strict 18+ age gate enforced on registration.
   - Pseudonymous public aliases (legal names are never exposed).
   - Government ID submission (`NIN`, `International Passport`, `Driver's License`, `Voter's Card`) with salted HMAC-SHA256 hashing—**raw ID numbers are never stored in plaintext**.
   - Adapter-ready for Nigerian KYC providers (Prembly, Smile ID, Youverify) with Sandbox instant-approval mode for testing.
2. **Appointments, Check-In/Check-Out & Live Location Tracking**
   - Verified appointment booking with private venue notes (shared only with trusted contacts during active check-in).
   - **Check-In** captures GPS coordinates, starts a periodic **"I'm Safe" check-in timer**, and dispatches a shareable **Live Safety Link** (`/track/:shareToken`).
   - **Public Trusted Contact Live View** (`/track/:shareToken`) auto-refreshes every 5 seconds with a live GPS breadcrumb trail, Google Maps deep link, and SOS banner (no login required).
   - **Automatic Overdue Escalation** flags missed safety check-ins and alerts trusted contacts automatically.
3. **Emergency SOS Panic Trigger & Trusted Contacts (SMS/WhatsApp)**
   - Manage up to 5 Nigerian (`+234`) trusted emergency contacts with SMS (Termii adapter) and WhatsApp (Meta Cloud API adapter) toggles.
   - **Hold-to-Trigger SOS Button** (1.5s hold prevents accidental activation) + **Silent SOS**.
   - **Silent Duress PIN** during Check-Out: entering the Duress PIN (`9110` in demo) displays a calm "Checked Out" screen to anyone looking over the user's shoulder while silently dispatching an urgent `SILENT_DURESS` SOS alert with GPS to trusted contacts.
   - **Quick Hide (Discreet Cover)**: one-tap toggle in the header switches the screen to a neutral Lagos weather screen.
   - **Safe PIN Stand-Down**: resolving an active SOS requires the user's Safe PIN (`2468` in demo).

## Phase 2 Ready (Database & UI Preview)
- `accredited_labs` and `health_passes` tables are provisioned in `server/db/schema.sql` for zero-disclosure sexual-health verification with MLSCN-accredited Nigerian labs (only `VALID/EXPIRED` pass status and lab date are stored—never raw HIV/STI test results).

## Quick Start

### 1. Start the Backend API (port 4000)
```bash
cd server
npm install
npm run dev
```

### 2. Start the Mobile-First PWA Frontend (port 5173)
```bash
cd client
npm install
npm run dev
```

### 3. Run Automated Backend Safety Tests
```bash
cd server
npm test
```

## Demo Accounts
- **Provider (Verified, Lagos):** `amara@aegisng.demo` / `SafetyFirst2026!`
- **Client (Verified, Lagos):** `tunde@aegisng.demo` / `SafetyFirst2026!`
- **Safe Check-Out PIN:** `2468` · **Silent Duress PIN:** `9110`

## Deploy to Vercel (Multi-Service)

This repository is configured for **Vercel Services** via `vercel.json`:
- **`client`** (`root: "client"`, `framework: "vite"`): Public SPA routed on `/(.*)`.
- **`server`** (`root: "server"`, `framework: "express"`, `entrypoint: "index.js"`): Public API routed on `/api/(.*)`.

1. Run locally with all services wired together via `vercel dev`.
2. Import **`Fortunehack45/OS`** in the Vercel dashboard.
3. In **Project Settings → Environment Variables**, set:
   - `AEGIS_TOKEN_SECRET` (random 64-char secret)
   - `AEGIS_KYC_PEPPER` (random 64-char secret)
   - Optional: `TERMII_API_KEY`, `WHATSAPP_TOKEN`, `CLIENT_URL`
4. Deploy!

> **Database Note for Production on Vercel**: On Vercel serverless functions, the built-in SQLite database automatically runs in `/tmp/aegis.sqlite` (ephemeral across cold starts — great for demos/staging). Before serving live production users, swap the SQLite adapter in `server/db/database.js` for a managed persistent database such as **Turso (LibSQL)** or **Neon / Vercel Postgres**.

## Compliance & Production Checklist (Nigeria)
- **Legal Counsel**: Consult Nigerian legal counsel regarding the Criminal Code Act / Penal Code, Cybercrimes Act, and platform positioning (personal safety & harm-reduction tooling vs. facilitating regulated services).
- **NDPA 2023**: Complete a Data Protection Impact Assessment (DPIA) with the Nigeria Data Protection Commission (NDPC) before handling live biometric/NIN or Phase 2 health verification data.
- **Production Secrets**: Set `AEGIS_TOKEN_SECRET`, `AEGIS_KYC_PEPPER`, `TERMII_API_KEY`, and `WHATSAPP_TOKEN` via environment variables and migrate SQLite to a persistent cloud database with encrypted-at-rest storage.







