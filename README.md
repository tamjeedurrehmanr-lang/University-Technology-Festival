# University Technology Festival

Responsive MERN application for a three-day technology festival. The React/Vite client and Express/Mongoose API are separate npm workspaces. Event states use the manually stored festival clock, displayed and entered in Pakistan time (`Asia/Karachi`, UTC+05:00).

## Project structure

```text
client/
  index.html
  vite.config.js
  src/
    components/{common,dashboard,events,forms,layout,navigation}/
    context/
    hooks/
    pages/
    routes/
    services/
    styles/{global,variables,components,responsive,registration}.css
    utils/
server/
  src/
    app.js
    server.js
    config/
    controllers/
    middleware/
    models/
    routes/
    scripts/
    services/
    utils/
  tests/
```

Icons are provided by Lucide React, so the project has no local image or font assets. Keep optional future assets in `client/src/assets/` when they are added.

## Requirements and local setup

- Node.js 20.19+ and npm.
- MongoDB Atlas or a local MongoDB Community Server instance. MongoDB Compass is the GUI client; it does not run the database server.

1. For a local database, start MongoDB Community Server, then connect in Compass with `mongodb://localhost:27017/?directConnection=true` (you can name the Compass connection `University Technology Festival`). The application uses the same local server and the `university-technology-festival` database by default.
2. Copy `server/.env.example` to `server/.env` and set a unique `JWT_SECRET` (at least 32 characters) and the Admin and two Organizer account values. The example `MONGODB_URI` targets the local server; replace it with your Atlas URI if you use Atlas. Never commit `.env`.
3. Optionally copy `client/.env.example` to `client/.env`. The default `/api` base URL works for both the Vite proxy and same-origin production hosting.
4. For local development, replace the placeholder values in `server/.env`, set `SEED_DEVELOPMENT_DATA=true`, and run from the repository root:

   ```powershell
   npm install
   npm run seed
   npm run dev
   ```

5. Open `http://localhost:5173`. Vite proxies `/api` requests to the Express API at `http://localhost:5000`.

Publishing and event edits are serialized across organizers. MongoDB replica sets and `mongos` use transactions for publication and festival-date locking. A standalone Community Server (the default local setup) does not support transactions; there the server uses a database-backed lock and compensating rollback for caught failures. A process or machine crash between the two document writes cannot be made fully atomic on a standalone server. Use a replica set when crash-atomic publication is required.

Registration capacity and allowance are calculated from registration records while a database-backed mutation lock serializes changes. The five-minute lock lease can expire during a stalled operation. Registration history, notification creation, waiting-list promotion, team changes, and event closing use transactions on transaction-capable MongoDB topologies; standalone MongoDB uses compensating rollback for caught failures, but a process crash can still leave partial writes. Use a replica set or `mongos` for production.

The backend refuses to start with `NODE_ENV=production` unless the configured MongoDB deployment reports a replica-set or `mongos` topology. Publication, festival-date changes, and multi-document team workflows use transactions on supported topologies; standalone MongoDB uses database-backed locks and compensating rollback for caught failures. Workshop registration and withdrawal use a single-document write under the shared lock. A process or machine crash between multiple writes cannot be made fully atomic on a standalone server. `GET /health` is a readiness check; it returns success only when MongoDB responds to a ping.

Authentication rate limiting currently uses an in-memory store (30 requests per 15 minutes per client IP). Keep one backend instance unless a shared rate-limit store is configured before scaling horizontally. The Express proxy trust setting assumes one trusted reverse proxy, as on the documented Render setup.

Festival dates cover three consecutive calendar days in Pakistan Standard Time. Before the first successful publication, dates may change while existing event records remain valid; registration windows may still fall before or after the festival dates. The first successful publication permanently locks the dates.

The development seed creates the Admin and two Organizer accounts using backend environment credentials, initializes the 2027 festival and seven realistic events, and verifies all three calculated event states. It creates events as drafts and publishes them through the existing organizer service. For those fixtures only, it publishes against an initial stored clock and then performs one explicit festival-settings update to the fixed test clock; it does not run a real-time clock or advance it in the background. The newly created festival starts with `datesLocked=false`; the first successful publication permanently locks its dates. The seed is opt-in, development-only, and never deletes or silently overwrites conflicting records. Repeated runs reuse matching records.

Development logins use the `ADMIN_EMAIL` / `ADMIN_PASSWORD`, `ORGANIZER_ONE_EMAIL` / `ORGANIZER_ONE_PASSWORD`, and `ORGANIZER_TWO_EMAIL` / `ORGANIZER_TWO_PASSWORD` values in the local `server/.env`. Use the Admin account for the Admin dashboard and either Organizer account for Organizer pages. Passwords are bcrypt-hashed in MongoDB; seed logs never print them. Keep the environment file and any private credential report on your computer.

To reset development data, first stop the app and back up anything you need. Prefer a separate disposable database such as `university-technology-festival-dev` by changing only the backend `MONGODB_URI`; verify the exact database name in Compass before dropping that database. Never drop a shared or production database. The seed command itself does not reset or delete data; after a deliberate reset, run `npm run seed` again.

## Root commands

| Command | Purpose |
| --- | --- |
| `npm install` | Install dependencies for both workspaces |
| `npm run dev` | Start the backend and Vite frontend together |
| `npm run dev:client` | Start only Vite |
| `npm run dev:server` | Start only the Express API with nodemon |
| `npm run build` | Create the client production build in `client/dist` |
| `npm test` | Run backend unit tests |
| `npm start` | Start Express; production serves `client/dist` |
| `npm run seed` | Create or verify development accounts, festival settings, and sample events |

Mongo-backed publication, event-clock, and registration integration tests are opt-in: set `MONGODB_TEST_URI` to a dedicated test database URI whose database name contains `test`. Each test adds a unique database name and drops only its own isolated database when it finishes. For example, with a local MongoDB server:

```powershell
$env:MONGODB_TEST_URI = "mongodb://localhost:27017/festival_test?directConnection=true"
npm test
Remove-Item Env:\MONGODB_TEST_URI
```

The tests do not write to the database named in the URI; they create disposable uniquely named test databases.

The registration-foundation migration is also restricted to `MONGODB_TEST_URI` and refuses database names without `test`. It backfills legacy registration fields and removes the old full `(user, event)` unique index only in that dedicated test database. Run `npm run migrate:registration-foundation --workspace=server` only against disposable test data; production rollout requires a separately reviewed backup and migration plan.

## P07 API operations

### Administrator

- `GET /api/admin/venues` — list venues.
- `POST /api/admin/venues` — create a unique venue.
- `PATCH /api/admin/venues/:id` — update venue name or capacity.
- `POST /api/admin/payments/:paymentId/decision` — verify or reject a pending payment.
- `POST /api/admin/invoices/:invoiceId/refunds` — record a refund installment.
- `POST /api/admin/events/:id/cancel` — cancel a published event before final attendance.
- `GET /api/admin/audit` — retrieve audit records.
- `GET /api/admin/reports/financial` — retrieve event/organizer financial reports.
- `POST /api/admin/appeals/:appealId/decision` — accept or reject an appeal.

### Organizer

- `GET /api/organizer/events/:eventId/schedule` — retrieve the current allocation and session version.
- `PUT /api/organizer/events/:eventId/schedule` — allocate or move a session.
- `POST /api/organizer/events/:eventId/attendance/open` — freeze the event roster and open attendance.
- `PATCH /api/organizer/attendance/:attendanceId/participants/:participantId` — set Present or Absent.
- `POST /api/organizer/attendance/:attendanceId/finalize` — finalize complete attendance.
- `PUT /api/organizer/events/:eventId/judges` — assign exactly three distinct judges.
- `POST /api/organizer/events/:eventId/results/publish` — publish immutable competition rankings.

### Participant

- `POST /api/participant/entries/:entryId/payments` — submit a full-balance simulated payment.
- `GET /api/participant/entries/:entryId/statement` — retrieve the invoice, payment history, and refunds.
- `POST /api/participant/events/:eventId/teams/:teamId/appeals` — submit a ranked-team captain appeal.

### Judge

- `GET /api/judge/competitions` — list only assigned competitions.
- `PUT /api/judge/competitions/:eventId/teams/:teamId/draft` — save a private evaluation draft.
- `POST /api/judge/competitions/:eventId/teams/:teamId/evaluations` — submit or revise an evaluation before publication.

### Public

- `GET /api/public/events/:id/results` — retrieve published result versions.

All protected operations require `Authorization: Bearer <token>` and enforce role and ownership checks on the backend.

## Environment variables

### Server (`server/.env`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | No | `development` or `production` |
| `PORT` | No | Express port; defaults to `5000` |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Private token-signing secret, minimum 32 characters |
| `JWT_EXPIRES_IN` | No | JWT lifetime; defaults to `8h` |
| `CLIENT_ORIGIN` | No | Permitted client origin; defaults to `http://localhost:5173` |
| `CRON_SECRET` | Required for scheduled lifecycle endpoint | Private bearer token used only by the scheduled event-closing request |
| `SEED_DEVELOPMENT_DATA` | Required for seed | Must be `true` to opt in to development-only seed data |
| `ADMIN_NAME` | For seed | Initial Admin display name |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | For seed | Initial Admin login |
| `ORGANIZER_ONE_EMAIL` / `ORGANIZER_ONE_PASSWORD` | For seed | First Organizer login |
| `ORGANIZER_TWO_EMAIL` / `ORGANIZER_TWO_PASSWORD` | For seed | Second Organizer login |

### Client (`client/.env`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | No | API base URL; defaults to `/api` |

Replace all example credentials with unique strong values. Keep `SEED_DEVELOPMENT_DATA=false` except when intentionally seeding a development database. The seed refuses to run unless `NODE_ENV=development`; frontend environment variables are public in the built client and must never contain secrets.

## Application responsibilities

- **Pages:** Home, Events, Event Details, Sign In, Register, Participant Dashboard, My Profile, Organizer Dashboard, Manage Events, Admin Dashboard, Users, and the Judge identity view.
- **Services and context:** API access, auth/session state, event/user/festival services, and Pakistan-time formatting are kept outside the view components.
- **Server MVC:** Route modules declare the existing API paths; controllers handle HTTP, services contain business logic, models define MongoDB records, and middleware handles authentication, role checks, validation, and errors.
- **Security and rules:** Passwords are bcrypt-hashed, JWT routes enforce roles, public registration creates Participants only, authentication is rate-limited, and event publishing/overlap rules are enforced server-side.

### Participant registration, waitlist, and notifications

Published event details include the registration window, event date and hours, venue, organizer, capacity, available seats, fee, and optional banner. New events created by Organizers require an event date, start/end time, and venue; those dates must fall within the three festival days. Older event records without schedule details remain readable and display “To be announced.”

Individual Workshop registrations are stored as historical entries in the existing `registrations` collection; Competition entries are team-based. Each entry preserves its ID, server-generated submission/confirmation timestamps, and division-at-submission snapshot. The legacy `Registered` / `Cancelled` fields and API response shape remain for existing screens. The legacy `events.registeredCount` field is not authoritative or updated: confirmed registrations and waiting-list entries are counted from registration records, and available seats equal capacity minus confirmed entries. A participant may have at most three confirmed entries across the festival; waiting-list entries do not consume that limit.

Waiting lists sort by Division A, B, then C, followed by the precise submission timestamp and a stable entry-ID tie-breaker. Promotion keeps the original entry ID and submission time, records a new confirmation time, checks the entire team's active roster and every member's allowance, and skips blocked entries without changing their queue position. Confirmed and waiting-list withdrawals preserve history; a fresh Workshop submission receives a new entry ID and priority. Captain withdrawal unlocks a Competition team, and an event owner can withdraw an entry only with a reason. Event closing expires outstanding invitations and waiting-list entries while preserving confirmed entries.

Persistent notifications are recipient-scoped, deduplicated by unique action keys, paginated, and support read/unread filtering, individual acknowledgement, mark-all-read, and unread counts. The participant dashboard includes registration history, team/invitation summaries, and recent notifications. Organizers have an owner-scoped registration report and reason-required withdrawal; Admins can inspect registration reports for all events.

The persisted festival clock is the server-side source for event-open/closed decisions. Advancing it processes every crossed closing time in closing-time/event-code order. The Express server retries lifecycle work every minute, and the Vercel scheduled endpoint can run the same idempotent processor. The clock itself is manually advanced by an Admin; it is not an autonomous wall-clock display.

Competition teams contain 2–4 accepted participants including the captain. Captains can invite registered participants by email; invitees can accept or decline, invitations can be revoked, and invitation history is retained. These invitations are in-app; outbound email delivery is not configured. A participant may join teams across different Competitions but only one team per Competition. Creating or joining a team expires that participant's other pending invitations for the same Competition. A team registration stores one entry with the captain and roster snapshots, consumes one Competition seat, and locks its roster whether Confirmed or Waiting List. Every member of a Confirmed entry consumes one of their three festival-wide confirmed-entry allowances; a team waits if the event is full or any member has exhausted that allowance. The event-detail page and Participant Dashboard expose team and invitation controls. The organizer registration page displays capacity, confirmed entries, division-prioritized waiting-list entries, member allowance blockers, and registration history.

The Participant Dashboard shows confirmed and waiting-list registrations, remaining confirmed-entry allowance, upcoming entries, withdrawn history, capacity, team/invitation summaries, and recent notifications. Event-detail pages show confirmed seats, available seats, waiting-list size, allowance, and current registration status. Organizers see capacity and registration details only for their own events. Admins see festival-wide statistics and read-only event registration reports. Confirmation and status updates are handled without a manual page refresh.

Organizers can delete their own draft events or published events before registration opens, provided no registration history exists. Events with registrations (including cancelled registrations) and published events whose registration window has opened are retained.

### API routes

Existing API paths are preserved:

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/public/festival`, `GET /api/public/events`, `GET /api/public/events/:id`
- `GET /api/participant/dashboard`, `PATCH /api/users/me`
- `GET /api/events/:eventId/registration` (Participant)
- `POST /api/events/:eventId/register` (Participant)
- `DELETE /api/events/:eventId/register` (Participant; preserves history and processes the waitlist)
- `GET /api/users/my-registrations` (Participant)
- `GET /api/teams`, `POST /api/teams`, `GET /api/teams/:teamId` (Participant)
- `GET` and `POST /api/teams/:teamId/invitations` (captain)
- `POST /api/teams/:teamId/leave`, `PATCH /api/teams/:teamId/captain` (Participant; membership rules apply)
- `GET /api/teams/:teamId/registration`, `POST /api/teams/:teamId/register`, `DELETE /api/teams/:teamId/register` (captain submits or withdraws a team entry)
- `GET /api/team-invitations/received`
- `POST /api/team-invitations/:invitationId/accept`, `POST /api/team-invitations/:invitationId/decline`, and `DELETE /api/team-invitations/:invitationId` (recipient/captain authorization applies)
- `GET /api/organizer/dashboard`, `GET /api/organizer/events`
- `POST /api/organizer/events`, `PATCH /api/organizer/events/:id`
- `DELETE /api/organizer/events/:id` (Organizer; pre-opening events without registration history)
- `POST /api/organizer/events/:id/publish`, `POST /api/organizer/events/:id/unpublish`
- `GET /api/organizer/events/:eventId/registrations` (event owner only)
- `POST /api/organizer/events/:eventId/registrations/:registrationId/withdraw` (event owner; requires a reason)
- `GET /api/admin/dashboard`, `GET /api/admin/events`, `PUT /api/admin/festival`
- `GET /api/admin/events/:eventId/registrations` (Admin, read-only)
- `GET /api/notifications?page=1&limit=20&unreadOnly=true` (authenticated recipient; `readOnly=true` filters read notifications)
- `GET /api/notifications/unread-count`
- `PATCH /api/notifications/:notificationId/read`, `PATCH /api/notifications/read-all`
- `GET /api/maintenance/close-events` (scheduled caller only; requires `Authorization: Bearer $CRON_SECRET`)
- `POST /api/admin/users`, `GET /api/admin/users`, `GET /api/judge/me`

## Tests and production

```powershell
npm test
npm run build
npm audit
```

The existing unit tests cover event-state boundaries, Workshop overlap boundaries, festival time ordering, and minute precision. MongoDB-backed integration checks require a configured database and credentials.

### Vercel deployment

The repository includes `vercel.json` and `api/index.js` for a single Vercel deployment. Vercel runs the Vite build, serves `client/dist`, and sends `/api/*` and SPA requests to the Express application.

Configure these Vercel project environment variables before deployment:

- `MONGODB_URI` — Atlas URI with a replica-set or `mongos` topology.
- `JWT_SECRET` — a unique random secret of at least 32 characters.
- `NODE_ENV=production`
- `JWT_EXPIRES_IN` — optional; the default is `8h`.
- `CLIENT_ORIGIN` — optional same-origin deployment value.
- `CRON_SECRET` — unique random secret for the scheduled `/api/maintenance/close-events` request. Vercel sends it as a bearer token; do not expose it to the frontend.
- `SEED_DEVELOPMENT_DATA=false`

`vercel.json` schedules lifecycle processing every minute. The deployment's Vercel plan must permit that cron frequency; otherwise configure an external scheduler to call the same HTTPS path with the `CRON_SECRET` bearer token. A missing secret makes the endpoint return `503`, and an incorrect one returns `401`.

Set these in the Vercel project's **Settings → Environment Variables** for the **Production** environment, then redeploy. Vercel does not automatically upload `server/.env`. The production Atlas database must also contain the account you intend to sign in with; accounts created by the local development seed exist only in the database named by the local `MONGODB_URI`. The development seed cannot be run in production.

Vercel serverless functions require MongoDB Atlas network access. In Atlas, allow network access for Vercel or use a compatible private-network integration. Production startup rejects standalone MongoDB because registration and festival mutations require transactions.

For a single Render Web Service:

1. Create a MongoDB Atlas database/user and configure its network access for the service.
2. Connect the GitHub repository to Render.
3. Set build command `npm install && npm run build` and start command `npm start`.
4. Configure Atlas as a replica set (Atlas clusters provide this) and set `MONGODB_URI` using the provider's secret environment-variable store. Do not include credentials in a repository or build-time frontend variable.
5. Add `JWT_SECRET` (unique, random, at least 32 characters), `NODE_ENV=production`, and `CLIENT_ORIGIN` set to the intended HTTPS origin in Render. Set `SEED_DEVELOPMENT_DATA=false` or omit it; Render supplies `PORT`.
6. Configure Render's health-check path as `/health`. The Express service serves the Vite production output and API from the same HTTPS origin, so the client can use the default `/api` base URL.
7. Do not run the development seed in production. Provision the initial Admin and two Organizer accounts through a separately reviewed, one-time secure bootstrap procedure using dedicated production passwords; the development seed is explicitly blocked in production. Then create any Judge accounts through Admin user management.

The repository includes a Render Blueprint in `render.yaml` with the free Node web service, build/start commands, `/health` check, and production settings. When creating the Blueprint, enter the Atlas URI directly in Render's secret prompt. It should use a separate `university-technology-festival` database on the Atlas cluster; do not point this app at an unrelated existing database. Render generates `JWT_SECRET`.

A GitHub remote is configured, but no Render service has been created and no live Render deployment or production database connection has been performed from this workspace. Provider quotas and free-tier availability can change.

## ZIP package

Create a source ZIP from the repository root without dependencies, build output, or secrets. Staging preserves the top-level `client/` and `server/` folders:

```powershell
$stage = Join-Path $PWD '.zip-staging'
New-Item -ItemType Directory -Force "$stage\client","$stage\server" | Out-Null
Copy-Item client\src,client\public -Destination "$stage\client" -Recurse
Copy-Item client\index.html,client\vite.config.js,client\tailwind.config.js,client\postcss.config.js,client\package.json,client\.env.example -Destination "$stage\client"
Copy-Item server\src,server\tests -Destination "$stage\server" -Recurse
Copy-Item server\package.json,server\.env.example -Destination "$stage\server"
Copy-Item package.json,package-lock.json,.gitignore,README.md -Destination $stage
Compress-Archive -Path "$stage\*" -DestinationPath University-Technology-Festival.zip -Force
Remove-Item -LiteralPath $stage -Recurse -Force
```

Do not include either `.env` file or `node_modules`.

## Current scope

Payment processing, email delivery, and password reset are not part of this release; event fees are informational and are not charged by the registration workflow. Authentication JWTs are stored in browser storage, so production should be HTTPS-only and must avoid untrusted scripts. A future move to HttpOnly cookies would reduce token exposure to injected scripts but requires a deliberate CSRF/authentication-flow change.
