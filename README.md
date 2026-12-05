# EIST CLASSROOM

A digital classroom and learning platform for the Department of Educational
Innovations in Science and Technology (EIST), KNUST, based on the supplied
product specification. It is operated as a standalone, single-organization
product on Vercel; it does not depend on KNUST hosting or an institution-owned
domain. The current data model is EIST-specific and is not multi-tenant SaaS.

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`. For Supabase, use
   the transaction pooler (port `6543`) for app traffic and the session
   pooler (port `5432`) as `DIRECT_URL` for Prisma CLI and migrations. The
   Prisma CLI uses `DIRECT_URL` when set and otherwise falls back to
   `DATABASE_URL`.
3. Generate an authentication secret with `openssl rand -base64 32` and set
   it as `BETTER_AUTH_SECRET`.
4. Keep `BETTER_AUTH_URL=http://localhost:3000` for local development.
   To test document uploads, create a private Supabase Storage bucket and set
   `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `SUPABASE_STORAGE_BUCKET`
   in `.env`; uploads stay unavailable until these values are configured.
   For email delivery, create a dedicated Gmail account for the system, turn
   on 2-Step Verification, create an App Password, and set `GMAIL_USER` and
   `GMAIL_APP_PASSWORD` (optionally `EMAIL_FROM`).
   To enable the optional Gemini AI features, set `GEMINI_API_KEY` and, if
   needed, `GEMINI_MODEL` in the server environment. The default model is
   `gemini-3.5-flash-lite`; never expose the API key to the browser or commit it.
   To enable scheduled quiz-media cleanup, set a private `CRON_SECRET` in the
   deployment environment.
5. Apply migrations with `npx prisma migrate dev`.
6. Generate the Prisma client with `npx prisma generate`.
7. Seed roles and permissions with `npm run db:seed`.
8. Start the app with `npm run dev`.

The sign-in page is at `/login`. Public self-registration is disabled. To
provision the initial administrator, set `BOOTSTRAP_ADMIN_EMAIL`,
`BOOTSTRAP_ADMIN_PASSWORD` (12-128 characters), `BOOTSTRAP_ADMIN_FIRST_NAME`,
and `BOOTSTRAP_ADMIN_LAST_NAME` in the environment, then run
`npm run auth:bootstrap-admin`. The command refuses to overwrite an existing
account and does not print the supplied password. To reset the password for an
existing active administrator, set `RESET_ADMIN_EMAIL` and
`RESET_ADMIN_PASSWORD` (12-128 characters), then run
`npm run auth:reset-admin-password`. This command revokes existing sessions,
records an audit event, and never prints the supplied password. Use a secure
shell and clear the environment variables when finished.
After signing in, administrators can provision student, lecturer, and teaching
assistant accounts at `/admin/users`. Verify the person's identity and email
address out of band before provisioning; provisioned accounts are marked as
email-verified. A cryptographically random temporary password is displayed
once, must be delivered securely out of band, and is required to be changed at
first sign-in. Never store or send it over an unapproved channel.
Administrators can suspend or reactivate non-administrator accounts from the
same page; suspending revokes active sessions. Administrator accounts and the
signed-in operator are protected from status changes there.

## Production setup

- Deploy the production app to Vercel and use the project's stable Vercel
  production hostname (for example, `eist-classroom.vercel.app`) as its public
  origin. A custom domain is optional. Set `BETTER_AUTH_URL` to that exact
  HTTPS origin in Vercel's Production environment; do not use a per-deployment
  preview URL for production authentication links.
- Configure a unique `BETTER_AUTH_SECRET` of at least 32 bytes through
  Vercel's Production environment variables.
- If enabling AI features, configure `GEMINI_API_KEY` as a server-only Vercel
  secret and optionally set `GEMINI_MODEL`; use separate credentials for
  staging and production, and complete the required data-controller review
  before sending course materials or aggregates to Google Gemini.
- Webcam proctoring is optional per quiz and requires explicit student consent.
  Consented still images are sent to Google Gemini every 15 seconds; no facial
  recognition, audio, or continuous video is used. Only authorized course
  staff can review the images, and AI signals require human review and never
  change grades automatically. Students can decline or continue after camera
  failure without grade impact. Snapshots expire 30 days after quiz completion.
  Recorded video answers are student-started, up to 120 seconds and 10 MB, and
  expire 30 days after grading; ungraded answers are retained until grading.
  Complete the data-controller and provider review before enabling either
  feature.
- Apply reviewed migrations with `npx prisma migrate deploy`; do not use
  `migrate dev` against production.
- Provision administrator accounts through a controlled operator workflow and
  verify the identity and email address of users created in account
  provisioning before issuing credentials.
- Configure and verify email delivery before enabling password resets or
  account verification. EIST CLASSROOM sends password-reset and verification
  emails, account invitations and welcome emails through Gmail SMTP
  (`smtp.gmail.com`); configure `GMAIL_USER` and `GMAIL_APP_PASSWORD` (a Google
  App Password, never the account password) in the hosting provider's secret
  manager. Gmail limits daily sending (about 500 recipients per day for a
  free account, 2,000 for Google Workspace), so large imports may need to be
  spread over several days. `BETTER_AUTH_URL` must point to the public HTTPS app origin so
  links route back to the application. Password reset links expire after one
  hour and revoke existing sessions.
- Configure trusted proxy/IP headers for the selected hosting provider and
  review rate limits, database access, backups, retention, and incident response
  before launch.
- To enable private document and quiz-media uploads, create a **private**
  Supabase Storage bucket named `eist-documents` (or set
  `SUPABASE_STORAGE_BUCKET`) with a 10 MB
  file-size limit. Set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or the legacy
  `SUPABASE_SERVICE_ROLE_KEY`) through
  the hosting provider's secret manager; never expose the service-role key to
  the browser or commit it. The application accepts PDF, DOCX, PPTX, XLSX, and
  TXT files, JPEG snapshots, and WebM/MP4/QuickTime video. Configure the
  bucket's allowed MIME types to match those formats and enforce its 10 MB
  limit because video uploads use short-lived signed upload URLs. Private
  downloads stream through authenticated application routes after checking
  the signed-in user's permissions; snapshots are hidden during active
  attempts. Downloads do not expose shareable Supabase signed URLs.
- Set a strong random `CRON_SECRET` in Vercel Production. The daily Vercel Cron
  defined in `vercel.json` calls `/api/cron/quiz-media-retention` to remove
  expired snapshots and graded video answers; the endpoint fails closed when
  the secret is missing.
- Configure the trusted reverse proxy to set/overwrite `X-Real-IP`; attendance
  and password audit records use that header and record the user agent.
- Security headers are configured in `next.config.ts`, and a nonce-based CSP
  is applied by `proxy.ts`. The quiz PDF worker and English OCR worker/model
  are served from pinned local dependencies under `/ocr-assets`; keep those
  dependencies aligned with the asset route when upgrading them.
- Independent hosting does not remove privacy or data-controller obligations
  for student information. Before production use, the product operator must
  establish the required authorization, lawful basis, retention, and safeguards
  with the responsible data controller. Do not enable facial recognition
  without the required approvals and privacy safeguards.

## Vercel staging and release checks

Before the first public release:

1. Create a separate staging database and a separate Vercel Preview/staging
   deployment. Supabase is a practical database choice for this app because it
   already uses Supabase Storage; create a separate Supabase project for
   staging rather than sharing a production database. Choose database and
   Vercel regions based on applicable data-protection requirements and confirm
   authorization with the responsible data controller before using real
   student data. Vercel hosting is independent; it does not transfer or remove
   those obligations.
2. Give staging a stable HTTPS URL and set its `BETTER_AUTH_URL` to that exact
   origin in Vercel's Preview environment. Set `BETTER_AUTH_SECRET`,
   `DATABASE_URL`, `DIRECT_URL`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `SUPABASE_URL`, and
   `SUPABASE_SECRET_KEY`, and `CRON_SECRET` in the appropriate Vercel
   environment scopes. Use a
   separate private storage bucket for staging. Never reuse staging secrets in
   Production or commit them.
3. Confirm the Gmail App Password works, then test password
   reset and verification delivery on staging using staff-controlled test
   accounts. Do not send test messages to students.
4. With the staging database selected as `DATABASE_URL`, review
   `npx prisma migrate status`, apply committed migrations with
   `npx prisma migrate deploy`, and verify the status again. Do not run
   `migrate dev` against hosted databases.
5. On staging, verify account and role boundaries, student and lecturer
   workflows, private document upload/download access, QR/manual attendance,
   quiz completion, presentation scheduling/submission/grading/results,
   analytics visibility, course feedback scope and responses, and email links.
   Use synthetic test data. CI runs unit tests, lint, type-check, and a
   production build; it does not replace these staging checks.
6. Before production migration, take a database backup and confirm a restore
   into a separate database. Check the provider's backup retention and recovery
   point against the product operator's documented requirements; do not treat
   an untested backup as verified.
7. Enable and test production error monitoring/alerts and review deployment
   logs. The product operator must document the selected hosting and data
   regions, authorization to process student information, retention, incident
   response, and an identified owner for monitoring and restores before
   importing real student data.

The current release slice provides login, sign-out, database-backed sessions
and rate limits, active-account checks, permission lookup/guards, the
authenticated application shell, administrator-only account provisioning for
students and staff with forced first-login password changes, and an
administrator-only academic setup
workflow for programmes, academic years, semesters, classes, course catalogue
records, course offerings, student enrolment, and lecturer/teaching-assistant
assignments. The course workspace shows students their active enrolled course
offerings and staff their assigned offerings, with individual offering pages
showing course details, the teaching team, scoped assignments, quizzes,
materials, announcements, and attendance. The academic calendar aggregates recurring class meetings, attendance sessions,
published assignment deadlines, quiz availability, and announcements within
the user's active enrolment or assigned-course scope, and provides upcoming
7-, 30-, and 60-day views plus a matching private iCalendar download for import
into calendar applications. Administrators can schedule
recurring weekly course meetings within an offering's semester and detect
overlaps for the class, assigned teaching staff, and room. Students and assigned
staff see their current-semester meetings in the weekly timetable. Meeting
times use Ghana time (GMT). The schema migration
`20261128010000_course_meeting_slots` must be applied before using this feature:
use `npx prisma migrate dev` locally and `npx prisma migrate deploy` in
production. Run `npm test` for weekly schedule recurrence regression tests. The
attendance workflow provides staff session creation, QR-code
rotation and revocation, reason-required manual attendance
corrections, and student check-in by camera or manual token entry. QR tokens are
stored as SHA-256 hashes and check-in is restricted to the session window and
active class/year enrolment. Staff permissions are scoped to assigned course
offerings unless the account has the global attendance-management permission.
QR tokens expire after 30 seconds and rotate automatically while the staff
session page remains open; prior tokens are revoked on rotation. Check-in also
requires an authenticated active student account and active class/year
enrolment, and is limited to five submissions per minute per user. Successful
QR check-ins and rotations record the trusted proxy IP and user agent in audit
logs, which assigned staff can review from each session's attendance panel.
QR sharing remains possible within the 30-second validity window, so this is
not proof of physical presence.
Attendance times are entered and displayed as Ghana time (GMT); QR check-in
records `PRESENT` because the lateness threshold is not defined by the product
specification. The assignment workflow supports staff drafts and publishing,
student text and document submissions, late-submission status, grading,
feedback, and audit logging; access is scoped to the student's active
class/year enrolment or the staff member's assigned course offering. The
learning-material workflow supports publishing HTTPS links or private document
uploads and displaying them to actively enrolled students and assigned staff.
Uploads require the Supabase private-bucket configuration above.
The quiz workflow supports staff-authored sequential multiple-choice,
multiple-select, and true/false questions; timed student attempts; server-side
scoring; optional question randomisation; and role-scoped attempt results.
Question answer keys and per-question correctness/score feedback are not sent
to students during an attempt. Students receive only neutral answer-submitted
or timeout feedback; final scores are shown after completion only when the
quiz setting allows them. Quiz attempts can be resumed and are restricted to
active class/year enrolments. Staff can import up to 30 quiz
questions from selectable-text or scanned PDFs using browser-side text
extraction and English OCR. Import expects numbered questions, A–H options,
and inline answer markers; staff must review and verify extracted content
before saving. PDF files are processed in the browser and are not uploaded;
the PDF worker, OCR worker, wasm core, and English language model are served
from local pinned dependencies. Quiz attempts are rate limited per student.
Staff can also generate draft multiple-choice, true/false, and short-answer
questions with Gemini from a topic, lecturer notes, or authorized uploaded
course material. Generated questions require an explicit staff review before
saving; short-answer questions use lecturer grading and provisional quiz
scores remain hidden until all written answers are graded. `/assistant` offers
a course-grounded tutor that cites authorized learning materials. `/analytics`
includes optional AI-generated cohort insights for course offerings with at
least 10 active learners; it sends only aggregates and question excerpts to
Google Gemini, not student names, IDs, answers, or individual scores. AI
outputs are advisory and must not be used for automated grading or individual
student decisions. Configure and disclose this third-party processing to the
responsible data controller before enabling it with real student data.
Reports provide institution-wide or assigned-course activity summaries for
authorized staff, and personal attendance marks, assignment statuses, and
quiz results for students. Unmarked attendance sessions are not inferred as absences.
Reports can be exported as role-scoped CSV files; exports are private,
non-cacheable, bounded, and protect spreadsheet applications from formula
injection. Staff can also export an authorized session register, including
enrolled students with no recorded check-in; students can export only their own
attendance records. `/analytics` provides descriptive attendance-status,
assignment, quiz, and presentation summaries scoped to the user's department,
assigned offerings, or own student results. Student quiz scores respect each
quiz's final-score visibility setting, and presentation grades are hidden until
results are published. Query limits are surfaced in the UI when reached.
`/feedback` supports identified course feedback from active enrollees and
responses from authorized course staff. Students see their own feedback;
assigned staff see course feedback addressed to them or to the teaching team.
Feedback messages are not anonymous and are never included in notification
emails. Course offering pages link to a per-course forum with asynchronous
discussion topics, threaded replies, and a live-chat panel. Access is limited
to active enrollees, assigned course staff, and course managers; students can
remove their own posts, while assigned staff and course managers can close
discussions or remove content. Chat refreshes every five seconds using
authenticated, non-cacheable requests and is rate limited; it does not use a
persistent WebSocket connection. `/forum` provides a Telegram-inspired inbox
for course chats, with unread badges for incoming messages. New discussions
notify active enrollees and assigned staff in-app; replies notify discussion
participants and assigned staff. These notifications link to the discussion.
Chat messages do not generate notification or email alerts. Apply the
`20261202144500_course_forums` and
`20261202150000_forum_inbox_notifications` migrations before using these features.
Presentation schedules and supporting-material deadlines are visible
in the calendar, dashboard, and reports; staff can update eligible published
entries before submission, grading, or result publication, with in-app and
email notifications to assigned students. Apply and verify the
`20261202140000_course_feedback` and
`20261202141000_presentation_submission_deadline` migrations in an isolated
staging database before release; do not apply them directly to production
without the documented backup and release checks. Announcements
can be drafted
by authorized staff, published to an assigned course offering or (for global
managers) all active students, and surfaced in the in-app feed with database
notifications. Users can review their own notification inbox, view an unread
count, and mark individual or all notifications as read. Publishing an
assignment, learning material, or quiz creates in-app notifications and sends
email to active enrolled students. Assignment submissions and newly started
quiz attempts notify the assigned course staff in-app and by email.
Notification email uses the configured Gmail SMTP sender (`GMAIL_USER`,
`GMAIL_APP_PASSWORD`) and canonical `BETTER_AUTH_URL`; delivery failures are logged
without losing the in-app notification. Push delivery is not implemented.
Users can update their own name and optional phone number at `/settings`, and
change their password after verifying the current password; password changes
revoke other sessions and are limited to five attempts per 15 minutes.
Email addresses and academic identity are not self-editable.

Existing `User.passwordHash` values are not automatically converted to
Better Auth credential accounts because their hash format has not been
confirmed. Verify and migrate any existing accounts before launch; otherwise,
provision new accounts with the bootstrap workflow and handle legacy accounts
through a verified credential reset process.

## Quiz timing policy

The server clock is authoritative; the browser timer only triggers submission.
Selections are autosaved as drafts while a question is open. When time runs out:

| Student's situation | Result |
| --- | --- |
| Selected option(s) but did not submit | The saved selection is submitted automatically |
| Typed a written answer but did not submit | The saved text is submitted for lecturer review |
| Selected nothing | Empty response, recorded as timed out |
| Video recorded and confirmed | Accepted |
| Video upload started before the deadline, still uploading | May finish within 90 seconds, then it is accepted |
| Video not uploaded in time | Empty response, recorded as timed out |
| Answer already submitted | Never submitted again |

Anything the browser sends after the deadline is ignored; only drafts saved
before the deadline count. Recording stops 4 seconds before the deadline so the
upload can start in time.
