# Weekly report tracker

The web app from the *Weekly report tracker – proposal*. Staff upload their usual Weekly Status Update (Word, PDF or a photo). Claude reads every week in it and fills in the form, the employee checks it and saves, and managers see their department's week on one dashboard.

## What's built

| Proposal item | Where |
|---|---|
| Sign in with the company account | Microsoft Entra ID through Auth.js (`src/auth.ts`) |
| Upload Word / PDF / photo, several weeks at once | `/submit` → `POST /api/extract` |
| AI fills Last week update, priorities, missed targets, support needs | Claude structured output (`src/lib/ai.ts`); a built-in reader handles team-format Word files when no key is set (`src/lib/local-reader.ts`) |
| Check, correct and save | `/submit` form → `POST /api/reports` (saving a week again replaces it) |
| Dashboard: submitted / not submitted by department and section, what went live, missed targets and support asks, UAT/Beta progress, go-live dates, last week's priorities done, AI summary | `/` (`src/components/Overview.tsx`) |
| Any report as a Word file in the team format | `GET /api/export` (one week, all weeks, or a team's week) |
| Only the right department and role see each report | `src/lib/access.ts`: employees see their own, managers their department, admins everything |
| Reminders | Monday 06:00 UTC (09:00 EAT) Vercel Cron → `/api/cron/reminders`, emails via Resend if configured |
| PMO owns the department list | `/admin`: departments, sections, roles, reminder opt-out, setup status |

The original uploaded file is kept (private Vercel Blob store) and can be downloaded from the report page. Uploads, saves, deletes and admin changes are written to the `audit_log` table.

## Run it locally

You need Node 20 or later. No cloud accounts are needed: without `DATABASE_URL` it uses an embedded Postgres in `./.data`, and uploads go to `./.data/uploads`.

```powershell
npm install
copy .env.example .env.local
npm run dev
```

In `.env.local`, set `AUTH_SECRET` to a long random string, set `ADMIN_EMAILS` to your email, and keep `AUTH_DEV_LOGIN=true`. Then open http://localhost:3000 and sign in with any email; the admin email gets the Admin tab. Add departments there first. The sign-in page also offers three demo accounts (Manager, Employee, Admin) with a sample team; "Use another account" lists the other local accounts and can remove the demo team. In production the demo accounts appear only when `DEMO_MODE=true` (see below). Add `ANTHROPIC_API_KEY` to read PDFs and photos and to write team summaries.

`npm run fixture` writes `tests/fixtures/sample-weekly-update.docx`, a two-week update in the team format, for trying uploads.

## Put a public demo online (Vercel)

1. In Vercel, import this repository and add the environment variable `DEMO_MODE` = `true`.
2. That is enough to try it: without a database the sample team lives in the server's memory. A visitor's report changes stay in their own browser for a day; people and departments can't be changed.
3. To keep and share changes, open the project's **Storage** tab, create a **Postgres (Neon)** database and connect it to the project. It sets `DATABASE_URL`; the tables and sample team are created on first use. Then redeploy.

Anyone with the link can open the Manager, Employee and Admin views, and what they save stays in the database if there is one. Uploaded files are read but not kept, and AI is off. The demo admin can reset the data on `/admin`. Use sample reports only. Demo mode switches itself off once company sign-in is configured; use a separate, empty database for real reports.

## Deploy for real use (Vercel)

1. Push this folder to GitHub and import it in Vercel.
2. Add storage in the Vercel project: **Postgres** (Neon) sets `DATABASE_URL`, and a **private Blob store** sets `BLOB_READ_WRITE_TOKEN`. Tables are created automatically on first request.
3. In Microsoft Entra ID, register an app with redirect URI `https://<your-domain>/api/auth/callback/microsoft-entra-id`, then set `AUTH_MICROSOFT_ENTRA_ID_ID`, `AUTH_MICROSOFT_ENTRA_ID_SECRET` and `AUTH_MICROSOFT_ENTRA_ID_ISSUER` (`https://login.microsoftonline.com/<tenant-id>/v2.0`).
4. Set `AUTH_SECRET`, `ADMIN_EMAILS`, `ALLOWED_EMAIL_DOMAINS`, `ANTHROPIC_API_KEY`, `CRON_SECRET` and `APP_URL`. Optionally set `RESEND_API_KEY` and `REMINDER_FROM` for reminder emails. Do **not** set `AUTH_DEV_LOGIN`; it is ignored in production builds anyway.
5. Sign in with an admin email, add the pilot departments, and give managers the Manager role and their department on `/admin`.

## Notes for IT security review

- Claude model: `claude-opus-5-5` by default (`ANTHROPIC_MODEL` to change). Uploaded content is sent to the Anthropic API only to read reports and write summaries. If Claude declines a request, a server-side fallback model retries it automatically.
- Files are limited to 4.4 MB (Vercel's request limit). The blob store is private and files are only served through an access-checked route.
- Access is checked on the server for every page and API call, using the user's current role from the database, so a role change applies immediately.
- The development sign-in is disabled whenever `NODE_ENV=production`.

## Project layout

```
src/app            pages (/, /reports, /submit, /admin, /signin) and API routes
src/components     dashboard, report sheet, submit form, admin
src/lib            report model, access rules, Claude, built-in reader, Word export, storage
src/db             Drizzle schema and connection (Postgres or embedded PGlite)
```
