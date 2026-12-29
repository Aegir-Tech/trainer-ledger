# Progress: trainer-ledger

Goal: Phase 1 of the spec (§12 step 1): scaffold, DB schema/migrations, owner auth, storage and backup foundation.
Updated: 2026-12-29 15:55 EST

## Decisions (owner)
1. Name `trainer-ledger`, so it fits non-professional classes later (2026-12-29)
2. Auth on Node crypto (scrypt) and SvelteKit CSRF, no auth library (agent pick, spec §13 left it open; owner may override) (2026-12-29)
3. Stack as spec §11.1; Node 26 per the estate default (2026-12-29)

## Steps
- [x] 1. Scaffold: SvelteKit 3, Tailwind, Vitest coverage gate, Playwright, `node:sqlite` migration runner, `/health`
- [x] 2. Owner first-run setup and login (secure session)
- [x] 3. Local document store (metadata in SQLite), upload/preview/download/replace pages
- [x] 4. Backup and restore of database and documents, Settings page, restore CLI
- [ ] 5. Runtime packaging: bundled Node, launchd service, laptop launcher  <- next

## Last check
`npm run verify`: svelte-check 0 errors 0 warnings; Vitest 78 passed (92.6% statements, 90.2% branches); build ok; Playwright 16 passed (2026-12-29 15:53)

## Next action
Plan packaging: pin the bundled Node 26 build, launchd plist for the Mac mini, and a laptop launcher (needs host choice for the plist).

## Waiting on
Owner: which Mac mini hosts it, and the GitHub owner for the repo.
