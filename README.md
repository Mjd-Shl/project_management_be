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

Docker Compose starts PostgreSQL. On a fresh clone,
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
| EMAIL_FROM | Sender email address |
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

Resend and S3 settings are optional until TL-124 and TL-129.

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
| SMTP_HOST | Email server address |
| SMTP_PORT | Email server port |
| SMTP_USER | Email username |
| SMTP_PASSWORD | Email password |
| SMTP_FROM | Sender email address |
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