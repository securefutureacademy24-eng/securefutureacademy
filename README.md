# Secure Future Academy attendance portal

This public repository contains the portal UI and Worker code. A push to `main` builds and deploys both the Cloudflare Pages project `securefutureacademy` and the existing Worker `sfa-attendance-test`. The Worker reads and writes the existing D1 database `sfa-attendance` through the `DB` binding. Roster rows and contact data are not stored in this repository.

## One-time Cloudflare setup

The existing Pages project must keep its Production service binding `SFA_BACKEND` pointing to Worker `sfa-attendance-test`. The Worker deployment configuration keeps the existing `DB` binding to D1 database `sfa-attendance`.

Add these Worker secrets in Cloudflare **Workers & Pages → sfa-attendance-test → Settings → Variables and Secrets**:

- `SFA_ACADEMY_NUMBER`: academy WhatsApp number in international format
- `SFA_OWNER_NUMBER`: owner number in international format

Keep provider credentials and webhook signing keys in Cloudflare secrets. Never add them or student/parent contacts to GitHub. Existing runtime variables and secrets are retained during Worker deployment.

## GitHub Actions secrets

The existing Pages deployment secrets remain required:

- `CLOUDFLARE_API_TOKEN`: Account-scoped Pages Edit token
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID

The combined deployment also requires:

- `CLOUDFLARE_WORKER_API_TOKEN`: a token limited to deploying Worker `sfa-attendance-test`

The Worker token is intentionally separate from the Pages token. The deployment workflow checks for all three secrets, builds and deploys the Worker first, then deploys the Pages site. A missing secret fails the deployment instead of leaving a half-updated portal.

## Attendance rules and database

Teacher requests are restricted in both the UI and Worker API to Pakistan-local today. Teachers may correct today's submission; prior and future dates are rejected. Owner historical reports and edits remain available. SQL schema migrations are documented in `database/migrations/`; they are not automatically applied by deployment, so the existing D1 data is retained.

The Worker configuration in `wrangler.jsonc` binds `DB` to the existing database ID. Do not create a new database or run roster-seed SQL against production during deployment.

The owner dashboard uses the fixed class list `Nursery`, `Prep`, `Extra`, `1`–`8`, `Pre 9th`, and `9th`–`12th`. Test-session entry is limited to `Extra` and `Pre 9th` through `12th`. The owner adds subjects, assigns subjects to each student, grants test-mark access to any number of teachers, and can review mark and absence corrections with the actor and timestamp. Test marks can be corrected for prior dates; attendance date rules are unchanged. Teachers can mark a student absent for a subject test; absent results remain separate from zero marks and are excluded from passed/poor counts.

The **Owner controls → Role permissions** matrix uses per-role checkboxes for which portal sections staff and students can open. The Worker checks each permission on the API as well as in navigation. Test entry also requires a separate per-teacher grant. Teachers can open a read-only classwise student directory; helpers remain limited to attendance. Students can be granted their own results, class learning materials, and a private conversation with the owner. The owner can create nested learning tabs (for example Books → Mathematics → Textbook) and add redirect cards with Google Drive links at any level. Students browse those categories as cards and open the selected linked material in Drive; the owner controls Drive sharing access. Individual tabs and link cards can be deleted, and deleting a tab also deletes its nested tabs and cards after confirmation. The owner can also review and reply to student conversations. Student-message attachments remain limited to 1 MB.

The first visit to **Test marks**, **Owner controls**, **Learning materials**, or student messages creates the additive academic and learning tables if needed. The schema is documented in `database/migrations/0003-academic-portal.sql` and `database/migrations/0004-learning-and-test-attendance.sql`. Individual report sheets paginate 10 tests per page; class report sheets paginate 3 test dates per page. PNG export creates a separate image for each page, and print-to-PDF preserves those page breaks. Report sheets include the academy logo watermark, address, phone number, and supplied signature. These runtime-created tables do not seed, rewrite, or delete the existing roster. The owner password page verifies the current password, stores a salted hash in D1, and invalidates existing owner sessions. Keep the initial `SFA_OWNER_PASSWORD` Worker secret configured.

## Build locally

Requires Node.js 22 or newer:

```sh
node scripts/build-pages.mjs
node scripts/build-worker.mjs
node --check worker/dist/index.mjs
node scripts/check-public-safety.mjs
node scripts/test-academics.mjs
node scripts/test-notification-config.mjs
node scripts/test-report-pages.mjs
```

The Pages output is in `dist/`. The generated Worker bundle is in `worker/dist/`. Neither is committed; GitHub Actions rebuilds them from the tracked source.

The Worker runs on a ten-minute Cron so the 4:30 p.m. Pakistan-time attendance reminder and its 20-minute repeats are not missed. Automatic parent notices and teacher reminders still require the Owner to enable each SMS or WhatsApp switch in the dashboard; new installations default those switches off. Existing saved switch choices are preserved. WhatsApp also needs a live provider, and SMS needs a live sender configuration. Draft WhatsApp remains manual and never sends on its own. The Owner receives a one-time alert for each teacher still missing attendance at 4:30 p.m. through each enabled, ready reminder channel.
