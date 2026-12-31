# Leadership Training — Application Specification

**Draft 1.0 · 2026-12-29**  
Status: requirements and architecture specification, not an implementation.  
Companion: `Leadership-Training-Presentation-Content.md` (seed curriculum and instructor talking points).

## 1. Purpose

Create a small, self-hosted application for SDI leadership training. It combines interactive candidate orientation and professional development presentations with candidate-specific training records, prerequisite verification, supporting documentation, and IDC/IEC handoffs. The first installation will run on a Mac mini and be accessible from a laptop, iPhone, and presentation display over a private network. The same application must be distributable to other trainers who want to run it on their own personal computers.

The application supplements, rather than replaces, SDI's official forms and certification process. It is a trainer's working record, not a certification agency, LMS, online course marketplace, or medical record system.

### 1.1 Design principles

- Keep installation, operation, patching, and backup simple. Bundle the runtime and required application assets; an end user should not need npm, a compiler, a database installation, or a cloud account.
- Use one application process, one SQLite database and one local document store. No microservices, external database service, separate API deployment, required Docker, cloud service, external AI service, or web-based agency integration.
- Support local laptop operation and private-network server operation from the same codebase.
- Preserve instructor authority and candidate-specific verification. Do not treat counters, attendance or automated status as final certification decisions.
- Design for repeated use with multiple candidates and multiple classes, not a single training group.
- Make content customizable without editing the application source or changing agency-mandated requirements.
- Make the candidate-facing experience conversational and concise. Presenter notes hold nuance, examples and answers; the audience sees neither private notes nor candidate records.
- Preserve records and content versions so a trainer can reconstruct what actually occurred.

## 2. Scope and users

### 2.1 Phase 1

| Workflow | Included |
|---|---|
| Candidate lifecycle | DMC, instructor candidate (IDC), incoming IEC-only candidate, and outgoing IDC-to-IEC handoff |
| Orientation | Session 0 preparation, prerequisite and paperwork verification, Series 1 interactive talks |
| Professional development | Series 2 during training (shared topics plus instructor-only student insurance) |
| Completion discussions | DMC transition to active Divemaster; end-of-IDC preparation for IEC |
| Training records | Hours by category and supervision, DMC practical activities, IDC presentations, instructor experience, evaluations and sign-offs |
| Candidate paperwork | Photo/image/PDF capture, verification, renewals, retention |
| IEC | Scheduling, incoming/outgoing paper handoffs, independent evaluator, results and closure |
| Reports | Live totals for SDI forms; printable training/audit records and original supporting documents |
| Content and standards | Versioned default packs and local overrides; documented review/update workflow |
| Deployment | Mac mini server, laptop-local operation, bundled runtime and data backup/restore |

### 2.2 Roles

- Application administrator/trainer: manages local candidate records, conducts presentations, logs or verifies training, prepares handoffs, and produces reports. Initial release serves a single trainer/owner; real names/member numbers of additional trainers can be recorded without requiring their accounts.
- Other supervising or verifying professional: recorded in training entries and paperwork. They may verify on paper. A local user entering an external signature must identify its source and verifier; the application must not create an apparent signature for them.
- Candidate: attends presentations, may provide supporting records, and is tracked individually. No candidate account or self-service portal is required for Phase 1.
- Presentation audience: read-only slide display, no access to candidate records or notes.

### 2.3 Not Phase 1

External agency registration, online signatures/identity signing, electronic handoff between installations, cloud synchronization, shared multi-tenant service, automated SDI scraping/rule conversion, OCR of private documents, AI service in the application, online payments, a dive-shop CRM, native iOS/Android applications, and instructor crossover tracking. Crossover does not use the standard IDC/IEC minimums by default. Full offline sync is not required; define clear behavior when disconnected. Refine a broader distribution/installer workflow after the core can run reliably on supported platforms, but keep the architecture portable from the first release.

## 3. User experience

### 3.1 Main workspace

A combined candidate and session workspace, optimized for both desktop and mobile:

- **Candidates:** search/filter by track, stage, outstanding prerequisites, expiring credentials, and IEC status. Candidate detail includes identity/contact summary, applicable standards, prerequisite/paperwork status, presentation attendance, hours, activities, verification, documents, completion and handoff history.
- **Presentations:** select series, track, and one or more attending candidates. Resume a session and see each candidate's completed/outstanding topics. Do not assume whole-group completion if someone misses a topic.
- **Training Log:** add and review session records, practical activities, evaluations; show verified/pending counts and hours.
- **IEC:** upcoming deadlines, incoming/outgoing candidates, other trainer details, handoff status, evaluations and certification status.
- **Reports:** live form-ready totals, print/preview audit report, original supporting document downloads.
- **Settings:** trainer identity/member number, content and standards packs, storage/backup, data export, deployment settings.

Home should surface actionable states (medical expiration, missing prerequisites, pending verification, deadline), not decorative metrics. Prefer clean navigation, restrained color, consistent labels and readable tables. Use keyboard navigation and accessible focus/contrast. Mobile interactions should work without horizontal scrolling in routine capture and logging.

### 3.2 Session 0 preparation (before candidates arrive)

Per candidate, maintain a checklist of items the trainer has told them to bring. This is distinct from receipt and verification at Session 0. A Copy checklist action produces a level-specific message for the trainer to send manually.

All candidates: proof of applicable certifications; current CPR/first aid/oxygen credentials where applicable; physician-signed medical; dive logbook/digital records; required course materials or eLearning access; note-taking materials.

DMC additional: DM slates and documentation of prerequisite training where necessary. IDC additional: professional credentials/member information; evidence of prior qualifying experience and courses; prior DM/AI training records if requesting hours credit; current standards and instructor materials.

### 3.3 Session 0 orientation workflow

1. Create/select candidate or multiple candidates; choose DMC or IDC track. Incoming IEC uses its own acceptance workflow (section 7).
2. Review each candidate's prerequisites and capture/verify paperwork. Pending prerequisites remain visible; orientation discussion may occur before training is formally started. Do not mark an unsatisfied prerequisite complete or permit an automated claim of enrollment eligibility.
3. While reviewing the actual medical and liability paperwork, discuss how to explain, distribute and review students' forms. Use the content catalog's Topic 0; no need to repeat forms in a separate abstract lecture.
4. Verify current medical, applicable qualification/credential dates, and the necessary documents. Keep “communicated,” “received,” and “verified” as distinct states.
5. Launch Series 1. Record attendees, presenter, date and topics actually covered, candidate by candidate. Attendance alone does not automatically count as supervised hours or satisfy practical evaluations.

### 3.4 Presentation mode

- Three stages: Series 1 (initial orientation), Series 2 (early/during training so candidates practice the concepts), end-of-course discussions. Do not defer Series 2 until graduation.
- Present one topic or logical group of questions per slide. Split longer topics into multiple slides; reveal questions before teaching points and takeaways. Presenter can advance/reveal, go back, jump topics, pause, and resume.
- Separate presenter view (discussion prompts, notes, examples, candidate attendance and progress) from full-screen audience view (slide only). Opening a second browser window should support a laptop plus TV/projector. Provide keyboard navigation and ordinary buttons.
- A scoped audience session identifier/token is read-only; it must not expose trainer routes, confidential notes, document URLs or candidate names. Synchronize slide/reveal state using simple requests/polling, or SSE if justified; no required persistent SignalR stack.
- Trainer explicitly marks topics covered and may add notes per candidate; support select-all attendees while allowing exceptions. Record date, trainer and pinned content revision/hash or snapshot. Resume from the actual last covered topic.
- Log presentation hours separately when they are eligible course time, using the training log; avoid duplicate counting.
- Seed content is in the companion specification, shared with track-specific variants. No official SDI logo or protected course assets are required for the first release.

## 4. Standards and prerequisite model

### 4.1 Versioned requirements

Requirements are data, separate from the instructional presentation and from user preferences. Every requirement has a stable ID, track, type, units, threshold/condition, source section, effective version/date, and applicable validation rule. Versioned packs are reviewed by a qualified trainer before release. Do not evaluate untrusted expressions or execute code from a content pack.

Initial reference documents supplied in this project include SDI Part 4 version 0127 (effective 2027-01-01), the v1226 DM and IDC/IEC tracking forms, and the Dive Leader Application v0426. At the time of this draft (2026-12-29), 0127 is an upcoming version. Verify and install the applicable older/newer official version for actual courses rather than applying 0127 retroactively. Do not assume the enrollment date alone determines grandfathering; apply SDI transition guidance and record the trainer's decision. Include source URLs, downloaded version/date, applicable section and optionally a checksum of the source reference; the `currentYear` URL can change.

### 4.2 DMC prerequisites (0127 reference, Part 4 §3.5)

| Requirement | Verification |
|---|---|
| Age 18+ | Verified age; record minimum necessary identity data |
| Advanced Adventure Diver or equivalent | Credential evidence |
| Computer Nitrox, Deep, Underwater Navigation, Night/Limited Visibility or equivalent | Individually check each |
| Rescue Diver or equivalent | Credential evidence |
| Current equivalent First Response Adult and Child Emergency Care Provider and Oxygen Administration Provider where permitted | Individually verify credentials, dates; combined course provision where applicable |
| At least 40 logged dives | Verified logbook/digital record |

### 4.3 IDC prerequisites (0127 reference, Part 4 §9.5)

| Requirement | Verification |
|---|---|
| Age 18+ | Verified age |
| Certified diver for at least 6 months | Date of initial certification |
| Active/appropriate DM, AI or equivalent professional credentials | Level and member information; distinguish SDI prerequisite from any local active-status expectation |
| 100 logged dives in varied environments and depths | Verified logbook, depth/environment evidence |
| At least 5 of 8 experience areas | Individually verify drift, night/limited visibility, dry suit, cold water, boat, technical diving, equipment maintenance, air fill station/compressor operation |
| Relevant professional experience | One complete Open Water course, four distinct specialties, one complete Rescue course; document managing certified divers as DM or assisting instructor, as described in the standard |
| Current equivalent First Response Adult and Child Emergency Care Provider and Oxygen Administration Provider where permitted | Verify credentials and dates; combined course provision where applicable |

All equivalency and experience determinations require trainer review. An imported paper record does not independently prove eligibility.

### 4.4 Paperwork for both tracks

Individual verification for Dive Leader Application, required liability release, current physician-approved medical clearance, member agreement where applicable, required materials and other required administrative evidence. Store verification date, verifier, evidence references, status and notes. Paper remains the official process; digital capture is supporting evidence.

Medical form: record approval date, expiration date, current/expiring/expired state, and verification. Local trainer requirement: physician approval must be within the preceding 12 months, or a shorter period if required by the form or applicable rules. Renew if it expires during the course, before continuing training; it must be current at certification paperwork submission. Record any longer validity permitted by an official form separately; it does not override this local annual-renewal requirement. A change in medical condition requires review under the applicable medical paperwork rules. Never create a permanent checkbox or infer medical approval from a photograph. Alert the trainer when renewal is due; retain prior versions. Do not structure individual medical-condition answers or act as a clinical system. For CPR/first aid/oxygen credentials, store actual applicable expiration dates and review status rather than assume one universal expiry rule.

## 5. Supporting document capture

- Mobile-friendly candidate -> document type -> take photo/select file -> preview -> save workflow. Desktop device file upload also supported.
- Accept reasonable safe file types (at minimum common images and PDF); retain original bytes, media type, size, upload timestamp, uploader, SHA-256 and an internal storage reference. For formats not natively previewable, allow download; don't require an OCR/conversion pipeline. Handle multi-page scans as a document with an ordered set of images or one PDF.
- Keep document metadata separate from images. Associate each item with candidate, prerequisite/activity/evaluation/handoff, and type. A document can support more than one relevant verification.
- Support credentials, logbook evidence, medical clearance, liability release, member agreement, Dive Leader Application, official tracking sheets, prior experience/credit, signed supplemental records and IDC/IEC paperwork.
- Uploading or citing a document as proof of a requirement verifies it, unless the trainer chooses another state; values the requirement needs, such as dates and counts, are still entered and checked. Training records are verified on their own form. A document not attached to any record proves nothing yet. Show each document's status from the records that use it: verified and what it proves, requires correction, no longer used, not used yet, or superseded. A replacement is a new record linked to the old one, not a destructive overwrite.
- No structured medical histories, diagnosis data, OCR extraction or medical advice. Treat all uploaded records as confidential personal paperwork. Secure authorized access and complete backups without unnecessary HIPAA-specific infrastructure or any legal compliance claim.
- Do not store documents in public/static web assets or expose filesystem paths; authorize every preview/download. Validate file type and size, prevent path traversal/symlink misuse, use generated storage IDs, and avoid executable HTML/SVG uploads. Handle upload interruption without leaving a falsely verified record.

## 6. Training records

### 6.1 Common activity logging

Store one record per training session/segment. Fields: candidate ID, course/track phase, date, start/end or duration, category, activity/topic/class, site, direct supervision yes/no, supervising professional name/member number (when applicable), verifier and verification date, evidence reference, status, and notes. Enter time as minutes internally; display decimal hours if desired. A single time interval must not be counted twice; split the record when category, phase or direct supervision changes. Allow group entry for multiple attendees while creating individual records and individual verification.

Categories: academic, confined water, open water. Record other/excluded activities distinctly if needed; no unallocated time silently enters the three official categories. Every aggregate can be traced to its entries. Show recorded, pending and verified hours separately; only approved qualifying hours feed a requirements-met status. Completion date per category is explicitly confirmed, not inferred merely because some hours exist.

Direct supervision must be classified according to the official applicable standards and the qualified supervising role; attendance or proximity is not proof. DMC shadowing with another instructor and IC shadowing with an ordinary instructor do not acquire professional privileges or automatically meet the direct-supervision minimum. IC instructor-level training requires appropriate IT/CD supervision (IEC evaluator must be a separate qualified IT). Train users to record evidence; don't attempt to infer supervision automatically.

Entry correction: preserve the prior value, new value, reason, editor and timestamp. Reverification is required for changed facts affecting a signed record. Distinguish a typed internal acknowledgment or record of a paper sign-off from an authenticated electronic signature.

### 6.2 DMC (0127 §3.6, §3.11)

- **Minimum 40 total hours including at least 30 directly supervised by an SDI instructor.** Break totals into academic, confined water and open water; show category completion dates and remaining minimums.
- Practical log: 10 open-water training dives, each ≥20 minutes, no deeper than 40 m / 130 ft; record date, site, environment, duration, depth, diver role and instructor sign-off. At least 4 guided dives across varied locations/conditions, and 5 briefing/debriefing activities. Record 3 open-water leadership/management activities with evidence of planning, control and problem solving. One dive may substantiate different requirements where the standard and trainer allow, but its elapsed time/count must not be duplicated.
- Graduation logbook verification: 60 logged dives OR 50 logged dives with at least 25 accumulated underwater hours; at least 30 logged dives with varied environmental factors. Keep this separate from the 40 course-hour requirement.
- Supplemental sign-offs for emergency action plan/risk assessment, site map, course-control/diver-management and suspected DCS scenarios. Official required skills, exam and final evaluations remain on the official tracker; capture the tracker and its status rather than create a redundant granular copy.
- Observing a class, assisting and leading activities are distinguished. Candidate remains a student and cannot serve as certified DM or satisfy staffing ratios as such.

### 6.3 IDC/IEC (0127 §9.6, §9.11)

- Total course time ≥100 hours. Minimum direct IDC supervision 40 hours; IEC direct supervision 10 hours; combined direct minimum 50 hours by current qualified trainer/CD as applicable. Specialty instructor training may be delivered alongside IDC/IEC by appropriately qualified trainers, but its time must be excluded from the IDC/IEC totals.
- Category breakdown for each phase and combined new training hours. Separate imported verified hours from hours locally supervised/verified. Show credit and total separately.
- Prior DM/AI credit: record actual approved amount between 0 and 40 hours inclusive; never assume 40. Capture prior training/course record, supporting evidence, approving IT/CD name/member ID, date, signature/initials on paper or reference, and optional category allocation if verified documentation provides it. Zero/no credit is permitted and does not require a positive-credit approval. A positive credit without complete approval does not count. Credit applies to the ≥100-hour total, not the ≥40/≥10/≥50 directly supervised requirements. Do not fabricate category allocation; display unallocated historical credit separately when necessary.
- IDC graded presentation records: at least four academic (at least one physics and one physiology), four confined-water lessons, four open-water lessons with passing scores. Track subject, date, evaluator, grade/result and any remediation. IEC: academic presentation ≥15 minutes, full confined-water lesson and full open-water lesson; record outcomes and evaluator. Official performance criteria remain governed by the standards and evaluation forms. Do not invent numerical passing thresholds not specified in the materials.
- Training hours and presentations must be logged separately so a presentation's minutes are not double-counted. The app does not automatically certify an individual merely because totals reach minimums.
- Store official IDC/IEC tracker completion/sign-off and Dive Leader Record Folder evidence; supporting experience records as in §4.3.

## 7. IEC management and paper handoff

IDC conducted by active qualified IT or CD; a separate active qualified IT conducts IEC. Record separate trainer names/member IDs, dates, locations, verification and role. Where standards permit the courses to be conducted together by separate qualified roles, maintain distinct IDC versus IEC phase records and supervision.

### 7.1 Common lifecycle

- IDC in progress / IDC completion verified / IEC scheduled / IEC in progress / IEC outcome pending or additional development required / IEC completion verified.
- Independently record paper handoff status: not started, paperwork sent/provided, paperwork received, verified. Independently record certification submission and agency processing status. A candidate can complete both phases while agency certification processing is still pending.
- Calculate the six-calendar-month window to attend IEC from verified IDC completion; display attendance deadline and alert upcoming/overdue. Do not reinterpret as a fixed 180-day count or an IEC completion deadline. Flag anomalies for trainer review, not automatic exception approval.
- Support multiple candidates attending the same IEC. The actual evaluating IT's confirmation is required, including externally conducted evaluations; the application owner cannot sign on their behalf.

### 7.2 Outgoing: local IDC, external IEC

Before handoff confirm official IDC completion, training records and applicable paperwork current. Generate form-ready hours breakdown and supplemental printable record as needed. Give candidate/receiving IT the SDI Dive Leader Record Folder (Dive Leader Training Record) and signed IDC/IEC tracking sheet when used. Record date, recipient/other IT, documents provided, and unresolved items. Once external IEC is concluded, record verified completion and supporting evidence or additional-development status; do not invent scores or dates.

### 7.3 Incoming: external IDC, local IEC

Separate intake checklist:
- Conducting IT/CD name/member number and independent IEC evaluator; verified IDC completion date, IEC within six-month attendance window.
- Official record folder/training record received and IDC/IEC tracking sheet (where used) signed/received; evidence of original prerequisites, 40 directly supervised IDC hours, prior credit approval where claimed, completed required development work and any unresolved requirements.
- Current required paperwork and credentials (physician clearance, first aid/CPR/O2 where applicable, liability release, membership, Dive Leader Application); required materials/equipment; IEC preparation reviewed.
- Enter verified external totals manually from paper by category (academic, confined water, open water; total and direct), phase, verifier, date and source document. Individual activities may be entered if paper provides them. Mark external aggregate entries as aggregate evidence, not locally observed events. Prevent counting both an imported aggregate and its underlying session details. Do not require the 100 total hours or 10 IEC hours to be complete before beginning IEC.
- Record IEC session hours, evaluations and remediation, evaluator sign-off, outcome, and return documentation. If evaluation is complete, verify both IDC and IEC completion on the common record.

### 7.4 Completion

Compute “IDC + IEC complete” only when both phase completions are individually verified by appropriate roles and known missing required evidence is reconciled. Handoff fact and agency certification status remain separate. Show any outstanding closure actions. Record who submitted certification and when, and processed status when confirmed; no direct agency integration. Paper handoff remains the only supported inter-trainer exchange in Phase 1; no JSON inter-installation handoff or separate custom official packet.

## 8. Reporting and audit

### 8.1 Form-ready hours screen

DMC:

| Category | Verified total h | Direct h | Date completed |
|---|---:|---:|---|
| Academic | — | — | — |
| Confined water | — | — | — |
| Open water | — | — | — |
| Minimum/remaining | 40 | 30 | — |

IDC/IEC:

| Category | IDC total/direct | IEC total/direct | New total | Completion date |
|---|---|---|---:|---|
| Academic | — | — | — | — |
| Confined water | — | — | — | — |
| Open water | — | — | — | — |
| Direct minimum | 40 h | 10 h | 50 h combined | — |
| Approved prior credit | separately verified | not direct | 0–40 h | — |
| Course requirement | | | 100 h including approved credit | — |

Show actual totals alongside minima, remaining amounts, and distinctions between imported and locally verified data. No estimate for missing category detail. Support a clean print view. Map the fields to the official Dive Leader Application; the user will fill it out manually. Neither form replacement nor automated SDI registration is in scope.

### 8.2 Audit record

Generate a dated, candidate-specific printable report with candidate identity, applicable standards versions and transitions, all verified prerequisites and source references, session/activity/evaluation history with hours/roles/sign-offs, presentation attendance/content versions, original and replacement document metadata, prior credit and verification, imported hours/handoffs, corrections and completion history. Include summary and detailed ledger; make missing/pending evidence visible. Exclude unrelated candidates by default.

Allow printing/saving PDF from a controlled print layout with working page breaks. Include image attachments in the report when practical; provide a document manifest and original captured photos/PDFs for audit output, including supporting PDFs which browser print may not embed. Provide a way to download/export all associated originals without silently omitting evidence. A single archive is desirable if a small supported dependency or OS-independent bundling approach is justified; no heavy PDF/browser automation library is required by default.

Part 1 §6.4.6 states seven-year minimum retention for student training records. The application should retain records by default, not auto-delete at arbitrary dates; actual retention policy and applicable obligations remain the trainer's responsibility. Deletion/archive must be explicit and controlled; backup and restore should preserve original evidence and revisions.

## 9. Custom content and AI-assisted editing

### 9.1 Data model

Separate:
1. Read-only bundled base presentation packs (version, series, track applicability).
2. Read-only versioned agency requirements packs.
3. User-owned local overrides/custom content.
4. Candidate/session data and attachments.

Use simple versioned JSON files, one per logical topic or presentation and IDs stable across revisions. Example (illustrative, not implementation):

```json
{
  "schemaVersion": 1,
  "id": "orientation.communication",
  "version": "1.0.0",
  "tracks": ["dmc", "idc"],
  "slides": [
    {
      "id": "orientation.communication.scope",
      "title": "Questions within your role",
      "questions": [
        {
          "id": "orientation.communication.scope.q1",
          "text": "What types of student questions can you answer?"
        }
      ],
      "presenterNotes": ["Discuss current certification and scope."],
      "takeaway": "Know the limits of your authority.",
      "standardsRefs": ["SDI.Part4.3.2", "SDI.Part4.9.2"]
    }
  ]
}
```

Override records target specific stable topic/slide/question IDs and may set text, notes, takeaways, hide optional presentation slides, add/reorder slides and set track applicability. Do not copy a complete default pack by default. Keep originating base version so changed customized defaults can be flagged. Stable reference IDs allow updates to new default content without breaking historical completions.

Mandatory requirements are not presentation settings. Hiding or editing a slide must never change a regulatory/agency requirement calculation or erase a record. A local optional trainer requirement can be stored distinctly and visibly labeled as local, not agency-mandated. Validate ID uniqueness, references, supported schema, allowed fields, applicable tracks and content values; no arbitrary HTML/JS or executable templates. Render plain text and supported formatting safely. Invalid overrides should produce an actionable validation error and preserve the last usable published content.

### 9.2 AI-friendly customization

Provide `custom-content/AGENTS.md`, README, schema, examples and a built-in content validation command or app action. An AI coding assistant can be pointed just at this directory and modify local JSON, not source, agency rules or the candidate data repository.

Suggested shipped AGENTS.md guidance:

- Only modify files under the custom-content subtree in response to the user's requested presentation changes.
- Preserve stable topic, slide and question IDs when editing existing items; use unique local IDs for additions.
- Keep DMC/IDC shared versus specific wording explicit; respect scope-of-practice limits and current verified standards.
- Do not change certification rules, dates, required hours, base packs or application code. Label extra local expectations as local.
- Keep audience text concise; place nuance, examples and answers in private presenter notes. Do not include confidential candidate data.
- Use supported JSON schema and validate after changes. Explain changed files and any ambiguous standard references.
- Do not read or send candidate records, medical forms, private notes, credentials, database or document files to an AI service.

Users own editable customization files; AI is not embedded in app and no external AI/network access is necessary. Provide an app reload/preview action and simple custom-content validation. As a useful optional convenience, an in-app edit interface can create the same overrides; editing JSON must remain possible without it.

## 10. Standards, content and application updates

Three separate release units: application/runtime/security updates; reviewed standards packs; default presentation packs.

- Standards packs include stable requirement IDs, version/effective date, verified source references and typed conditions/thresholds. Compare old/new packs; display added, changed, removed requirements and relevant presentations. Explicit qualified-trainer review of impact on in-progress candidates; never silently grandfather or migrate requirements.
- Each candidate has applicable pack version(s), decision date/reason and any recorded transition. Preserve historical verification references and data, including changed/deprecated requirements. Existing completed records do not change simply because a new pack is installed.
- Default presentation changes automatically surface where no override exists. For customized fields whose base changed, preserve the customization, mark conflict/review needed, show current default vs custom, allow retain/edit/reset; for removed base IDs flag orphaned overrides, never silently discard. Newly introduced slides are available immediately unless explicitly customized/reordered.
- Record the resolved presentation revision/hash or immutable snapshot used for completed presentations; later edits affect future sessions, not the historical record.
- Review default/custom presentations linked to changed standards; version source PDFs/forms separately. Avoid copying protected publications into publicly distributed packages without permission; cite official URLs, versions and factual rules.
- Updates write/replace only managed application/default packs. User data, custom content and settings are outside the replacement tree. Application and schema updates are separately versioned, with ordered SQL migrations, pre-migration backup, validation, failure recovery and release notes. Manual vetted pack installation is sufficient for Phase 1; no auto-update service or automatic legal/standards interpretation.

## 11. Technical architecture

### 11.1 Confirmed stack

| Layer | Choice |
|---|---|
| App | SvelteKit + Svelte + TypeScript; server-side data access and small client-side interactions |
| CSS | Tailwind CSS, native reusable Svelte components; no additional component library unless justified |
| Deployment | SvelteKit Node adapter, bundled pinned supported Node runtime |
| Database | Built-in node:sqlite if supported in the bundled validated runtime; plain parameterized SQL and ordered migrations, no ORM |
| Files | Local filesystem, with metadata/relationships in SQLite |
| Content | Versioned JSON, schema validation; start with minimal custom validation or a single well-maintained validator if justified |
| Print/export | Print-optimized HTML/PDF output and original documents; add only a small reporting/archive dependency if necessary for acceptable output |
| Network | Localhost default; optional private HTTPS access (e.g. Tailscale on Mac mini), no public service required |

Minimize direct runtime dependencies. Bundle production dependencies only. Pin versions/lockfile, maintain a dependency inventory, test upgrades in supported runtime/OS builds. Do not introduce an ORM, heavyweight component library, message broker, SPA backend split or headless browser runtime just because it is available.

### 11.2 Storage and deployment layout

```text
LeadershipTraining/
  application/         # managed replaceable app and bundled runtime
    runtime/
    server/
    default-content/
    standards-packs/
  custom-content/      # user-owned, AGENTS.md, schema/examples, overrides
  data/                # user-owned
    training.sqlite
    documents/
    settings.json
    backups/
```

Use standard OS-specific app-data location or configurable root; layout is conceptual. App updates never overwrite custom-content or data. Keep official source links/version metadata with packs.

Mac mini: single managed server process (launchd service) with configured base URL and protected local storage. Phone connects over private HTTPS; support iPhone camera/document upload through browser, without native app. Mac/Windows/Linux local-host package runs a launcher that starts/stops app, opens browser on localhost, initializes DB and handles first-run admin setup. Build platform/architecture-specific packages with bundled runtime/assets and dependencies. End users should not install a separate runtime; installers/launcher polish can follow Mac mini implementation, but use portable paths, server logic and data operations from the start. An optional Docker distribution is future convenience, not required.

### 11.3 Conceptual data model

The following represent entities/relationships, not an imposed SQL schema:

| Entity | Purpose |
|---|---|
| Trainer/professional | Name, member ID, role, local/external, verification references; allow more than one trainer per candidate |
| Candidate | Identity/contact fields, track, lifecycle status, notes; privacy-minimizing identity fields |
| CoursePhase | DM/IDC/IEC, candidate, dates, trainer, applicable standards version, completion confirmation |
| PrerequisiteVerification | Stable requirement ID/version, state, verifier/date, evidence, notes/expiry |
| Document/DocumentVersion | Type, original files, metadata, dates, candidate and evidence links; one-to-many pages |
| PresentationSession + Attendance | Series, presenter, dates, each attendee and topic coverage, resolved version/snapshot |
| TrainingEntry | Phase, session/segment, minutes, category/eligibility, source, supervisor, approval, location |
| ExternalHoursEvidence | Phase, category, verified total/direct minutes, aggregate source/document, verifier/date; deduplication group |
| PracticalActivity | DMC dive/brief/leadership/scenario record and sign-off; relation to relevant session |
| Evaluation | IDC/IEC academic/confined/open type, topic, score/result, date, evaluator, remediation, evidence |
| PriorCredit | Approved hours/minutes, prior course, evidence, approving trainer/date/paper sign-off |
| Handoff | Direction, external trainer, documents provided/received, dates, unresolved items |
| RequirementPack/Transition | Immutable standards provenance, version/effective date, decision and impacts |
| ContentPack/Override/Revision | Default versions, local overrides, conflict review, stable IDs |
| ChangeHistory | Actor, date, entity, before/after or revision, reason, source; audit trail for verified records |
| CertificationRecord | Separate phase completions, submission/processing confirmation and dates |

Use stable IDs and foreign keys; timestamps and dates have clear time zone/display conventions, hours stored as integer minutes. Use transactions for related database changes, including history. Store file references under controlled document root; verify consistency on backup/restore. Treat candidate status summaries as derived from verified records where possible plus explicit trainer confirmations, not a mutable collection of conflicting booleans.

### 11.4 Security and reliability

First-run local administrator setup, secure password/session handling using a supported approach (no homemade cryptography), authorization for every protected action/document, CSRF protections, secure HTTPS cookies when network-accessible, input validation, parameterized SQL, upload limits, and scoped anonymous/read-only display token if used. No unauthenticated exposure of all data over the LAN. The trainer should be able to revoke display access when ending a session. No public internet exposure by default. Tailscale access alone is not the application's authorization model.

Private server-side data, not exposed in browser bundle/default packs. Protect data directory with OS permissions; no passwords or medical answers in logs. Backup using a consistent SQLite snapshot and related original files, manifest including checksums, settings and custom content; restore to a clean directory with version checks, verify before switching. Prefer simple tested tools; support manual backup/export and optional scheduled local backup. Before update, take a consistent backup. Don't promise synchronization of simultaneous offline writes.

## 12. Acceptance criteria

Phase 1 is done when all of the following workflows work against real persistent local data:

1. Set up on Mac mini without installing a database service; launch same production app on supported laptop with bundled runtime/launcher path. Restart and find same data. User data remains separate from app updates.
2. Create DMC, IDC and incoming IEC candidate; see appropriate prerequisites and individually verify evidence. Missing entries remain open. Copy level-specific Session 0 bring-list and mark it communicated without verifying receipt.
3. Capture a document photo on iPhone via private HTTPS, add additional page/PDF from desktop, view original, link to verification, supersede with renewal without losing prior copy. An expired medical shows expired and is not a valid clearance. Test near-expiry, changed approval, a shorter official validity period and an official form with a longer term (still apply the local annual-renewal requirement).
4. Start Series 1 for a group, select track, independently advance presenter and audience from the trainer view, with private notes/records not sent to audience. Mark a single attendee absent for one topic; resume and show their remaining topic correctly. Start Series 2 during training and appropriate end-of-course module.
5. Enter only approved DMC hours and show 40/30 minima with actual category totals and dates. Verify 29 versus 30 direct, 39 versus 40 total; pending/duplicate or ineligible time not included. Count qualifying training dive at 20 minutes and not a shorter dive; verify guided/brief/activity records, variety evidence, and graduation logbook alternative.
6. Enter IDC/IEC hours with phase/category/supervision; test 40 IDC direct, 10 IEC direct, 50 combined, 100 total. Test approved credit at zero, partial, exactly 40, unapproved amount and amount greater than 40; credit never increases direct totals. Specialty instructor hours excluded. Individual presentation evaluation records including four academic with physics/physiology plus confined/open lessons and IEC requirements.
7. Incoming IEC: receive paper folder/tracker, verify prerequisites and dates, enter external aggregate hours with evidence and approval; accurately combine without duplication. Test a candidate not yet at 100 total before IEC, then record remaining eligible time. Outgoing IEC: mark paper sent, record result from external evaluator. Reject using same professional for IDC and independent IEC evaluation; do not falsely confirm completion without both verified phase records. Track agency submission/processed separately.
8. Generate form-ready category rollups and dated audit report with detailed eligible and pending records, source references, correction/verification history and all supporting originals available. Print output legible without exposing other candidates. No missing-document status represented as verified.
9. Customize a presentation slide by stable ID with sample override and AI guidance; add a question; reject invalid JSON/duplicate IDs; reset one slide. Install new default/standards pack, preserve custom slide/data, surface changed base or orphaned overrides, retain prior session snapshot. Do not permit content edits to change standards rules. Explicitly record standards transition decision for in-progress candidate.
10. Create full backup, restore in clean install; verify database records, images/PDFs, customizations, and history. Test failed upload and interrupted backup/update with no lost or misclassified data. Ensure protected resources require authorization, audience display cannot access private records, and no production external service/runtime setup is required.

### 12.1 Implementation order

1. Repository scaffold, runtime packaging/dev workflow, DB schema/migrations, secure owner authentication, storage and backup foundation.
2. Candidate, track and standards-pack model, Session 0 and document capture.
3. Presentation renderer and audience window; content catalog and overrides, attendance and versions.
4. Training log, hour/credit calculations, DMC practical evidence, IDC evaluations and requirement dashboard.
5. IEC workflow, incoming/outgoing paperwork, completion verification.
6. Print reports/audit export, backup/restore verification, update/pack conflict review, mobile refinements and portable runtime package.

Deliver meaningful end-to-end increments; don't build a front-end mock alone. Use tests for threshold boundaries, date/expiry rules, external aggregate deduplication, verification history, security and content validation. Keep the implementation understandable and dependency choices documented.

## 13. Official references

Use the latest applicable official versions and trainer verification before deployment. The portal URLs below were provided or consulted during planning; several are rolling URLs and should be treated as source references, not permanent proof of a historical edition.

1. [SDI Standards and Procedures — Part 1: Introduction](https://www.tdisdi.com/wp-content/uploads/files/sandp/currentYear/SDI/complete_sections/Part%201-SDI-Introduction.pdf): ethics, instructor role, professional conduct, risk management, paperwork/waivers, training records, accident/incident reporting, active status and supervision definitions (§§3, 4.1, 6.1–6.4, 7.9).
2. [SDI Standards and Procedures — Part 4: Leadership Standards](https://www.tdisdi.com/wp-content/uploads/files/sandp/currentYear/SDI/complete_sections/Part%204-SDI%20Leadership%20Standards.pdf): reviewed version 0127; shared leadership requirements §2, DM §3, IDC/IEC §9, crossover §15 (not included in Phase 1). The 2027 standards are the reference for this draft, not a retroactive assignment.
3. [SDI Divemaster Tracking Sheet v1226](https://portal.tdisdi.com/upload-files/sandp/currentYear/SDI/part%206/pdf/individual/DM_Tracking_Sheet.pdf).
4. [SDI IDC/IEC Tracking Sheet v1226](https://portal.tdisdi.com/upload-files/IT_PDFs/Forms/IDC-IEC_Tracking_Sheet.pdf).
5. [SDI Dive Leader Application v0426](https://portal.tdisdi.com/upload-files/sandp/currentYear/SDI/part%206/pdf/individual/SDI%20Forms_15_Dive_Leader_Application.pdf).

Insurance material requires verification of actual policies and student accident coverage terms before making coverage statements. The companion curriculum deliberately uses questions and scenarios rather than universal coverage assertions.

### Decisions still to finalize when implementing

- Exact app/product name, branding and visual treatment.
- Supported OS/architecture release targets and installer/launcher packaging method; pin a supported bundled Node version with validated SQLite API.
- Auth library/secure built-in approach and network configuration; no custom crypto.
- Actual applicable standards versions for candidates enrolled across releases, qualified trainer review of initial packs and official forms, insurance program/policy-specific presenter notes.
- Precise audit bundle format and whether a minimal archive/PDF dependency is justified after testing browser print and original-document exports.
- Exact local reminder lead times and sign-off workflow; avoid invented universal renewal or grading criteria.

These are implementation/design decisions not yet explicitly chosen in the discussion. The initial presentation content and course workflows are defined in the companion document.
