# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## Project Overview

NodePress is a self-hosted headless CMS (WordPress + ACF + Strapi inspired) with:
- **Backend**: NestJS + PostgreSQL + Prisma ORM — `backend/`
- **Frontend**: Next.js 15 App Router admin panel (shadcn/ui + Radix + Tailwind, React 18) — `frontend/`
- **CLI**: `create-nodepress-app` — the published scaffolding tool — `cli/`

This is an **npm-workspaces** monorepo (`backend`, `frontend`, `cli`). A single root `npm install` installs all three. Most build/test commands still run per-package, so `cd` into the right directory first.


## Naming: NodePress is now KodeCMS (renamed 2026-12-25)

The product is **KodeCMS**. Show the new names in anything people read: admin text, emails, docs, CLI messages. Old names stay working so existing installs don't break:
- Packages: `@kodecms/client` (the old `@nodepress-cms/client` is a re-export bridge in `compat/nodepress-cms-client`), CLI `create-kodecms-app` with bins `kodecms`, `create-kodecms-app`, `create-nodepress-app`, `nodepress`. `KodeCMSClient`/`KodeCMSError` alias the `NodePress*` classes.
- Settings: `KODECMS_*` env vars are the documented names; every entry point (backend `config/env.ts`, `cli/bin`, `server.js`, `scripts/*.js`, the bash scripts) copies `KODECMS_X` onto `NODEPRESS_X`, so code still reads `NODEPRESS_*`. Compose uses `${KODECMS_X:-${NODEPRESS_X:-default}}`; starters read `KODECMS_X ?? NODEPRESS_X`.
- Headers: webhooks and CDN purges send every `X-NodePress-*` header also as `X-KodeCMS-*`; `x-kodecms-environment` and `x-nodepress-environment` are both accepted.
- Unchanged on purpose: cookies (`np_token`, `np_refresh`, `np_access`, `np_oidc`), the `np_` API key prefix, `nodepress:*` preview messages, `x-nodepress-condition`, image names, the repo/folder names, Prisma migrations and the changelog. The settings default brand is `KodeCMS` (migration `20261225120000_brand_default_kodecms`).

---

## Commands

### Root (monorepo)

```bash
npm install            # Installs all workspaces; postinstall runs `prisma generate`
npm run dev            # Runs backend + frontend together (concurrently)
npm run build          # Builds backend then frontend
npm run docker:dev     # docker-compose up -d (Postgres for local dev)
npm run docker:prod    # Production stack (Postgres + Redis + nginx)
npm run migrate        # cd backend && prisma migrate dev
npm run studio         # cd backend && prisma studio
npm run backup         # pg_dump + local uploads + manifest → backups/nodepress-<time>.tar.gz (scripts/backup.js)
npm run restore -- <file.tar.gz>   # guarded restore (type-the-name confirm, refuses non-empty DB / newer backup without --force)
```

**Release images**: a `vX.Y.Z` tag runs `.github/workflows/release.yml` (amd64 + arm64 on native runners → smoke test of the stack → tags `X.Y.Z`, `X.Y`, `latest` on `ghcr.io/buildwithkode`). Actions doesn't start runs on this account, so publish with `scripts/release-images.sh` from a checkout of the tag after `docker login ghcr.io` (the user does the login). The compose files name the images with `image:` beside `build:` (`NODEPRESS_IMAGE_PREFIX`, `NODEPRESS_VERSION`); `scripts/install.sh` pins the release and pulls, and builds for `main`, `NODEPRESS_BUILD=1` or a release without images. Scaffolded `--docker` projects set `localhost/<name>` + `local` in `.env` so a pull never replaces their code. Frontend images have no `NEXT_PUBLIC_SENTRY_DSN` (build-time).

**Server zips** (no Docker): `scripts/build-bundle.sh` builds `bundles/nodepress-linux-x64.zip` / `-arm64.zip` from the tag — API + built admin in one process (`server.js` → `backend/src/admin-host.ts`, `NODEPRESS_ADMIN_DIR`), a first-run setup page (`scripts/setup-wizard.js`, one-time code in `setup-code.txt`), settings/uploads/plugins in a data folder outside the app (`scripts/data-dir.js`: `../nodepress-data`, or `NODEPRESS_DATA`; `backend/` in a checkout), migrations on start (`NODEPRESS_MIGRATE`). `scripts/smoke-zip.sh` starts a zip against an empty database. Publish with `scripts/release-zips.sh` after `release-images.sh` (build → smoke in containers → `gh release create` with the CHANGELOG section as notes; the user runs `gh auth login`); the workflow's `zips`/`zips-smoke`/`release` jobs do the same when Actions runs. `deploy-zip.md` and `deploy-cpanel.md` link to `releases/latest/download/`, so a release without zips breaks those guides. Passwords use `bcryptjs` (pure JS) so the zip has no native build.

### Pre-push gate and CI

`.githooks/pre-push` (installed by the root `prepare` script) type-checks both workspaces, runs backend unit tests, runs `scripts/check-audit.js` (`npm audit --omit=dev` **at the repo root**, failing on high/critical except advisories in its `REVIEWED` map with the reason) (all workspaces — the frontend matters: Next.js advisories), runs `scripts/check-docker-lockfiles.sh`, `scripts/check-licenses.js`, `scripts/check-versions.js`, `scripts/check-install-scripts.js` (every dependency with an install script has a true/false entry in the root `package.json`'s `allowScripts` — npm 12 blocks the rest; npm ignores the field in workspace `package.json`s, so keep it at the root), `scripts/check-i18n.js` (admin translations complete in every language) and the `client/` build + tests. `scripts/check-licenses.js` fails on GPL/AGPL/SSPL, unknown or missing licences in production dependencies (LGPL/MPL are fine; reviewed exceptions live in its `REVIEWED` map with the reason) — NodePress is MIT and EcommPress is sold commercially. `.github/workflows/ci.yml` runs the same plus e2e (with a schema-drift check), the runtime smoke test and Docker image builds — but GitHub hasn't started an Actions run on this account since 2026-04-02, so the hook is what actually runs. Don't bypass it with `--no-verify` unless the user asks.

**Three lockfiles.** Local installs and CI use the root `package-lock.json`. The Docker images build with `backend/` or `frontend/` as the context, so they install from `backend/package-lock.json` / `frontend/package-lock.json` and ignore the root `overrides` — security overrides must be repeated in the workspace `package.json`, and an override of a direct dependency must use `"$name"`. After changing a workspace's dependencies, run `scripts/check-docker-lockfiles.sh --fix`. If `--fix` fails with `ERESOLVE` after a major upgrade, delete that package family's entries (e.g. all `node_modules/@tiptap/*`) from the workspace lockfile and run it again. Never delete the root lockfile; when npm ignores a new override, remove only the affected entry from the lockfile and reinstall.

### Backend (`cd backend/`)

```bash
npm run start:dev      # Dev server with hot reload (port = PORT in backend/.env, default 3000)
npm run build          # Compile TypeScript to dist/
npm run start:prod     # Run compiled output
npx tsc --noEmit       # Type-check without building
npx prisma migrate dev --name <name>   # Create + apply a migration
npx prisma studio      # Visual DB browser
npx prisma generate    # Regenerate Prisma client after schema changes
```

### Frontend (`cd frontend/`)

```bash
npm run dev            # Dev server (port 5173)
npm run build          # Production build
npx tsc --noEmit       # Type-check without building
```

Frontend dev/prod server runs on **port 5173** (`next dev -p 5173`).

### CLI (`cd cli/`)

Published as `create-nodepress-app` (currently v1.3.0). It is a zero-dependency Node script (`bin/nodepress.js` → `src/new.js`) that scaffolds a new project by **cloning the newest `vX.Y.Z` tag** (falling back to `main` when there is none), generating `.env` files with random secrets, and running install. It keeps NodePress as the `nodepress` remote, writes `nodepress.json` (release + the `skip` paths the project doesn't carry) and makes the first commit. `src/upgrade.js` (`upgrade [version] [--dry-run] [--from <v>]`) applies `git diff <from-tag> <to-tag>` minus those paths with `git apply --3way`; the removed-path lists live in `src/release.js`, shared by both — add a path there when the scaffold starts removing it. `NODEPRESS_REPO` points both at another clone (testing).

The scaffold's removed-path lists live in `cli/src/release.js`. It writes its own root `package.json` but copies `overrides` and `allowScripts` from the release (npm reads them only at the root). A unit spec that imports `backend/test` must be listed in `DEV_ONLY`, or `tsc` fails in new projects.

**WordPress import is hidden for now**: no sidebar item, `/import` redirects home (`middleware.ts`), `import` filtered out of the role editors, docs page `draft: true`. The API routes and code remain.

```bash
node bin/nodepress.js <project-name>            # Scaffold (local Postgres)
node bin/nodepress.js <project-name> --docker   # Scaffold with Docker (Postgres + Redis + nginx)
node bin/nodepress.js <project-name> --sentry   # Include Sentry (off by default)
```

Because the CLI clones the latest release tag, **changes to backend/frontend only reach new projects and `upgrade` once they are tagged** (`vX.Y.Z`, pushed to GitHub) — not when merged to `main` or published. Only `cli/` changes require an `npm publish`. Upgrades depend on two release rules: never edit, squash or delete a published Prisma migration, and put every breaking change under the release's upgrade notes in CHANGELOG.md.

### Pre-publish validation

CI/GitHub Actions is **disabled on this account**, so `scripts/validate.sh` is the only stability gate. Run it before publishing the CLI and before pushing `main`:

```bash
./scripts/validate.sh                  # A: working-tree build + B: scaffold smoke (no DB)
./scripts/validate.sh --no-scaffold    # A only (fast)
DATABASE_URL="postgresql://…/np_validate" ./scripts/validate.sh --smoke   # A + B + C runtime smoke
```

Layer B clones GitHub `main`, so run it **after pushing** for a faithful check of what users receive. The `--smoke` runtime layer creates and drops its own throwaway database — never point `DATABASE_URL` at a real DB.

### Environment files

- `backend/.env` — `DATABASE_URL`, `DIRECT_URL`, `PORT`, `JWT_SECRET` (**must be ≥32 chars** or env validation exits the process), `JWT_EXPIRES_IN`, `CORS_ORIGIN`, `APP_URL`, `SITE_URL`, `LOG_LEVEL`, `STORAGE_DRIVER` (+ `STORAGE_S3_*` when `s3`), `REDIS_URL` (optional), `METRICS_TOKEN` (optional), `SENTRY_DSN` (optional), `SMTP_*` (optional), `CAPTCHA_PROVIDER`/`CAPTCHA_SECRET_KEY` (optional)
- `frontend/.env.local` — `BACKEND_URL` (server components + proxy target; in local dev it's overridden by the PORT auto-detection below), `NEXT_PUBLIC_API_URL` (browser → backend for the Socket.io connection; must be set explicitly when the backend is remote), `NEXT_PUBLIC_SENTRY_DSN` (optional)
- `APP_URL` is the **backend's** public URL; `SITE_URL` and `CORS_ORIGIN` are the **frontend's**. Never put the backend's own port in `CORS_ORIGIN`.
- See `backend/.env.example` and `frontend/.env.local.example` for full documentation of all variables.

---

## Architecture

### Backend module structure

```
src/
  main.ts                  # Entry point — dotenv loaded HERE, then instrument.ts (Sentry), then bootstrap
  instrument.ts            # Sentry init — imported first in main.ts before all other imports
  app.module.ts            # Root module — DynamicApiModule imported LAST (wildcard routing)
  config/                  # Zod env validation — config/env.ts exits the process on invalid/missing env (e.g. JWT_SECRET < 32 chars)
  prisma/                  # PrismaService (OnModuleInit/OnModuleDestroy)
  auth/                    # JWT access tokens + HttpOnly refresh-cookie rotation, register, login, /me, setup-status, password reset
  content-type/            # CRUD for content type schemas (+ schema versions)
  entries/                 # CRUD for content entries (by contentTypeId) + versions + soft delete
  fields/                  # FieldDef types + FIELD_TYPES registry (single source of truth for valid field types)
  media/                   # File upload (Multer) → pluggable StorageAdapter (local disk or S3) + Sharp WebP optimization + folders
  dynamic-api/             # Wildcard /:type and /:type/:slug routes (public GET, guarded write) + cache + relation ?populate=
  graphql/                 # Code-first schema (Apollo) + typed per-content-type schema (content-schema.ts, served via ContentGraphqlService as Apollo's gateway)
  api-keys/                # API key CRUD + ApiKeyGuard + JwtOrApiKeyGuard + ApiKeyRateLimitInterceptor
  cache/                   # AppCacheService — TTL cache (in-memory Map + optional Redis via ioredis)
  metrics/                 # Prometheus metrics — MetricsService (prom-client) + GET /api/metrics
  realtime/                # Socket.io gateway — live media/entry events (optional Redis adapter for multi-instance)
  mail/                    # MailService — SMTP (nodemailer) for password reset, invites, form email actions; reads brand from BrandService
  brand/                   # Install brand singleton (name/logo/color) — GET /api/brand (public) + PUT (admin only)
  permissions/             # Granular role/permission records (Permission model)
  plugin/ plugins/         # Plugin loader + bundled plugins + PluginHookBus (lifecycle actions & data filters)
  common/                  # SentryExceptionFilter, normalize, sanitize, populate.util (O(depth) batch), field-security.util, filter-query.util (nested where), type-generator
  forms/                   # Form builder + submissions + email/webhook actions (queued as jobs) + captcha verification + JSON export/import (`form-import.ts`, shared with the site export)
  jobs/                    # Generic background job queue (jobs table) — JobsService.enqueue/registerHandler + JobWorker
  webhooks/                # Webhook CRUD + Postgres delivery queue (WebhookWorker, SKIP LOCKED) + retry with backoff
  audit/                   # AuditLog write + list (resource, action, userId, ip) + weekly retention prune
  users/                   # User CRUD (admin only)
  health/                  # GET /api/health — DB connectivity check
  seo/                     # GET /api/sitemap.xml + GET /api/robots.txt
  consent/                 # Cookie banner: Setting.consent, public /api/consent/script.js (consent-script.ts bannerMain is sent via toString — browser-only code, no imports), Google Consent Mode v2, GA/GTM/scripts gated by category
  scheduler/               # Cron jobs — auto-publishes entries when publishAt passes, weekly pruning
  releases/                # Content releases — batches of publish/unpublish/archive applied in one transaction, now or on a schedule (own @Cron)
  templates/               # Starter templates (blog/agency/docs) — starter-templates.ts data + apply via ContentTypeService/EntriesService
  ai/                      # Optional AI help (ANTHROPIC_API_KEY): content model suggestions + entry drafts, structured outputs via @anthropic-ai/sdk
  search/                  # SearchService — optional Meilisearch driver (SEARCH_DRIVER), synced by `search.sync` jobs from the operation hook
  server-settings/         # Email (SMTP) + storage set from the admin; secrets sealed by common/secret-box.ts
  components/              # Reusable field sets — ComponentsService.expand() copies them into groups, repeaters, inline runs and flexible layouts
  choice-lists/            # Shared select options — ChoiceListsService.expand() copies a list into options.choices/choiceLabels
  roles/                   # Custom roles (@Global) — RolesService.resolve() maps a custom role to its base role; AccessService = module access (access-modules.ts, role_access)
  importer/                # WordPress WXR import — own XML parser (xml.ts, no DTD/entities), wxr.ts mapping, safe-download.ts SSRF guard
  openapi/                 # GET /api/openapi.json + Swagger UI at /api/docs/content, built from content types
  site-transfer/           # Whole-site export/import — one JSON (schemas + every entry + forms + webhooks + redirects); site-bundle.ts plans matches + publicId remap
  redirects/               # Redirects (@Global) — CRUD, public resolve, buffered hit counts, auto 301 on slug change
```

**Critical ordering**: `DynamicApiModule` must be the **last import** in `app.module.ts`. Its `@Controller()` with no prefix uses wildcard params (`/:type`, `/:type/:slug`) that would shadow all static routes (`/entries`, `/media`, etc.) if registered first.

**dotenv must load first**: `main.ts` calls `dotenv.config()` before any `import` statements. `JwtModule.registerAsync()` (not `register()`) is used so `JWT_SECRET` is read lazily inside a factory function after dotenv runs.

### Database schema (Prisma)

The core models:
- `ContentType` — `name` (unique, normalized to snake_case), `schema` (Json array of field definitions); `ContentTypeSchemaVersion` snapshots schema history
- `Entry` — `slug` + `contentTypeId` (composite unique), `data` (Json, all field values), `publicId` (UUID — the stable id relations point to), soft-deleted via `deletedAt`; `EntryVersion` snapshots data history
- `User` — `email` (unique), `password` (bcrypt hash, `bcryptjs`, cost 12), `role`, `sessionVersion` (in every access token); `Permission` holds granular grants; `RefreshToken` / `PasswordResetToken` back the auth flows
- `ApiKey` — `key` (unique; the `sha256:` hash of the `np_` + 48 hex key, which is shown once at creation), `prefix` (`np_1a2b…9f0e` for the list), `permissions` (Json: `{access, contentTypes}`)
- `Media` + `MediaFolder` — uploaded-file metadata (URLs, dimensions, WebP sibling) and the virtual folder tree
- `Form` + `FormSubmission`, `Webhook` + `WebhookDelivery`, `AuditLog` — forms, webhook delivery queue, and audit trail
- `Setting` — **singleton (always row id=1)** holding the install brand (`brandName`, `brandLogoUrl`, `brandColor`); managed via `GET/PUT /api/brand`

Run `grep '^model' backend/prisma/schema.prisma` for the full list. Content type names are normalized via `normalizeName()` (lowercase + underscores). URLs use hyphens (`/api/my-blog-posts` for `my_blog_posts`; the underscore form also resolves) — go through `common/content-type-name.ts` (`contentTypeName`, `contentTypePath`, `keyCoversType`) whenever a type comes from a URL or goes into one. `RESERVED_NAMES` in `content-type.service.ts` lists every static `/api/<name>` route — add new ones there.

### Scaling & production notes

- **Search** uses the generated `entries.search_vector` column (GIN index). It's declared in `schema.prisma` as `Unsupported("tsvector")` with a `dbgenerated(...)` default that must match Postgres' own rendering of the expression, or `prisma migrate diff` reports drift. Never write it from app code.
- **Pagination**: `?cursor=` keyset paging lives in `dynamic-api.service.ts` (`encodeCursor`/`cursorWhere`). Keep the predicate in the `field <= v AND (field < v OR id < c)` form — the textbook OR form can't use the index.
- **Multi-instance state** goes through Redis when `REDIS_URL` is set: cache (`AppCacheService`), throttler (`common/redis-throttler.storage.ts`), Socket.io adapter (set on the *root* server in `realtime.gateway.ts` — the gateway itself is a namespace).
- **`TRUST_PROXY`** must be right for the deployment, or per-IP rate limits and audit IPs see the proxy instead of clients.
- **CORS** rules live in one place, `common/cors-origin.ts`, shared by HTTP and Socket.io.
- **Public cache invalidation** is automatic and per content type: an operation hook (`PrismaService.onOperation()`) registered in `DynamicApiService.onModuleInit` bumps `dyn:generation:<contentTypeId>` for each content type an `Entry`/`ContentType` write touches, from any service, so other types stay cached. `dynamic-api/cache-scope.ts` works out the types from the write's args, its result, or (bulk writes by id) a lookup; when it can't, it bumps the global `dyn:generation`. Don't add per-call invalidation, and don't write entries through raw SQL or a client that bypasses `PrismaService`.
- **Webhook queue**: `WebhooksService.fire()` only inserts `webhook_deliveries` rows; `WebhookWorker` on every instance claims due rows with `FOR UPDATE SKIP LOCKED` (`claimDue()`), at most `WEBHOOK_CONCURRENCY` in flight. A claimed row stays `pending` with `attempts` already incremented and `nextRetryAt` pushed out as a 60 s lease, so a crashed worker's row is reclaimed automatically. Compare `nextRetryAt` against `now() AT TIME ZONE 'UTC'` in raw SQL — the column is `timestamp without time zone` holding UTC.
- **Outbound requests to user-supplied URLs** (webhooks, form webhook actions) go through `common/outbound-post.ts` (`outboundPost`): private, loopback and metadata addresses refused in the socket's own DNS lookup, no redirects, one deadline. `WEBHOOK_ALLOW_PRIVATE=true` lifts the address check; `test/jest.setup.ts` sets it for the e2e receivers on 127.0.0.1. Never `fetch()` a URL an admin or editor typed.
- **Form file uploads** (`forms/form-files.ts`): a top-level `file` field; `POST /api/submit/:slug` takes multipart with `data` as a JSON string. `attachUploads()` runs before validation, drops anything the client sent under a file field's name, checks the magic bytes and sets the type itself. Bytes live in `form_files` (private, cascades with the submission), never in public `/uploads`; `GET /api/forms/:id/submissions/:submissionId/files/:fileId` always sends an attachment.
- **Background jobs** (`jobs/`): `JobsService.enqueue(type, payload)` inserts a `jobs` row; the module owning the type registers its handler with `registerHandler(type, fn)` in `onModuleInit` (form actions: `forms/actions/actions.service.ts`). A handler throws to be retried (1 min, then 10 min; `maxAttempts` default 3). Payloads are snapshots. `JobWorker` and `WebhookWorker` share the claim/lease/concurrency loop in `common/queue-runner.ts`; `QUEUE_WORKER=false` disables both on an instance. Done jobs are pruned after 7 days, failed after 30. Admins inspect and retry them at `/jobs` (`jobs.controller.ts`).
- **No Postgres session advisory locks**: Prisma pools connections, so `pg_advisory_unlock` can run on a different connection than the lock and leak it. Make cron jobs safe to run on every instance instead (conditional updates, idempotent deletes), as `scheduler.service.ts` does.
- **Unpublished stages need credentials**: `dynamic-api/stage-access.guard.ts` lets `published` reads through anonymously; `?stage=draft|staging|all` or `X-NodePress-Environment: staging` needs a JWT or an API key covering the type, and marks the response `private, no-store`. Never return unpublished entries from a route without this guard.
- **CDN caching** (`cdn/cdn-purge.service.ts`): public published reads get `s-maxage=cdnCacheTtl()` (from `HttpCacheInterceptor`, which never overrides a `private` header) and `Cache-Tag`/`Surrogate-Key` = `np-all`, `np-ct-<id>` (set in the controller). `DynamicApiService.invalidateScope()` calls `CdnPurgeService.schedule()`, which batches tags for 2 s into a `cdn.purge` job (`CDN_PURGE_DRIVER` cloudflare/fastly/webhook). Purge-all uses the `np-all` tag, never zone-wide purge.
- **Read replica** (`DATABASE_REPLICA_URL`): `PrismaService.readReplica` is the replica client or `null`. Use it only for lag-tolerant public reads (via `DynamicApiService.readClient()`, which also honours the read-after-write window). Prisma clients are proxies — never return `this` from a `PrismaService` getter; it's the raw target without model accessors.
- **Indexed fields** (`indexed: true` in a schema field): `content-type/field-index.service.ts` keeps one partial expression index `entries_f_<ctId>_<field>` per flagged field, matching the SQL Prisma emits for JSON path filters. It runs `CREATE INDEX CONCURRENTLY` in the background and never throws.
- **Raw request body**: `express.json({ verify: keepRawBody })` (`common/raw-body.ts`, in `main.ts` and the e2e `createTestApp()`) keeps the bytes on `req.rawBody` for webhook signature checks — HMACs are over the body as sent, so never verify against re-serialised JSON.
- **Private content types**: `allowedMethods: []` closes a type to `/api/:type`, GraphQL and OpenAPI for every caller (admins still use `/api/entries`); the sitemap skips types that don't allow `read` (entries) or `list` (the list page).
- **Query strings** are parsed by `common/query-parser.ts` (qs). Express 5's default "simple" parser silently drops nested params like `where[a][eq]`; the e2e `createTestApp()` sets the same parser.
- **nginx**: `nginx/proxy.conf` is mounted at `/etc/nginx/snippets/` — never under `conf.d/` (nginx includes those at the http level, where `location` is invalid). `/api/realtime` uses an `ip_hash` upstream; restart nginx after changing the backend replica count.
- **E2E tests** (`npm run test:e2e` in `backend/`) wipe every table. `test/jest.setup.ts` loads `backend/.env.test` before `.env` and refuses non-local database hosts — put a throwaway `DATABASE_URL` in `.env.test`. It also blanks `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` so tests never send real email (`E2E_ALLOW_SMTP=1` overrides) — blank, not deleted, because the Prisma client re-loads `.env` and would restore a deleted key. E2E compiles transpile-only (`isolatedModules` in `test/jest-e2e.json`), so it doesn't type-check — `tsc --noEmit` does; client `.js` imports are mapped back to `.ts` there too.
- **`prisma db push` fails on this schema** (`cannot use column reference in DEFAULT expression`): `search_vector` is a generated column, which Prisma can only describe as a `dbgenerated` default. Use migrations (`migrate dev` / `migrate deploy`).
- **Field data migrations** (`content-type/field-migration.ts`): `PUT /content-types/:id` with `fieldMigrations { renames, convert, drop }` rewrites `entries.data` with one parameterised SQL `UPDATE` per step, in the same transaction as the schema update, then writes the content type again **after commit** — raw SQL is invisible to the operation hooks, and that second write is what refreshes the public cache, search index and GraphQL schema. Fields are paths — `title`, `group.sub` / `repeater.sub` (every row), `flexible.layout.sub`, and deeper (`blocks.hero.buttons.link.url`: each group/repeater adds one segment, each flexible field two) — named by the containers' new names; `locate()` walks them and `nestedTransform()` / `objectsAt()` build the SQL through every level; top-level renames run first. Layout renames are not migrated. The admin remembers loaded sub-field keys (`lib/schema-editor-keys.ts`); component updates turn their `fieldMigrations` into `<field>.<name>` paths per content type. `POST /content-types/:id/schema-impact` runs the same plan read-only. Conversions are SQL expressions in `conversionSql()`; NULL means "remove the key".
- **Schema changes need a migration.** `prisma db push` hides missing migrations — always check `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url <throwaway>` is empty.

### Relations & `?populate=`

Relation fields store the target entry's `publicId` (UUID), not its numeric id. A public GET resolves them only when asked: `GET /api/blog/my-post?populate=author`. `common/populate.util.ts` (`populateManyDeep` / `populateDeep`) supports comma-separated and dot-notation nested paths (`?populate=author,author.company`) up to `MAX_DEPTH=3`, batching into a single `findMany` per relation depth ($O(\text{depth})$ complexity). **Cache caveat**: requests with `populate` or `fields` must bypass the cache entirely (read *and* write) — the cache key ignores those params, so serving a cached raw entry to a `?populate` request returns un-resolved UUIDs. The dynamic-api service guards this with a `cacheable` check.

**Reverse fields** (`options.mappedBy`, `isReverseRelation()` in `fields/field.types.ts`) are relation fields that store nothing: `populateReverse` in `populate.util.ts` finds the entries whose `mappedBy` field points at each owner (one LATERAL query, newest `REVERSE_LIMIT`=100 per owner) — so callers must pass `ownerIds` (publicIds, parallel to the data list). `ContentTypeService.assertReverseFields` checks the other side exists; `DataValidator` rejects writes to them. Public reads pass `publishedOnly: true` so drafts never leak through `?populate`. Resolved related entries go out through `relatedRow()`: their data filtered by the **related** type's read rules (`readRole`, default public) and `contentType` cut to `{ id, name, displayName }` — never return the raw row. **Relation filters** (`?where[author][slug][eq]=…`) are resolved first by `common/relation-filter.util.ts` (max 1000 matching related entries) and become JSON equals / array_contains conditions.

### Advanced REST Query Engine & Filtering

`common/filter-query.util.ts` (`buildAdvancedWhere`) parses nested URL query parameters:
`?where[field][operator]=value` with full support for:
- Comparisons: `eq`, `ne`, `gt`, `gte`, `lt`, `lte`
- Pattern matching: `contains`, `startsWith`, `endsWith`
- Set operations: `in`, `notIn`
- Nullability: `null`, `notNull`
- Combinators: `OR`, `AND` logical branches
- PostgreSQL indexed full-text search (`?search=term`) with database-pushed `LIMIT ${limit} OFFSET ${skip}` pagination.

### Field-Level Security (RBAC/PBAC)

`common/field-security.util.ts` enforces:
- `filterUnauthorizedReadFields(schema, data, userRole)`: Strips non-authorized fields from public & authenticated API responses.
- `validateFieldWritePermissions(schema, incomingData, userRole)`: Throws `ForbiddenException` if a non-authorized role attempts to mutate protected fields.

### Modular Plugin Hook & Filter Bus

`plugin/plugin-hook-bus.ts` provides a global priority-ordered event and filter pipeline (`hookBus.on()`, `hookBus.emit()`, `hookBus.addFilter()`, `hookBus.applyFilters()`). Handler failures are caught and logged without aborting core database transactions. Exposed at `GET /api/plugins/hooks`.

Plugins talk to the core through a scoped **`PluginContext`** (`plugin/plugin-context.ts`): the plugin module imports `PluginContextModule.forPlugin(manifest)` and services inject `@InjectPluginContext()`. `ctx.on()` checks the manifest permission for the event (`EVENT_PERMISSIONS` in `plugin/plugin-permissions.ts`) and throws at startup if it's missing. Only `PluginVetoError` thrown from a before-hook propagates (422); every other hook error is swallowed. `PluginEnabledGuard` (global) 404s the controllers of a disabled plugin's root module and of modules only that plugin imports (`PluginModule.mapPluginControllers`). `GET /api/plugins` returns settings to admins only, with `password` fields masked as `SECRET_MASK`. Manifests may declare a `nodepress` semver range; incompatible plugins stay disabled. When adding a new way to write entries, emit the entry hooks with a `source` (see `EntriesService.emitForEntries`). Hook-added data keys must be snake_case — `normalizeDataKeys` lowercases them on save.

**Plugin directory**: `plugins-registry.json` at the repo root is the default directory (`PLUGIN_REGISTRY_URL`; its unit test validates the file — add new plugins there). `PluginRegistryController` must stay listed before `PluginApiController` (else `GET /plugins/:id` catches `/plugins/registry`). Installs download through `guardedGet` (`plugin/plugin-registry.ts`, SSRF-safe; relaxed in tests via `PluginRegistryService.downloadPolicy`), check the SHA-256, then use the normal upload review and signature policy.

**Uploaded plugins** (`plugin/plugin-loader.ts`, `plugin-package.ts`, `plugin-archive.ts`): admins upload a zip (`POST /api/plugins/packages`, `?dryRun=true` reviews) that is stored in `plugin_packages`. `AppModule` imports `pluginHostModule()` — a promise that loads bundled + uploaded plugins before Nest starts, unpacking packages into `PLUGINS_DIR` and patching `Module._resolveFilename` so plugin code gets `@nodepress/plugin-sdk` and `@nestjs/*`/Prisma/`rxjs` from the core (Jest uses `moduleNameMapper` + `modulePaths` instead). Install/update/delete take effect after a restart (`POST /api/plugins/restart` sends SIGTERM; a supervisor must start it again). `main.ts` calls `recordBootFailure()` when startup fails, which sets `loadError` on the uploaded package to blame so the next start skips it. Plugins are registered in `PluginModule`'s **constructor** — Nest runs a module class's `onModuleInit` after its providers', and `PluginService.onModuleInit` applies the saved on/off state. Signatures are Ed25519 over `packageMessage()`; the CLI (`cli/src/plugin.js`) has its own copy of the zip writer and signing and must stay in sync. e2e tests reboot with `createTestApp({ reloadPlugins: true })`.

### TypeScript Codegen & Next.js Live Preview

- CLI: `npx nodepress generate:types` outputs strongly-typed schemas in `frontend/types/nodepress.d.ts`.
- Next.js Draft Mode: `/api/draft` and `/api/disable-draft` handlers allow real-time live preview of drafts with HMAC-signed tokens.
- **Content languages** (`locales/`): `Setting.locales` + `defaultLocale`, served by `GET /api/locales` (cached 60 s; `PUT` clears it). Frontend code reads them through `lib/locales.ts` (`useLocales()`, `loadLocales()`, `localeLabel()`) — never hard-code a language list. Entries are linked as translations by `contentTypeId + slug`; the admin entries list returns `translations: string[]` per row. Public single reads take `?fallback=true` and set `Content-Language`; lists take it too and add default-locale entries with no visible translation. That uses `entry_slugs` (one row per content type + slug, filled by a Postgres trigger — never write it) through the `Entry.slugGroup` relation, so Prisma emits a subquery instead of a slug list.
- **Slugs and locales** go through `common/slug-locale.util.ts` (`assertValidSlug`, `canonicalLocale`) on every create path; on update only a changed slug is checked so legacy entries stay editable.
- **Typed GraphQL**: `graphql/content-schema.ts` builds the per-content-type types/queries onto the code-first schema; `ContentGraphqlService` passes `captureBase` as `transformSchema` and itself as Apollo's `gateway` so it can swap schemas at runtime (rebuild on any ContentType write via the operation hook, plus a fingerprint poll for other instances). Resolvers go through `DynamicApiService` (resolved lazily with `ModuleRef` — never import `DynamicApiModule` elsewhere, its wildcard routes must register last). Relation fields batch per request (`batch()` keyed by the Apollo context object).
- **Admin interface languages** (`use-intl`, not next-intl): `components/AdminIntlProvider.tsx` + `lib/i18n/`; messages in `messages/<locale>/<namespace>.json` collected by `messages/<locale>/index.ts`. Server render is English; the browser switches to the saved choice. Use `const t = useTranslations('ns')` with **one variable name per namespace in a file** (the checker matches `t(...)` calls to the namespace by variable name), ICU plurals for counts, `t.rich` for markup, and add every key to every language in `frontend/messages/` (en, fr, de, es, pt, it, nl, ja, zh — `lib/i18n/config.ts` + `lib/i18n/messages.ts` register them) — `node scripts/check-i18n.js` fails otherwise. Data (field labels, content type names, API errors) is never translated.
- **Public write API** (`POST/PUT /api/:type`) validates `data` with `DataValidator` (partial on update) and takes `status: draft|published` on create.
- **`client/`** is `@nodepress-cms/client` — not a workspace, zero dependencies, built with the repo's TypeScript (`npm test` in `client/` builds CJS + ESM, type-tests `test/types-check.ts`, runs `node --test`). Keep its query-string serializer in step with `common/query-parser.ts`; `test/client.e2e-spec.ts` runs it against the real API. Its version is checked with the other manifests.
- **CLI `mcp`** (`cli/src/mcp.js`): stdio MCP server over the public API; covered by `test/mcp.e2e-spec.ts` (spawns the CLI).
- **Field width**: a field may have `width: 'two_thirds' | 'half' | 'third'` (`FIELD_WIDTHS`, no value means full), checked at every level by `SchemaValidator`, and component copies carry it. It only lays out the admin entry form: `components/FieldWidth.tsx` has the six-column grid (`FIELD_GRID`, `fieldCell`) used by `SubFields` and `SchemaFormFields`, plus the editors' `FieldWidthSelect`. Don't drop it when an editor rebuilds a field (`buildSchemaField`, `fieldForSave`).
- **Editor layout on small screens**: the entry and content type editors use `components/SidePane.ts`. From `lg` the form and side pane (JSON, reference, live preview) split at a draggable percentage; below it the pane stacks above the form and starts closed. Whether the JSON preview is open is one choice shared by every editor (`lib/json-preview.ts` `useJsonPreviewOpen`, saved in `localStorage`): closed until someone opens it. Field rows wrap, the Content Types and Entries tables drop to their main columns below `md`, and the Components table below `lg`.
- **Content type order**: `ContentType.position` drives `findAll()` and so the Content Types and Entries pages and `GET /content-types`. `PUT /content-types/order` (every id exactly once, declared before `PUT :id`) writes it with raw SQL on purpose: no `updatedAt` change, no public cache flush, no GraphQL rebuild. It clears `ct:meta` itself. New and imported types go last; the order isn't in schema or site exports. The page shows the whole list without pagination unless searching, and only the whole list can be dragged. `components/SortableTableRow.tsx` is the drag row shared with the Components page.
- **Form order**: `Form.position` drives `GET /forms` and the Forms page (Sr. No. + drag, `SortableTableRow`; whole list unpaged unless searching). `PUT /forms/order` (every id exactly once, declared before `PUT :id`); new and imported forms go last; a site export carries it as `order.forms` (slugs).
- **Layout order**: `NestedLayouts` drags layouts with row ids kept only in the editor (never saved). Entries point at layouts by name, so moving one needs no data migration; `_key` moves with its field, so `nestedRenames` sees no rename. Fields in the content type editors, layouts and the entry form's sections and repeater rows (`useFieldArray.move`) all drag through `components/SortableItem.tsx`.
- **Conditional fields**: `field.condition { field, op, value }` points at a sibling (same level). `fields/field-condition.ts` (`conditionMet`, `hiddenFields`, `conditionErrors`) is mirrored by `frontend/lib/field-condition.ts` — keep them in step. Hidden fields are skipped only for `required`; the admin hides them with `withCondition()` (`components/ConditionalField.tsx`), and React Hook Form skips validation of unmounted inputs.
- **Nesting**: repeater, group and flexible fields may contain each other up to `MAX_NESTING` (3, `fields/schema.validator.ts`, mirrored in `frontend/components/NestedFieldsEditor.tsx`). Anything walking a schema or entry data must recurse (`mapSelectFields`, `sanitizeEntryData`, `normalizeSchemaNames`, `componentUses` stays top-level by design). Component references (`options.component`, layout `component`), inline components, reverse relations and indexes are top-level only — except a group/repeater with `options.component` directly in a layout of a top-level flexible field (`ComponentUse.subField`, migration path `flexible.layout.field.name`). The entry form renders container contents through `DynamicFormField` with a form path (`entries/SubFields.tsx`).
- **Components**: used four ways — group/repeater with `options.component` (top level, or as the field of a flexible layout), **inline** (top-level fields tagged `component: "<name>"`; a contiguous run with the same tag is one use, replaced at its first position) and **flexible layouts** with `component`. `ContentTypeService` runs `ComponentsService.expand()` before validating, so those fields are server-managed copies — never edit them directly. `componentUses()` is the single source for usage, export and propagation paths. Component updates go through `ContentTypeService.update` for each type using it. `ComponentsModule` must not import `ContentTypeModule` (it uses `ModuleRef` + a lazy import). The editors show component uses in schema order with the other fields — content types as rows of the Fields list (`ComponentFieldCard`/`InlineComponentBlock` in `components/ComponentFieldControls.tsx`; added by picking type **Component**, which opens `AddComponentDialog` and replaces that row), entries as boxes in place (`app/(admin)/pages/SchemaFormFields.tsx`). Duplicate keys are flagged with `lib/field-keys.ts`. The Components page order is `Component.position`, saved by dragging rows (`PUT /components/order`, every id exactly once; declared before `PUT :id`); it isn't part of schema or site exports, and imported components go last.
- **Section keys** (`common/section-keys.ts`): a flexible section may carry `_key` (snake_case, unique within the field; required on every section of a layout used more than once in the field; `DataValidator` 422s otherwise). Public REST reads with `?byKey=true` (off by default, so the response is the ordered list alone, like ACF; part of the list and slug cache keys) add `data.<field>_by_key` for top-level flexible fields — keyed sections, plus a layout used once under its layout name (explicit keys win a clash; never when a real field has that name); the WordPress importer names repeats `layout`, `layout_2`… (`autoSectionKeys` in `fitToSchema`); GraphQL block types expose `_key`, OpenAPI and `generate:types` document both. The entry editor sets it per section (`entries/FlexibleField.tsx`), and `lib/prune-entry-data.ts` cuts sections/groups/rows to their schema (plus `_id`/`_layout`/`_key`) for the JSON preview and on save.
- **Choice lists**: a select field may name `options.choiceList`. `ChoiceListsService.expand()` runs after component expansion in `ContentTypeService.expandComponents` (create, update, schema-impact, import) and, for components, in a `PrismaService.onOperation` hook on `Component` writes; it copies `choices` (values) and `choiceLabels` in, so readers only need `choices`. Never write the copied choices by hand. Editing a list propagates through `ContentTypeService.update`.
- **Live preview**: the address is `<Website address>/api/draft?token=…&slug=…&locale=…&type=<type path>`, built in `frontend/lib/site-address.ts` (`livePreviewTemplate`) from `GET /api/seo/site` — set once on the SEO page, off until it is. Page addresses in the editors use `entryAddress()` there, which mirrors `common/entry-url.ts`. An entry's own **Page URL** (`seo.path`, a path from `/`, `components/PageUrlField.tsx`) wins over the URL pattern everywhere (`pagePathOf()`; pass the entry's `seo` to `entryPath`/`entryUrl`) and goes to `/api/draft` as `&path=`. `ContentType.previewUrl` is legacy: still stored, validated (`content-type/preview-url.ts`) and exported, but no longer edited or used for the pane. `components/LivePreviewPane.tsx` posts `nodepress:preview` to the preview URL's origin only (never `'*'`) and accepts `nodepress:ready` / `nodepress:focus-field` from that origin and frame only; fields are wrapped in `data-np-field` on the entry edit page. Site side: `@nodepress-cms/client/preview` (`client/src/preview.ts`; `src/index.ts` imports `./preview.js` with the extension, which the e2e Jest config maps back to `.ts`).
- **`starters/`** (Next.js, Astro, Nuxt) are not workspaces, have no lockfiles, and depend on the published `@nodepress-cms/client` (`^1.7.0`) — bump that range when the client gains features they use.
- **OpenAPI** (`openapi/`): `setupContentDocs()` must run before `app.init()` or the `/:type/:slug` wildcard catches `/api/docs/content`. Field visibility comes from `field-security.util`; `openapi-lint.ts` is the structural check the tests use.
- **Site export / import** (`site-transfer/`): `GET /api/site/export` = `exportSchemas()` + every non-deleted entry grouped by type name + locales + forms (no submissions; `writeSiteEntries` snapshots an `EntryVersion` before overwriting changed data or status; `planForms()` matches by slug and updates in place, so submissions stay; actions hold email recipients and webhook headers, so the file stays private; webhooks match by name + URL and include their secrets, `active` in the dry run lists where they will send; redirects match by `from` through `RedirectsService.planSiteRedirects`, same loop and chain checks as the CSV import, no hit counts); `POST /api/site/import` runs `importSchemas` (dry run first), then `planEntries()` matches entries by type + slug + locale, keeps the bundle's `publicId` for new entries unless taken, and rewrites relation values (any string equal to a remapped publicId, at any depth) so relations survive. All or nothing on file problems; writes go through `EntriesService.writeSiteEntries` (hook `source: 'import'`). The import route has its own body parser (`site-import-body.ts`, `SITE_IMPORT_MAX_MB`, default 250) registered before the global 1 MB `express.json` in `main.ts` and the e2e `createTestApp()`. CLI `site:*` (`cli/src/site.js`) reuses `schema.js`'s client. Admin page `/site-transfer` (admin-only).
- **CLI `schema:*`** (`cli/src/schema.js`): pull writes the export without `exportedAt`, keys in a stable order; push sends only changed types/components and never deletes. Export/import use `FullAccessKeyOrJwtGuard` (an API key needs `all` access to `["*"]`) — use it for other site-wide admin routes that tooling calls; `JwtOrApiKeyGuard` only checks keys against `:type`.
- **Redirects** (`redirects/`): `from` is normalized by `redirect-path.ts` (path lowercased, trailing slash dropped, query matched only when part of `from`); loops and chains over 5 are refused at write time. `EntriesService.update` calls `entrySlugChanged`; resolve lookups are cached under `redirects:` (cleared on every write) and hit counts are buffered and flushed every 10 s with raw SQL.
- **WordPress import** runs as the `import.wordpress` job; ACF field groups become real fields (`importer/acf.ts`: location rules → post types, options pages → their own content types, flat meta → nested group/repeater/flexible values; serialized PHP read by `importer/php.ts`). Relation values are `{ __wp_ref }` placeholders until every post has a publicId; `fitToSchema` fits all data to the existing type so a write never fails validation, and `mediaUrlRewriter` rewrites media URLs in every string. `test/wordpress-file.e2e-spec.ts` imports a real export (`WXR_FILE=…`, opt-in); the uploaded XML waits in `uploads/.cache/imports` (shared `uploads/` needed across instances). Entries go through `EntriesService` with hook `source: 'import'`. Optional extras are planned in `wxr.ts` `buildImportPlan(doc, options)`; `plan.schemas` is the creation order (`wp_author` → post types → `wp_comment`) and the job passes publicIds forward.
- **Server settings**: `SMTP_HOST` set → email from env (read-only in the UI); otherwise `MailService` loads `Setting.mail` and `configure()` swaps the transporter live. Storage is chosen once at boot in `media.module.ts` (`STORAGE_DRIVER` env, else `Setting.storage`, else local) — a change needs a restart (`activeStorageDriver()` reports what's running).
- **Rich-text editor** (`components/RichTextEditor.tsx`, TipTap 3): Link/Underline are configured through `StarterKit.configure({ link, underline })` — adding the extensions separately creates duplicates. Keep `trailingNode: false` (it would append an empty `<p></p>` to every saved body), `shouldRerenderOnTransaction: true` (the toolbar reads `isActive()` during render), `onMouseDown={e => e.preventDefault()}` on toolbar buttons, and `{ emitUpdate: false }` on programmatic `setContent`.
- **Next.js 15**: route `params`/`searchParams` in server components are Promises (`const params = await props.params`), as are `cookies()`, `headers()` and `draftMode()`. `next/image` is unused and `images.unoptimized` keeps the `/_next/image` optimizer off.

### Auth system

- **JWT access tokens** via `@nestjs/passport` + `passport-jwt`. Token sent as `Authorization: Bearer <token>`, lifetime `JWT_EXPIRES_IN` (default 7d).
- **Passwords and secrets at rest** (`auth/password.ts`, `auth/token-hash.ts`, `auth/totp-secret.ts`): passwords are bcrypt cost 12 through `hashPassword`/`verifyPassword` (a login rehashes older, cheaper hashes); random never-known passwords (invites, SSO, imported users) use `unusablePasswordHash()`. Every place a person picks a password calls `assertAcceptablePassword(password, email)` (8–128 characters, not common, not the email, not in a known breach via the HIBP range API — `PASSWORD_BREACH_CHECK`, off in tests, allowed if unreachable). Refresh tokens, reset/invite tokens and API keys are stored as `hashToken()` (`sha256:<hex>`) and looked up by it — never store or compare the raw value; `ApiKey.prefix` is what the list shows. 2FA secrets are sealed with `common/secret-box.ts`; read them with `readTotpSecret()` (it still accepts legacy plain ones, which `AuthService.onModuleInit` seals).
- **Access tokens can be cancelled**: they carry `sv` = `User.sessionVersion`, and every Bearer check compares it with `isCurrentSession()` (`auth/access-token.ts`). Password change/reset, 2FA on/off, `POST /auth/logout-all` and `npm run reset-password` increment it. Sign new access tokens only with `AuthService.signAccessToken()`.
- **Only access tokens log in.** `JWT_SECRET` also signs the 2FA temp token (`purpose: '2fa_pending'`), the OIDC state cookie and preview tokens (`sub: 'preview'`). Anything that verifies a Bearer token itself must check `isAccessTokenPayload()` and, after loading the user, `isCurrentSession()` (`auth/access-token.ts`), as `JwtStrategy`, `JwtOrApiKeyGuard`, `StageAccessGuard` and the realtime gateway do — otherwise a password alone signs in past 2FA. For optional login use `OptionalJwtAuthGuard` (REST) or `GqlJwtOptionalGuard` (GraphQL), both on the JWT strategy.
- **Anonymous schema reads** (`GET /content-types`, GraphQL `contentTypes`) get `content-type/public-view.ts`: types open to the public API, `publicReadFields`, no `previewUrl`.
- **Refresh tokens**: login also sets an HttpOnly cookie `np_refresh` (30 days, `RefreshToken` model). `POST /api/auth/refresh` exchanges it for a new access token and **rotates** the refresh token (old one deleted); `POST /api/auth/logout` invalidates and clears it.
- **API Keys** via `X-API-Key` header. Two guards:
  - `ApiKeyGuard` — API key only (used on `api-keys` management routes? No — those use JWT)
  - `JwtOrApiKeyGuard` — accepts either JWT or a write/all API key. Used on dynamic-api write routes.
- **Per-key rate limiting** via `ApiKeyRateLimitInterceptor` (global): read=120 req/min, write=60 req/min, all=120 req/min. Returns `X-RateLimit-Limit/Remaining/Reset` headers. JWT requests are exempt.
- **Setup flow**: `POST /api/auth/register` only works when zero users exist. After setup, it returns 409. Frontend `/setup` page checks `GET /api/auth/setup-status` on load.
- **Team onboarding is invite-only**: `POST /api/users` (admin) takes **email + role, no password** — it creates the account with a random unusable password and emails a "Set your password" link (`UsersService.create` → `issueInviteToken`, 7-day token reusing `PasswordResetToken`). The user sets their own password at `/reset-password`. `POST /api/users/:id/invite` resends. When SMTP is not configured, both endpoints return `inviteUrl` in the response so the admin can deliver the link manually (the admin UI copies it to the clipboard).
- **Single sign-on** (`auth/oidc.service.ts`, `oidc.controller.ts`): OIDC code flow + PKCE; state/nonce/verifier ride in the signed HttpOnly `np_oidc` cookie (path `/api/auth/oidc`). The default redirect URI is `<SITE_URL>/api/auth/oidc/callback` — through the admin's own `/api` proxy, so the cookie comes back on the same host. The callback redirects to `/sso-callback#code=…` (one-time code in the fragment, 60 s, single use via `AppCacheService`), which `POST /auth/oidc/exchange` swaps for `AuthService.createSession()`. Verify ID tokens with `jwt.verifyAsync(token, { secret: keyObject, algorithms: [asymmetric only] })` — `@nestjs/jwt` ignores a per-call `publicKey` when the module has a `secret`.
- Login page redirects to `/setup` if `{ required: true }`.
- **Custom roles** (`roles/`, `Role` model): `JwtStrategy` returns `role: <base role>` plus `customRole: <name>`, so `@Roles()` and the frontend see the base role (editor/contributor/viewer). Content permission checks must call `permissions.can(req.user.customRole ?? req.user.role, …)` (or `assertCanTypes` / `assertCanEntries` / `assertCanContentType`, which the REST bulk routes and GraphQL entry mutations use); field rules take a `FieldAccessRole` — pass `req.user` so custom roles match, `undefined` for public reads; `PermissionsService.can()` falls back from a custom role to its base role's rows, then defaults, and an unknown role reads as viewer. `JwtOrApiKeyGuard` applies these checks to JWT writes on the public API. Admin **reads** check `read` too: one entry or one type with `assertCanEntries`/`assertCanContentType`, lists and counts narrowed by `PermissionsService.allowedContentTypes(user, 'read')` (null = admin, every type), `?populate=` paths through `readablePopulate()` — never return entries of a type the role can't read. The admin reads roles through `lib/custom-roles.ts` — don't hard-code the role list.
- **Module access** (`roles/access-modules.ts` `CORE_MODULES`, `roles/access.service.ts`, `role_access` table): each role has `none`/`view`/`edit` per admin module; unsaved modules follow the base role's defaults, plugin modules come from enabled manifests' `adminModules`, and the `content` level is derived from the `Permission` rows (never stored in `role_access`). Guard admin routes with `@Access(module, 'view' | 'edit')` (checked by `RolesGuard`, which needs `JwtAuthGuard` first) — not `@Roles('admin', 'editor')`; keep `@Roles('admin')` only for what must stay admin-only (roles, permissions, plugin packages/restart, purge). Levels are cached under `access:` for 60 s — anything writing roles, permissions or `role_access` calls `AccessService.invalidate()` / `invalidatePrefix('access:')`. `/auth/me` returns `access`; the frontend reads it via `lib/use-access.ts` (`canView`/`canEdit`/`canContent`) and `lib/access.ts`, which middleware also imports (no React there). Settings pages wrap their form in `ReadOnly` for view-only roles. Users → Edit for non-admins is limited by `UsersService.assertMayManage`.

### Frontend routing (Next.js App Router)

Four route groups:
- `(auth)` — `/login`, `/setup` — no layout wrapper
- `(admin)` — protected by middleware + sidebar layout: `/` (dashboard), `/content-types`, `/components`, `/pages` (entries; old `/entries/*` addresses redirect there in `next.config.js`), `/releases`, `/redirects`, `/media`, `/api-keys`, `/forms` (+ `/[id]/submissions`), `/webhooks` (+ `/deliveries`), `/jobs`, `/plugins` (Installed / Browse), `/users` (+ `/permissions`, `/roles`), `/audit-log`, `/import`, `/site-transfer` (admin-only), `/server-settings`, `/brand` (admin-only)
- `(docs)` — `/docs` — the in-app documentation page
- `(public)` — `/[type]`, `/[type]/[slug]` — server components, fetch from `BACKEND_URL` directly

**Middleware** (`middleware.ts`) protects the `ADMIN_PATHS` list (keep it in sync when adding an admin page). Which roles may open a page comes from module access: `lib/access.ts` maps paths to modules (`PATH_MODULES`, longest prefix; `ADMIN_ONLY` for admin-only pages) and marks create/edit pages as needing edit (`EDIT_PATTERNS`), read against the `np_access` cookie that `AuthContext` writes from `/auth/me` — add new admin pages there too. Sidebar items are filtered with the same map. Public routes and `/setup` pass through freely; already-logged-in users are redirected away from `/login` and `/setup`.

**API proxy**: `next.config.js` rewrites `/api/*`, `/uploads/*` and `/graphql` → `BACKEND_URL`. This only works client-side. Server components must use `BACKEND_URL` env var directly. Socket.io (`lib/useRealtimeEvents.ts`, `lib/useEntryPresence.ts`, both via `lib/realtime-socket.ts`) bypasses the proxy and connects to `${NEXT_PUBLIC_API_URL}/realtime` (falling back to the page origin). The `/realtime` namespace must be in the URL — the bare URL joins `/`, which connects but receives nothing.

**Changing the backend PORT** needs no other edits in local dev, via three cooperating pieces:
- `next.config.js` `resolveBackendUrl()` — when `BACKEND_URL` is unset or points at localhost, it reads `PORT` from `../backend/.env` (so a stale `.env.local` loses). For a local backend only, it inlines `BACKEND_URL` / `NEXT_PUBLIC_BACKEND_URL` / `NEXT_PUBLIC_API_URL` into the build. A remote URL is never inlined, because it may be a Docker-internal hostname.
- `config/env.ts` — outside production, an unset or localhost `APP_URL` is rewritten to `http://localhost:${PORT}` (media URLs follow).
- `main.ts` CORS — outside production, any `localhost`/`127.0.0.1` origin is allowed. In production only `CORS_ORIGIN` entries are allowed (`*` sends a literal wildcard). Disallowed origins get no CORS headers, not an error. The Socket.io gateway (`realtime.gateway.ts`) shares the same rules via `common/cors-origin.ts`.

**Auth storage**: JWT stored in cookie `np_token` (readable by middleware server-side). User object in `localStorage`. `lib/axios.ts` reads `Cookies.get('np_token')` for the `Authorization` header.

### Dynamic form field system

Entries use a schema-driven form. Field types and their renderers:

| Type | Renderer |
|---|---|
| `text` | `Input` |
| `textarea` | `Input.TextArea` |
| `richtext` | `RichTextEditor` (TipTap, loaded via `next/dynamic` with `ssr: false`) |
| `number` | `InputNumber` |
| `boolean` | `Switch` (uses `valuePropName="checked"`) |
| `select` | `Select` with options from field config |
| `image` | `MediaPickerModal` — upload (`POST /api/media/upload`) or pick from the media library; stores the selected URL |
| `relation` | picks a related entry; stores its `publicId` (UUID). `options: { relatedContentType, cardinality: 'one' \| 'many' }`. Resolve via `?populate=` |
| `color` | color picker |
| `link` | `LinkField` — dialog with URL, link text, new tab and a search of existing entries (`GET /entries?sort=recent`); value `{ url, title?, target? }` like ACF's Link. Rules in `fields/link.ts`, mirrored by `frontend/lib/link.ts` (schemes allowed: http(s), mailto, tel, sms). Pass it to React Hook Form wrapped as `{ target: { value } }` — RHF treats any object with a `target` key as an event |
| `date` / `datetime` | date / date-time picker |
| `json` | raw JSON editor |
| `repeater` | `RepeaterField` — `Form.List` with sub-fields |
| `flexible` | `FlexibleField` — `Form.List` + `useWatch` per item for layout switching |
| `group` | nested fixed group of sub-fields |

The canonical list lives in `backend/src/fields/field.types.ts` (`SIMPLE_FIELD_TYPES` + `COMPLEX_FIELD_TYPES`) — add new types there first.

Slug auto-generation: watches the first `text`/`textarea` field. Stops auto-generating once the user manually edits the slug field (`slugManualRef`). The slug is editable when editing an existing entry (with a warning that changing it breaks existing links/SEO); the backend (`PUT /entries/:id`) accepts a new slug and validates uniqueness per content type + locale.

### Media uploads & storage

Multer saves the incoming file to `backend/uploads/` first. Allowed types: `image/jpeg`, `image/png`, `image/gif`, `image/webp`, `image/svg+xml`, `application/pdf`, `video/mp4`. Max `MEDIA_MAX_MB` (default 250; `media/upload-limits.ts`, also each WordPress import media file; website visitors' form files use `FORM_FILE_MAX_MB`, default 100, and the WordPress `.xml` itself `WP_IMPORT_MAX_MB`, default 250). **SVGs** are rebuilt from an allowlist by `media/svg-sanitize.ts` in `processUpload` (no script, handlers, outside references or entity declarations), never rasterized (`/transform` redirects to the file), and served from `/uploads` with a script-blocking CSP. Filenames: `{timestamp}-{8-random-hex}{ext}`. Optimizable images are run through Sharp (resize + a **WebP sibling**), then a `Media` row records the URLs/dimensions.

**Pluggable storage** (`media/adapters/`, selected in `media.module.ts` by `STORAGE_DRIVER`):
- `local` (default) — bytes stay on disk in `backend/uploads/`; URL is `${APP_URL}/uploads/<file>` served by the backend.
- `s3` — `S3StorageAdapter` streams to any S3-compatible endpoint (AWS, Cloudflare R2, DigitalOcean Spaces, MinIO, B2), deletes the local temp file, and returns the bucket/CDN URL. The constructor **throws at boot** if `STORAGE_S3_BUCKET`/`ACCESS_KEY`/`SECRET_KEY` are missing — no silent fallback. R2/MinIO need `STORAGE_S3_ENDPOINT`; `STORAGE_S3_PUBLIC_URL` overrides the public base. Note R2 ignores the `public-read` ACL the adapter sets — its bucket must be made public separately.

- `r2` — the same `S3StorageAdapter`, with the endpoint built from the account ID, region `auto`, no object ACL and a required public URL (R2's API address doesn't serve files). An R2 set up earlier as `s3` keeps working; the admin opens it as R2.
- `imagekit` — `ImageKitStorageAdapter` over ImageKit's REST API (no SDK); delete looks the file up by name because ImageKit deletes by its own id. Only the fixed `upload.imagekit.io` / `api.imagekit.io` hosts get the private key, never the typed URL endpoint. Saved settings → adapter lives in `media/adapters/storage-config.ts`.

**Local + cloud storage together** (`media/media-storages.ts`, `MEDIA_STORAGES`): the server's disk (`LocalStorageAdapter`) is always available, plus the cloud storage (STORAGE_DRIVER or saved), if any; `STORAGE_ADAPTER` is where *new uploads* go (`STORAGE_UPLOADS_TO` / saved `uploadsTo`, default cloud). `locate(media)` says `local` / `cloud` / `other` by comparing `url`/`webpUrl` with each adapter's `getUrl()` (the media list returns it as `storage`); deletes go through `adapterAt(locate(...))`, and `/transform` only fetches originals from the cloud storage (never a link a record merely holds). Boot state: `media/storage-state.ts` (`activeStorageDriver` = uploads, `activeCloudDriver`). **Moving files** (`media/media-move.service.ts`, pure helpers in `media-move.ts`; `GET`/`POST /api/server-settings/storage/move` for the whole library, `GET /api/media/storage` + `POST /api/media/storage/move` with `filenames` for a selection, `to: local|cloud`, `removeOld`): copies each file not at the target under the same name (local source = `uploads/<file>`, else `safeDownload` of the old link; `MEDIA_MOVE_ALLOW_PRIVATE` / `downloadPolicy` for private hosts), then `replaceLinks` in entries (data + SEO, via Prisma with `updatedAt` kept so hooks refresh caches), `entry_versions` and Setting brand/seo/consent, updates the Media row, and only then (removeOld) deletes the old copy, from local or the cloud storage only. Runs as a chain of `media.move` jobs (25 files / 40 s each; the newest job's payload is the run's progress, `ids` limits it to a selection — keep it in the same `id` filter as `afterId`); one run at a time (transaction advisory lock). Never hands an original to a remote adapter's `save()` (it deletes the file it uploads) — it stages a copy in `uploads/.cache/moving`. `Media.alt`/`title` are edited in the admin's Details sheet (`PUT /media/:filename/details`).

**Production note**: `local` disk is ephemeral on PaaS (App Platform, containers without a volume) — a redeploy wipes `uploads/` while `Media` rows survive, breaking every image. Use `s3` or a persistent volume in production. (The Postgres DB is unaffected — it's an external managed service, not on the app filesystem.)

**On-the-fly transforms** (`media/image-transform.service.ts` + pure helpers in `image-transform.ts`): `GET /api/media/:file/transform` snaps `w`/`h` to `SIZE_BUCKETS` and `q` to steps of 10 so variants per image stay bounded — never accept raw sizes into the cache key. Encodes go through a concurrency gate (`IMAGE_TRANSFORM_CONCURRENCY`, 503 past 50 waiting); variants live in `uploads/.cache/variants` (S3 originals in `.cache/sources`), touched on hit and pruned nightly. `Media.focalX/focalY` drive `fit=cover` crops; the `fp=` query param only pins the URL for caching.

Path-traversal is blocked: deletes reject filenames containing `/`, `\`, or `..` and reduce everything to `basename()`.

### API key permissions shape

```json
{ "access": "read" | "write" | "all", "contentTypes": ["blog", "pages"] | ["*"] }
```

`JwtOrApiKeyGuard` enforces: read keys blocked on write routes; content-type-restricted keys blocked for non-matching `req.params.type`.

---

## Documentation maintenance

**The docs site** is `docs/` — an Astro Starlight site (Markdown pages in `docs/src/content/docs/<section>/`, sidebar in `docs/astro.config.mjs`, deployed by Vercel to https://nodepress-docs.vercel.app (project Root Directory `docs`, builds on push to `main`); `cd docs && npm run dev` / `npm run build`). It is not a workspace and has its own lockfile. `<!-- screenshot: … -->` comments mark where screenshots will go. Check examples against the code — the server expects `options.subFields` / `options.layouts`, and image fields store `{ url, alt }`.

The in-app page `frontend/app/(docs)/docs/page.tsx` (`/docs`) only shows the install's own endpoints (live, from `GET /api/content-types`), a short quick reference and links to every docs-site page (`TOPICS` — keep it in step with the docs sidebar when pages are added or renamed).

**Whenever a product change is made, update the docs site to reflect it.** This includes:

- Adding a new field type → `content-modeling/fields.md`
- Adding/changing/removing an API endpoint → the API page and `reference/api-endpoints.md`
- Adding a new feature (duplicate, export/import, drag-and-drop, etc.) → the relevant page, or a new one (add it to `TOPICS` on the in-app page)
- Changing how slugs, names, or keys are normalized → the relevant explanation
- Adding a new admin page or nav item → the relevant page
- Changing media upload limits or allowed file types → `content/media.md`
- Any change to API key permissions or behaviour → `access-control/api-keys.md`
- A new environment variable → `reference/environment-variables.md`

---

## Key conventions

- **API errors in toasts**: use `apiErrorMessage(err, fallback, schema?, data?)` (`lib/api-error.ts`), not `err.response.data.message` alone — a `422` from `DataValidator` carries the real reasons in `errors`, and with the content type's schema their paths read as field labels (`Sections #2 (Faq) › Items #4 › Category: …`). A disabled button gets no hover (`disabled:pointer-events-none`), so put its reason on a wrapping `<span title>`.
- **Selects** (`components/ui/select.tsx`): the `Select` wrapper builds Base UI's `items` map from the `<SelectItem>` children it renders, so `<SelectValue />` shows labels. Items rendered inside another component aren't visible to it — pass `items` explicitly there. Don't draw your own label next to `<SelectValue />`; it already renders the item's content.
- **Content type names** are always stored lowercased and snake_cased. The dynamic API normalizes `typeName.toLowerCase()` so `/api/Blog` resolves to content type `blog`.
- **Prisma `^6.19`** — not v7+. The v7 datasource `url` field syntax breaks this project. Prisma 6 removed `$use`: `PrismaService`'s constructor returns a `$extends` client whose query extension runs the hooks added with `onOperation()` (the extended client's prototype chain reaches the service, so its methods work, but `instanceof PrismaService` is false). `Bytes` fields are `Uint8Array`, not `Buffer` — wrap reads in `Buffer.from()`.
- **`@IsOptional()` on DTO optional fields** — required because `ValidationPipe` runs with `forbidNonWhitelisted: true`. Any field without a decorator causes a 400 error.
- **`DynamicApiModule` imports both `ApiKeysModule` and `AuthModule`** — needed because `JwtOrApiKeyGuard` (provided in `ApiKeysModule`) depends on `JwtService` which comes from `AuthModule`'s exported `JwtModule`.
- **Frontend `tsconfig.json` excludes `src/` and `vite.config.ts`** — leftover Vite files that must not be compiled by Next.js.
- **Brand** (name, logo, accent color) is a server-side singleton (`Setting` model, `GET/PUT /api/brand`), edited at `Settings → Brand` (`/brand`, admin-only) and shared app-wide via `BrandProvider` (`context/BrandContext.tsx`) — it drives the admin sidebar, browser title/favicon, login/setup pages, the accent color (`--brand` CSS var), and form-submission emails. The site name entered at setup seeds the brand (a PUT after first registration). (Legacy `np_site_name` localStorage was removed.)
- **Theme overrides**: the `Setting` model also holds optional `buttonColor`/`inputColor` (nullable hex). `BrandProvider` converts hex → HSL triplet (`lib/color.ts`, since shadcn tokens are stored as `H S% L%`) and injects `--primary`/`--primary-foreground` (button, with auto-contrast text) and `--input`/`--ring` (input border + focus ring) onto `documentElement` at runtime; `null` removes the override so the built-in theme default applies. Edited in the **Theme** card on `/brand`.
