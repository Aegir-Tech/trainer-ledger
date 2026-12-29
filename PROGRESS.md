# Progress: trainer-ledger

Goal: Phase 1 of the spec (§12 step 1): scaffold, DB schema/migrations, owner auth, storage and backup foundation.
Updated: 2026-12-29 15:35 EST

## Decisions (owner)
1. Name `trainer-ledger`, so it fits non-professional classes later (2026-12-29)
2. Stack as spec §11.1; Node 26 per the estate default (2026-12-29)

## Steps
- [x] 1. Scaffold: SvelteKit 3, Tailwind, Vitest coverage gate, Playwright, `node:sqlite` migration runner, `/health`
- [ ] 2. Owner first-run setup and login (secure session)  <- next
- [ ] 3. Local document store (metadata in SQLite)
- [ ] 4. Backup and restore of database and documents
- [ ] 5. Runtime packaging: bundled Node, launchd service, laptop launcher

## Last check
`npm run verify`: svelte-check 0 errors 0 warnings; Vitest 12 passed (95% statements, 100% branches); build ok; Playwright 2 passed (2026-12-29 15:34)

## Next action
Write failing tests for owner first-run setup in `src/lib/server/auth/`.

## Waiting on
Owner: which Mac mini hosts it, and the GitHub owner for the repo.
