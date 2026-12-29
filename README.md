# Trainer Ledger

Self-hosted app for dive leadership training: candidate presentations, training
records, prerequisite checks, supporting documents and IDC/IEC handoffs. Built
for SDI leadership tracks first; named so it can also track non-professional
classes later. The full specification is in
[`docs/Leadership-Training-App-Specification.md`](docs/Leadership-Training-App-Specification.md).

- Category: personal LLC app. Status: planned; Phase 1 in progress.
- Visibility: private. Meant to be distributable to other trainers, so keep it
  free of private hostnames, paths and real data.
- Integrations: none. Not part of `Invoicing`.

## Stack

Node 26, TypeScript, SvelteKit 3 / Svelte 5 with the Node adapter, Tailwind
CSS, built-in `node:sqlite` with plain SQL migrations (no ORM), Vitest with V8
coverage, Playwright. See spec section 11.1 before adding any dependency.

## Run

```bash
npm ci
npm run dev        # http://localhost:5173
npm run build && ORIGIN=http://localhost:3000 npm start   # production server; ORIGIN must match the URL users open
```

## Verify

```bash
npm run verify     # svelte-check, Vitest with 80% coverage gate (LCOV), build, Playwright
```

Docs-only changes: `git diff --check`. First run of Playwright needs
`npx playwright install --only-shell chromium`.

## Data and secrets

- Database and documents live in `TRAINER_LEDGER_DATA_DIR` (default `./data`,
  git-ignored), outside the app tree so updates never touch user data.
- No secrets exist yet. Never commit `.env`, databases, uploads, coverage or
  build output.
- npm telemetry and update checks are off in `.npmrc`. No other tool here
  reports usage.

## Posture

- Tests: Vitest unit tests with an 80% statements/branches/functions/lines gate;
  Playwright for UI behaviour.
- CI, security scanning and Dependabot: none (private repo, local verification).
- Releases: not set up yet.
- Auth: single owner account created on first run; scrypt (Node crypto) password hashes, random session tokens stored as SHA-256 hashes (7-day idle, 30-day absolute), HttpOnly SameSite=Lax cookies that are Secure off localhost, SvelteKit origin check against CSRF, 5 failed sign-ins per client lock it out for 15 minutes.
- Known gaps: document storage, backup/restore and the
  bundled-runtime launcher are not built yet.
