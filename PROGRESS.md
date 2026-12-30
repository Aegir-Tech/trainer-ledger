# Progress: trainer-ledger

Goal: Build the app per the spec's implementation order (§12.1), phase by phase.
Updated: 2026-12-29 17:40 EST

## Decisions (owner)
1. Name `trainer-ledger`, so it fits non-professional classes later (2026-12-29)
2. Auth on Node crypto (scrypt) and SvelteKit CSRF, no auth library (agent pick, spec §13 left it open; owner may override) (2026-12-29)
3. Stack as spec §11.1; Node 26 per the estate default (2026-12-29)
4. Dark mode (System/Light/Dark) and full-width layout (2026-12-29)
5. Expiry warning lead time is a setting, default 30 days (agent placeholder; spec §13 leaves it open) (2026-12-29)
6. The instructor is always the verifier, taken from Settings; never asked per record (2026-12-29)
7. Work done by another trainer records who conducted it: name and member number (2026-12-29)
9. One person, many courses: a person holds contact details and documents; each course is an enrollment with its own standards pack, verifications and IEC records. Nothing is copied between courses (2026-12-29)
8. Incoming IEC: capture IDC proof (tracking sheet), the completed record folder after the course, and every form submitted to the agency (2026-12-29)

## Steps
- [x] Phase 1: scaffold, auth, documents, backup/restore
- [ ] Phase 1 remainder: runtime packaging (bundled Node, launchd, laptop launcher), needs host choice
- [x] Phase 2: standards packs, candidates (DMC/IDC), verification history, Session 0 bring list, candidate documents
- [x] Phase 5 part: incoming IEC (IDC proof with conducted-by, IEC states, folder capture, agency submissions, closure checklist); photo upload on the verify page
- [x] People and enrollments (1:many), migration 6 keeps every existing id
- [ ] Phase 3: presentation renderer, audience window, content catalog and overrides, attendance  <- next
- [ ] Phase 4: training log, hours/credit, DMC practicals, IDC evaluations
- [ ] Phase 5 remainder: outgoing IDC-to-IEC handoff package
- [ ] Phase 6: reports, audit export, pack update review

## Last check
`npm run verify`: svelte-check 0 errors 0 warnings; Vitest 161 passed (91.2% statements, 89.8% branches); build ok; Playwright 35 passed (2026-12-29 17:35)

## Next action
Read spec §3.4 and §9 plus the companion presentation content, then write failing tests for the content pack loader.

## Waiting on
Owner: review the draft SDI 0127 pack against the official PDF; which Mac mini hosts it; GitHub owner for the repo.
