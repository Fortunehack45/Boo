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

