# Project Management API

A backend API built with Express and TypeScript in strict mode.
It uses Prisma 7 to connect to PostgreSQL 16, Zod to validate
input and environment variables, Pino to log requests, Helmet
for security headers, and CORS for frontend access.

## Local setup

Install Git, Node.js 24 with npm, and Docker with Docker Compose.
Start Docker before running these commands.

```sh
git clone https://github.com/Mjd-Shl/project_management_be.git
cd project_management_be
docker compose up -d --wait
npm run dev
```

Docker Compose starts PostgreSQL and Mailpit. On a fresh clone,
`npm run dev` copies `.env.example` to `.env` and installs
the dependencies.

Each time you run `npm run dev`, it generates Prisma Client
before starting the API.

The first setup requires internet access to download the
PostgreSQL image and npm packages. Leave the API terminal open.

## Check that the API works

Open `http://localhost:3000/api/v1/health` in your browser.

The API runs `SELECT 1` through Prisma to check that
PostgreSQL responds.

A successful check returns HTTP `200`:

```json
{"status":"ok","database":"up"}
```

The default detail level is `brief`.

For additional information, use:

`GET /api/v1/health?detail=full`

Example response:

```json
{"status":"ok","database":"up","responseTimeMs":12}
```

The response time is measured dynamically in milliseconds.

If the database is unavailable, the API returns HTTP `503`:

```json
{"status":"error","database":"down"}
```

The PostgreSQL adapter has a connection timeout of 3000 ms.
Database error details are not exposed to the client.

To check PostgreSQL directly, run:

```sh
docker compose ps
```

Look for `healthy` in the container status.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Prepare the local environment, generate Prisma Client, and start the API in watch mode |
| `npm run predev` | Run the setup and client generation steps on their own |
| `npm run lint` | Check the code with ESLint |
| `npm run typecheck` | Check TypeScript types |
| `npm test` | Discover and run all test files inside the test directory |

## Automated tests

Start PostgreSQL before running the tests.

```sh
docker compose up -d --wait
npm test
```

The automated tests cover:

- Unknown routes returning HTTP 404.
- Invalid query parameters returning HTTP 400.
- Successful database health checks returning HTTP 200.
- Unavailable database connections returning HTTP 503.
- Invalid JSON returning HTTP 400.
- Oversized JSON bodies returning HTTP 413.
- Full health details including database response time.

The database failure test uses a separate unavailable database
address without stopping the running PostgreSQL container.

Prisma disconnects after testing, and application logging
is disabled during automated tests.

## Environment variables

The repository includes `.env.example` with local development
defaults. Git ignores your `.env` file.

| Variable | Local default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Application environment |
| `PORT` | `3000` | API server port |
| `LOG_LEVEL` | `info` | Application logging level |
| `POSTGRES_DB` | `project_management` | Database name |
| `POSTGRES_USER` | `project_dev` | Local database user |
| `POSTGRES_PASSWORD` | `local_dev_only` | Password for the local database user |
| `POSTGRES_PORT` | `5432` | Port your computer uses to reach PostgreSQL |
| `DATABASE_URL` | See `.env.example` | Connection string Prisma uses to reach the database |
| `CORS_ORIGIN` | `http://localhost:5173` | Allowed frontend origins |

Application environment variables are validated using Zod
before the server starts.

Invalid configuration prevents the application from starting
and displays a configuration error.

Multiple CORS origins can be separated by commas.

If port `5432` is unavailable on your computer, copy
`.env.example` to `.env` before starting Docker Compose.

Set `POSTGRES_PORT=5433` and change the port in
`DATABASE_URL` to `5433` too.

The API listens on port `3000` by default.

## Security and logging

- Helmet adds security headers to HTTP responses.
- The X-Powered-By header is disabled.
- CORS allows configured frontend origins with credentials.
- Pino provides shared structured HTTP request logging.
- Authorization, Cookie, and Set-Cookie headers are redacted
  from logs.
- Logging is disabled during automated tests.
- JSON request bodies are limited to 100 KB.
- Unexpected errors return a generic error response.

## Prisma model files

Keep the `generator` and `datasource` blocks in
`prisma/schema.prisma`.

The `schema` setting in `prisma.config.ts` points to the
whole `prisma` folder, so each model can have its own
`.prisma` file.

For example, when the team adds a `Task` model, its
definition can go in `prisma/task.prisma` alongside
`schema.prisma`.

Prisma 7 uses `dotenv/config` in `prisma.config.ts`
to load environment variables from the `.env` file.

After changing a model, run:

```sh
npx prisma validate
npx prisma generate
```

`validate` checks the schema files together.

`generate` updates the TypeScript client in
`src/generated/prisma`.

Running `npm run dev` also generates the client.

Commit your handwritten `.prisma` files.
Git ignores the generated client.

## Error responses

An unknown route such as `GET /api/v1/missing`
returns HTTP `404`:

```json
{"error":{"code":"NOT_FOUND","message":"Route not found"}}
```

The health endpoint accepts `brief` or `full` for the
optional `detail` query parameter.

An invalid value such as `GET /api/v1/health?detail=wrong`
returns HTTP `400`:

```json
{"error":{"code":"VALIDATION_ERROR","message":"Request validation failed","fields":{"detail":"Choose brief or full"}}}
```

The `fields` object appears only on validation errors.
Each entry names the field that failed and explains
how to fix it.

Invalid JSON returns HTTP `400`:

```json
{"error":{"code":"INVALID_JSON","message":"Invalid JSON body"}}
```

A JSON request body larger than 100 KB returns HTTP `413`:

```json
{"error":{"code":"PAYLOAD_TOO_LARGE","message":"Request body is too large"}}
```

Unexpected errors return HTTP `500`:

```json
{"error":{"code":"INTERNAL_ERROR","message":"Internal server error"}}
```

## Graceful shutdown

The Express application is defined in `src/app.ts`.
The HTTP server is started from `src/server.ts`.

The application handles `SIGINT` and `SIGTERM` signals.

During shutdown:

1. The HTTP server stops accepting new connections.
2. Active HTTP requests are allowed to finish.
3. Prisma disconnects from the database.

Shutdown messages are logged to confirm that the HTTP
server and database connection are closed successfully.

## Pull request checks

The GitHub Actions workflow defines a job named
`Backend checks` for pull requests and merge groups.

It performs the following steps:

1. Starts PostgreSQL 16.
2. Sets up Node.js 24.
3. Installs dependencies using `npm ci`.
4. Generates Prisma Client.
5. Runs ESLint.
6. Runs TypeScript type checking.
7. Runs automated API tests.

The required application environment variables are
configured in the CI workflow.

## Database Diagram

The Entity Relationship Diagram (ERD) illustrates the database structure, including tables, relationships, and their connections.

See [ERD.md](./ERD.md) for the complete database diagram.

### Prisma Client Generation

Whenever you modify the Prisma schema (`prisma/`), regenerate the Prisma Client to reflect the changes:

```bash
npx prisma generate
```

If the schema changes affect the database structure, create and apply a migration:

```bash
npx prisma migrate dev --name your_migration_name
```

Then regenerate the Prisma Client if needed:

```bash
npx prisma generate
```

This ensures that the generated Prisma Client stays in sync with the database schema and provides updated models and query methods.

## Database Seeding

The project includes seed scripts to populate the database with sample data for development and testing.

### Run the seed scripts

Make sure your PostgreSQL database is running and your environment variables are configured.

**Standard seed:**

```bash
npm run seed
```

**Large seed (additional test data):**

```bash
npm run seed:large
```

**Warning:** These seed scripts are intended for local development and testing only. Do not run them against production or staging databases. The demo accounts use publicly documented credentials and must never be used in production or staging environments.

## Demo Accounts

Use the following demo accounts to log in and explore the application.
All demo accounts use the password: `password123`

| Name         | Email             | Workspace Role                          | Project Role              |
|--------------|-------------------|-----------------------------------------|---------------------------|
| Alice Owner  | alice@example.com | OWNER (Acme Corp)                       | ADMIN (WEB), MEMBER (API) |
| Bob Admin    | bob@example.com   | ADMIN (Acme Corp)                       | MEMBER (WEB), ADMIN (API) |
| Carol Member | carol@example.com | MEMBER (Acme Corp), OWNER (Side Hustle) | VIEWER (WEB), ADMIN (APP) |
| Dave Member  | dave@example.com  | MEMBER (Acme Corp & Side Hustle)        | MEMBER (WEB & APP)        |
| Eve Admin    | eve@example.com   | ADMIN (Side Hustle)                     | ADMIN (APP)               |

**Viewer testing:** Use `carol@example.com` to access the WEB project with the VIEWER role and test viewer-specific screens.

**Note:** Run the database seed script before using these accounts.

These credentials are for local development and testing only. 
## Staging Deployment (TL-111)

### Hosting

The API is hosted on Railway in the taskline-staging project
with a PostgreSQL database.

- API: https://api-production-87d37f94.up.railway.app
- Frontend: https://taskline-staging.vercel.app

Every merge to main triggers an automatic deployment.

### Build and Start

The project uses Node.js 24.

Install dependencies and build:

```sh
npm ci --include=dev
npm run build
```

Start the compiled API:

```sh
npm start
```

Railpack includes development dependencies during the build.
The Prisma CLI is a production dependency so migrations
can run on Railway.

### Environment Variables

| Variable | Purpose |
| --- | --- |
| NODE_ENV | Application environment |
| PORT | API server port |
| LOG_LEVEL | Logging level |
| DATABASE_URL | PostgreSQL connection string |
| JWT_SECRET | Secret for JWT access tokens |
| CORS_ORIGIN | Allowed frontend origins |
| TRUST_PROXY_HOPS | Number of trusted proxy hops |
| RESEND_API_KEY | Email service API key |
| EMAIL_FROM | Verified sender email address |
| FRONTEND_URL | HTTPS frontend base URL for email links |
| S3_ENDPOINT | Storage service URL |
| S3_REGION | Storage region |
| S3_BUCKET | Storage bucket name |
| S3_ACCESS_KEY_ID | Storage access key |
| S3_SECRET_ACCESS_KEY | Storage secret key |

POSTGRES_DB and POSTGRES_USER and POSTGRES_PASSWORD
and POSTGRES_PORT are used for local Docker setup.

Railway uses NODE_ENV=production.

All real secrets are stored in Railway environment settings
and must never be committed to GitHub.

Resend and FRONTEND_URL must be configured for TL-118 email delivery. S3 settings remain optional until TL-129.

### CORS and Cookies

Railway allows the following frontend origins:

```env
CORS_ORIGIN=https://taskline-staging.vercel.app,http://localhost:5173
```

Vercel forwards /api requests to Railway so the browser
uses the same site for authentication.

The refresh cookie uses HttpOnly and Secure and SameSite=Lax.

Trust proxy defaults to 1 in production and 0 locally.
This helps rate limiting identify client IP addresses.

### Database Migrations

Railway runs the following pre-deploy command:

```sh
npx prisma migrate deploy
```

Migrations run automatically before the new version starts.
The seed never runs automatically.

### Manual Seed

To create demo data on a local or disposable test database:

```sh
npm run seed
```

The seed deletes existing data and uses public demo passwords.
It is blocked when NODE_ENV=production.

For staging seed requests contact the mentor to agree on
a safe approach. Do not disable the production protection.

### Health Check

Railway checks the following endpoint:

https://api-production-87d37f94.up.railway.app/api/v1/health

Expected response:

```json
{"status":"ok","database":"up"}
```

### Rollback

1. Open the taskline-staging project in Railway
2. Select the api service
3. Open the Deployments tab
4. Find the previous working deployment
5. Open its menu and select Rollback or Redeploy
6. Confirm the deployment
7. Check the health endpoint again

Database migrations are not automatically reversed.
Check database compatibility before rolling back.

Only authorized team members can perform a rollback.

### Verification

After merging the PR:

- Check the Railway deployment logs
- Confirm deployment within 10 minutes
- Confirm database migrations succeed
- Check the online health endpoint
- Test registration through the Vercel address
- Test refresh using the returned cookie
- Test login persistence after the frontend login screens are ready

### Deployment

Use Node.js 24 and configure the environment variables on the staging host.

Run the following commands to build the API:

```sh
npm ci --include=dev
npm run build
```

Before starting the API:

```sh
npm run migrate:deploy
npm start
```

Configure the staging host to automatically deploy from main.

### Environment Variables

| Variable | Purpose |
| --- | --- |
| JWT_SECRET | Secret for JWT access tokens |
| TRUST_PROXY_HOPS | Number of trusted proxy hops |
| SMTP_HOST | Local Mailpit SMTP host |
| SMTP_PORT | Local Mailpit SMTP port |
| RESEND_API_KEY | Production email service API key |
| FRONTEND_URL | Frontend base URL for email links |
| EMAIL_FROM | Verified sender email address |
| S3_ENDPOINT | Storage service URL |
| S3_REGION | Storage region |
| S3_BUCKET | Storage bucket name |
| S3_ACCESS_KEY_ID | Storage access key |
| S3_SECRET_ACCESS_KEY | Storage secret key |

Use NODE_ENV=production on staging.

Keep all secrets in the hosting environment settings and never commit them to GitHub.

### CORS

Allow localhost and the staging frontend in CORS_ORIGIN.

Example:

```env
CORS_ORIGIN=http://localhost:5173,https://app.example.com
```

The frontend and backend must use HTTPS and share the same site or use an API reverse proxy.

Configure TRUST_PROXY_HOPS according to the actual hosting architecture.

### Database

Run migrations automatically before starting the API.

Never run the seed automatically.

The existing seed scripts delete data and must only be run manually on local or disposable test databases.

### Health Check

Check the health endpoint after deployment:

```text
https://api.example.com/api/v1/health
```

Expected response:

```json
{"status":"ok","database":"up"}
```

Replace the example domain with the real staging domain.

### Rollback

1. Check the deployment logs.
2. Find the last working deployment.
3. Redeploy the previous version using the hosting platform.
4. Check the health endpoint again.

Database migrations are not automatically reversed during rollback.
Check database compatibility before rolling back.

### Staging Verification

The final deployment depends on the hosting details provided by the mentor.

Login persistence will be tested after TL-114 is deployed.
## Workspace Invitations and Password Reset (TL-118)

### Local Email Testing with Mailpit

Mailpit captures outgoing development emails without sending
them to real email addresses.

Start the local services:

```sh
docker compose up -d --wait
npm run migrate:deploy
npm run dev
```

Mailpit provides:

- SMTP server: 127.0.0.1:1025
- Email inbox: http://localhost:8025

Open the Mailpit inbox to inspect invitation and password
reset emails, including their HTML and plain-text versions.

### Email Environment Variables

| Variable | Local default | Purpose |
| --- | --- | --- |
| SMTP_HOST | 127.0.0.1 | Local Mailpit SMTP host |
| SMTP_PORT | 1025 | Local Mailpit SMTP port |
| EMAIL_FROM | Taskline <no-reply@taskline.test> | Email sender |
| FRONTEND_URL | http://localhost:5173 | Base URL for email links |
| RESEND_API_KEY | Empty | Production email service API key |

### Production Email Delivery

When NODE_ENV=production, the API uses Resend instead of Mailpit.

Configure the following variables in Railway:

- RESEND_API_KEY: API key provided by the mentor.
- EMAIL_FROM: Sender address verified by Resend.
- FRONTEND_URL: https://taskline-staging.vercel.app

The frontend URL must use HTTPS in production.

Never commit real API keys or other secrets to GitHub.

Production email delivery requires valid Resend credentials
and a verified sender address.

### Invitation Endpoints

All endpoints are relative to /api/v1.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | /workspaces/:workspaceId/invitations | Create an invitation |
| GET | /workspaces/:workspaceId/invitations | List pending invitations |
| POST | /invitations/:id/resend | Resend an invitation |
| DELETE | /invitations/:id | Cancel an invitation |
| POST | /invitations/accept | Accept an invitation |

Workspace-scoped resend and cancellation routes are
also supported.

All invitation endpoints require authentication.

Example invitation request:

```json
{
  "email": "user@example.com",
  "role": "MEMBER"
}
```

### Invitation Permissions

- Workspace owners can invite Admins and Members.
- Workspace admins can invite Members.
- Only owners can invite Admins.
- Normal members cannot manage invitations.
- An invitation can only be accepted by a signed-in user
  whose email matches the invited email address.

### Invitation Security

- Invitation tokens contain 32 cryptographically random bytes.
- Tokens are stored as SHA-256 hashes.
- Invitations expire after seven days.
- Invitations can only be accepted once.
- Resending creates a new token and expiration date.
- Resending invalidates the previous invitation link.
- Duplicate active invitations are rejected.
- Cancelled and expired invitations cannot be accepted.

Pending invitations include the sender information,
expiration date and pagination metadata.

### Invitation Error Codes

| HTTP status | Error code | Meaning |
| --- | --- | --- |
| 403 | FORBIDDEN | Insufficient permissions |
| 404 | INVITE_NOT_FOUND | Invitation or token not found |
| 409 | INVITE_EMAIL_MISMATCH | Signed-in email does not match |
| 409 | INVITE_USED | Invitation already accepted |
| 409 | INVITE_EXPIRED | Invitation has expired |
| 409 | INVITE_CANCELLED | Invitation has been cancelled |
| 409 | INVITE_ALREADY_EXISTS | Another active invitation exists |

### Password Reset Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | /auth/forgot-password | Request a password reset email |
| POST | /auth/reset-password | Set a new password |

Forgot password request:

```json
{
  "email": "user@example.com"
}
```

Valid requests return the same HTTP 200 response for
registered and unregistered email addresses.

Reset password request:

```json
{
  "token": "token-from-email",
  "newPassword": "NewPassword123"
}
```

### Password Reset Security

- Reset tokens are generated using cryptographically
  secure random bytes.
- Only SHA-256 token hashes are stored in the database.
- Reset tokens expire after one hour.
- Tokens are single use.
- New passwords are hashed using Argon2.
- All existing refresh tokens are revoked after a
  successful password reset.
- Other outstanding reset tokens are invalidated.
- Concurrent reset requests cannot consume the same
  token twice.
- Password reset endpoints are rate limited.

Existing access tokens may remain valid until their
original expiration time.

Invalid, expired or used reset tokens return HTTP 401
with the INVALID_RESET_TOKEN error code.

### Transactional Emails

Invitation and password reset emails contain both
HTML and plain-text content.

These transactional emails are sent regardless of
the user's email notification preference.

Frontend email links use the following paths:

- /invitations/accept?token=...
- /reset-password?token=...

These paths must be coordinated with the frontend team.

### Database Migration

TL-118 adds the PasswordResetToken model and its
relationship with the User model.

Apply committed migrations using:

```sh
npm run migrate:deploy
```

Do not run the seed automatically during deployment.

### Automated Tests

TL-118 includes:

- Six password reset tests.
- Seven workspace invitation tests.

The tests capture email messages in memory, so neither
Mailpit nor Resend credentials are required for automated
email tests.

Start the local database and run the full test suite.

PowerShell:

```powershell
$previousNodeEnv = $env:NODE_ENV
$env:NODE_ENV = "test"

try {
    npm test
} finally {
    $env:NODE_ENV = $previousNodeEnv
}
```

Linux/macOS:

```sh
NODE_ENV=test npm test
```

GitHub Actions automatically runs the tests with
NODE_ENV=test.

### Verification Results

- TypeScript: passed.
- ESLint: passed.
- Production build: passed.
- Password reset tests: 6 passed.
- Invitation tests: 7 passed.
- Full backend test suite: 110 passed, 0 failed.

Production Resend delivery and frontend email-link
integration require staging verification.

## Notifications (TL-124)

### Notification Endpoints

All notification endpoints require a Bearer access token.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | /api/v1/notifications | List the current user's notifications |
| PATCH | /api/v1/notifications/:notificationId/read | Mark one notification as read |
| PATCH | /api/v1/notifications/read-all | Mark all own notifications as read |

The list endpoint supports page and pageSize query parameters.
The defaults are page 1 and pageSize 20.
The maximum page size is 100.

Notifications are ordered from newest to oldest.
The response includes data, unreadCount and pagination metadata.

### Notification Events

| Event | In-app | Email if enabled |
| --- | --- | --- |
| TASK_ASSIGNED | Yes | Yes |
| MENTIONED | Yes | Yes |
| COMMENT_ADDED | Yes | No |
| TASK_DUE_SOON | Yes | No |

Users are never notified about their own actions.

### Daily Reminder Job

The reminder job starts with the backend server.

- Uses the Asia/Beirut timezone.
- Checks every 30 seconds and runs daily from 08:00.
- Catches up if the server starts after 08:00.
- Finds tasks due the following calendar day.
- Skips completed tasks and tasks in Done columns.
- Notifies assigned users only.
- Uses a unique database key to prevent duplicate reminders.
- Stops gracefully during server shutdown.

### Transaction Safety

The notify() service supports Prisma transactions.

When a transaction is provided, notify() creates the
notification without sending an email.

The calling service must collect notification IDs and call
sendNotificationEmails() only after the transaction commits.

If the transaction rolls back, no notification or email
should be delivered.

Email delivery failures are logged without deleting the
notification. Automatic email retries are not implemented.

### Task Integration

The following helpers are available in
src/services/taskNotifications.ts:

- notifyTaskAssignments()
- notifyTaskComment()
- notifyTaskMentions()

Call these helpers inside the task or comment transaction.
Pass newly assigned or newly mentioned user IDs as appropriate.
After commit, pass the returned IDs to sendNotificationEmails().

The actual task and comment endpoints are not yet available
on the base branch. Final integration is pending those features.
Mention notifications must not be created twice if TL-117
already calls notify() directly.

### Database Migration

The notification table includes a nullable unique
deduplication_key column for duplicate reminder protection.

Apply migrations using:

    npm run migrate:deploy

### Automated Tests

- test/notificationDue.test.ts
- test/notificationEmail.test.ts
- test/notificationInbox.test.ts
- test/taskNotifications.test.ts

All 25 notification tests passed locally.

Email tests use a simulated mail sender.
Production email delivery and live 08:00 scheduler execution
require additional verification.
