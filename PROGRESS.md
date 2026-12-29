# Progress: trainer-ledger

Goal: Phase 1 of the spec (§12 step 1): scaffold, DB schema/migrations, owner auth, storage and backup foundation.
Updated: 2026-12-29 15:50 EST

## Decisions (owner)
1. Name `trainer-ledger`, so it fits non-professional classes later (2026-12-29)
2. Auth on Node crypto (scrypt) and SvelteKit CSRF, no auth library (agent pick, spec §13 left it open; owner may override) (2026-12-29)
3. Stack as spec §11.1; Node 26 per the estate default (2026-12-29)

## Steps
- [x] 1. Scaffold: SvelteKit 3, Tailwind, Vitest coverage gate, Playwright, `node:sqlite` migration runner, `/health`
- [x] 2. Owner first-run setup and login (secure session)
- [ ] 3. Local document store (metadata in SQLite)  <- next
- [ ] 4. Backup and restore of database and documents
- [ ] 5. Runtime packaging: bundled Node, launchd service, laptop launcher

## Last check
`npm run verify`: svelte-check 0 errors 0 warnings; Vitest 35 passed (97% statements, 98.7% branches); build ok; Playwright 8 passed (2026-12-29 15:49)

## Next action
Write failing tests for the document store in `src/lib/server/documents/`.

## Waiting on
Owner: which Mac mini hosts it, and the GitHub owner for the repo.
