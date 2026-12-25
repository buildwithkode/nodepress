import { z } from 'zod';

const EnvSchema = z.object({
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid URL'),
  DATABASE_REPLICA_URL: z.string().url('DATABASE_REPLICA_URL must be a valid URL').optional(),
  JWT_SECRET:      z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN:  z.string().default('7d'),
  PORT:            z.coerce.number().default(3000),
  NODE_ENV:        z.enum(['development', 'production', 'test']).default('development'),

  // CORS_ORIGIN is required — no silent localhost fallback in production.
  // Supports comma-separated origins: "https://app.com,https://staging.app.com"
  CORS_ORIGIN: z.string().min(1, 'CORS_ORIGIN is required'),

  LOG_LEVEL:      z.enum(['debug', 'info', 'warn', 'error']).optional(),
  STORAGE_DRIVER: z.enum(['local', 's3', 'r2', 'imagekit']).default('local'),
  // With a cloud STORAGE_DRIVER: where new uploads go. "local" keeps them on this server and the cloud storage is only used for files moved there.
  STORAGE_UPLOADS_TO: z.enum(['cloud', 'local']).default('cloud'),
  APP_URL:        z.string().url().optional(),
  SITE_URL:       z.string().url().optional(),

  // Redis — optional, validated if present
  REDIS_URL: z.string().url().optional(),

  // Express `trust proxy` — which upstream proxies may set X-Forwarded-For.
  // Default trusts private-network hops only (Docker nginx, k8s ingress), so
  // req.ip is the real client and per-IP rate limits/audit logs work, while a
  // directly exposed server can't be spoofed. Behind a CDN that terminates on a
  // public IP (e.g. Cloudflare → nginx), set a hop count such as "2".
  TRUST_PROXY: z.string().default('loopback, linklocal, uniquelocal'),

  // Single-process mode (the server zip): the built admin's folder. The API then
  // serves the admin on its own port too — see admin-host.ts.
  NODEPRESS_ADMIN_DIR: z.string().optional(),

  // S3 — required when STORAGE_DRIVER=s3 (must match what s3.adapter.ts reads)
  STORAGE_S3_BUCKET:      z.string().optional(),
  STORAGE_S3_REGION:      z.string().optional(),
  STORAGE_S3_ACCESS_KEY:  z.string().optional(),
  STORAGE_S3_SECRET_KEY:  z.string().optional(),
  STORAGE_S3_ENDPOINT:    z.string().optional(),
  STORAGE_S3_PUBLIC_URL:  z.string().optional(),

  // R2 — STORAGE_DRIVER=r2 uses the keys above, plus its account id (or STORAGE_S3_ENDPOINT)
  STORAGE_R2_ACCOUNT_ID:  z.string().optional(),

  // ImageKit — required when STORAGE_DRIVER=imagekit (must match what imagekit.adapter.ts reads)
  STORAGE_IMAGEKIT_PRIVATE_KEY:  z.string().optional(),
  STORAGE_IMAGEKIT_URL_ENDPOINT: z.string().optional(),
  STORAGE_IMAGEKIT_FOLDER:       z.string().optional(),

  // Sentry — optional
  SENTRY_DSN: z.string().url().optional(),

  // Key for secrets saved in the database (SMTP password, S3 secret). Defaults to JWT_SECRET.
  SETTINGS_SECRET: z.string().min(32).optional(),

  // Search: 'postgres' (built-in full-text index) or 'meilisearch' (MEILISEARCH_URL).
  SEARCH_DRIVER: z.enum(['postgres', 'meilisearch']).default('postgres'),
  MEILISEARCH_URL: z.string().url().optional(),
  MEILISEARCH_KEY: z.string().optional(),
  MEILISEARCH_INDEX: z.string().default('nodepress_entries'),

  // AI assistant (admin: generate content types, draft entries). Off unless set.
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-opus-5-5'),

  // SMTP — optional
  SMTP_HOST:   z.string().optional(),
  SMTP_PORT:   z.coerce.number().default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false'),
  SMTP_USER:   z.string().optional(),
  SMTP_PASS:   z.string().optional(),
  SMTP_FROM:   z.string().optional(),

  // Metrics endpoint bearer token — optional
  METRICS_TOKEN: z.string().optional(),

  // Captcha — optional spam protection for public form submissions
  // CAPTCHA_PROVIDER: 'turnstile' (Cloudflare) | 'hcaptcha' | 'recaptcha'
  // CAPTCHA_SECRET_KEY: server-side secret from your captcha provider dashboard
  CAPTCHA_PROVIDER:   z.enum(['turnstile', 'hcaptcha', 'recaptcha']).optional(),
  CAPTCHA_SECRET_KEY: z.string().optional(),

  // Audit log retention in days — default 90
  AUDIT_LOG_RETENTION_DAYS: z.coerce.number().int().positive().default(90),

  // Background queues — webhook deliveries (webhook_deliveries) and jobs such as
  // form actions (jobs), both claimed with SKIP LOCKED. Every instance runs the
  // workers unless QUEUE_WORKER=false (e.g. API-only replicas).
  QUEUE_WORKER:        z.enum(['true', 'false']).default('true'),
  QUEUE_POLL_MS:       z.coerce.number().int().positive().default(1000), // how often an idle worker checks for due work
  WEBHOOK_CONCURRENCY: z.coerce.number().int().positive().default(10),   // webhook deliveries in flight per instance
  JOB_CONCURRENCY:     z.coerce.number().int().positive().default(5),    // jobs (form emails/webhooks…) in flight per instance
  // Webhooks and form webhook actions refuse private, loopback and metadata
  // addresses (SSRF). Set true when they call services on your own network.
  WEBHOOK_ALLOW_PRIVATE: z.enum(['true', 'false']).default('false'),

  // Single sign-on via OpenID Connect (auth/oidc.service.ts) — Google,
  // Microsoft Entra ID, Okta, Auth0, Keycloak… Enabled when OIDC_ISSUER is set.
  OIDC_ISSUER:          z.string().url().optional(),   // e.g. https://accounts.google.com
  OIDC_CLIENT_ID:       z.string().optional(),
  OIDC_CLIENT_SECRET:   z.string().optional(),
  OIDC_PROVIDER_NAME:   z.string().default('SSO'),     // login button label: "Continue with <name>"
  OIDC_SCOPES:          z.string().default('openid email profile'),
  OIDC_REDIRECT_URI:    z.string().url().optional(),   // default: <SITE_URL>/api/auth/oidc/callback (through the admin's /api proxy)
  OIDC_ALLOWED_DOMAINS: z.string().optional(),         // comma-separated email domains; empty = any
  OIDC_AUTO_CREATE:     z.enum(['true', 'false']).default('false'), // create unknown users (else invite-only)
  OIDC_DEFAULT_ROLE:    z.enum(['admin', 'editor', 'contributor', 'viewer']).default('viewer'),
  OIDC_ROLE_CLAIM:      z.string().optional(),         // e.g. "groups" or "roles"
  OIDC_ROLE_MAP:        z.string().optional(),         // e.g. "cms-admins:admin,cms-editors:editor"

  // Upload and import size limits in MB (media/upload-limits.ts, site-transfer/site-import-body.ts).
  MEDIA_MAX_MB:       z.coerce.number().positive().max(1024).optional(), // media upload / WordPress media; default 250
  FORM_FILE_MAX_MB:   z.coerce.number().positive().max(1024).optional(), // a website visitor's form file; default 100
  SITE_IMPORT_MAX_MB: z.coerce.number().positive().max(1024).optional(), // site export import; default 250
  WP_IMPORT_MAX_MB:   z.coerce.number().positive().max(1024).optional(), // WordPress .xml import; default 250

  // On-the-fly image transforms (media/image-transform.service.ts)
  IMAGE_TRANSFORM_CONCURRENCY: z.coerce.number().int().positive().optional(), // default 2
  IMAGE_VARIANT_CACHE_MB:      z.coerce.number().int().positive().optional(), // default 2048

  // CDN in front of the public API. Public published reads carry Cache-Tag /
  // Surrogate-Key headers; on writes the matching tags are purged.
  CDN_PURGE_DRIVER:         z.enum(['none', 'cloudflare', 'fastly', 'webhook']).default('none'),
  CDN_CACHE_TTL:            z.coerce.number().int().nonnegative().optional(), // s-maxage; default 3600 with a purge driver, 30 without
  CLOUDFLARE_ZONE_ID:       z.string().optional(),
  CLOUDFLARE_API_TOKEN:     z.string().optional(),   // needs Zone → Cache Purge permission
  FASTLY_SERVICE_ID:        z.string().optional(),
  FASTLY_API_TOKEN:         z.string().optional(),   // needs purge_select scope
  CDN_PURGE_WEBHOOK_URL:    z.string().url().optional(),
  CDN_PURGE_WEBHOOK_SECRET: z.string().optional(),   // signs the body: X-NodePress-Signature: sha256=<hmac>

  // Public form submission guardrails — abuse protection for nested payloads.
  // Applied to every POST /api/submit/:slug before validation.
  FORM_MAX_DEPTH:         z.coerce.number().int().positive().default(3),      // max object/array nesting
  FORM_MAX_ARRAY_ITEMS:   z.coerce.number().int().positive().default(100),    // max items in any array field
  FORM_MAX_FIELDS:        z.coerce.number().int().positive().default(200),    // max total fields after flattening
  FORM_MAX_PAYLOAD_BYTES: z.coerce.number().int().positive().default(102400), // max JSON body size (~100 KB)

  // ─── Plugin uploads (admin → Plugins → Upload plugin) ───────────────────────
  // signed: only packages signed by a key in PLUGIN_TRUSTED_KEYS; unsigned: any
  // valid package (with a warning); off: no uploads or deletes (installed ones still load).
  PLUGIN_UPLOADS:       z.enum(['signed', 'unsigned', 'off']).default('signed'),
  PLUGIN_TRUSTED_KEYS:  z.string().optional(),   // comma-separated Ed25519 public keys (base64url), see `plugin keygen`
  PLUGIN_MAX_UPLOAD_MB: z.coerce.number().int().positive().default(25),
  PLUGINS_DIR:          z.string().optional(),   // where packages are unpacked; default backend/.plugins
  // Plugin directory (admin → Plugins → Browse). Empty string turns it off.
  PLUGIN_REGISTRY_URL:  z.string().default('https://raw.githubusercontent.com/buildwithkode/nodepress/main/plugins-registry.json')
    .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'PLUGIN_REGISTRY_URL must be an http(s) URL or empty'),

  // Redirects: a 301 from an entry's old public path when its slug changes (redirects/redirects.service.ts)
  REDIRECTS_ON_SLUG_CHANGE: z.enum(['true', 'false']).default('true'),
});

function validateEnv(raw: NodeJS.ProcessEnv) {
  const envToValidate = { ...raw };
  if (envToValidate.NODE_ENV === 'test' || process.env.NODE_ENV === 'test') {
    envToValidate.DATABASE_URL = envToValidate.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/nodepress_test';
    envToValidate.JWT_SECRET = envToValidate.JWT_SECRET || 'test-jwt-secret-must-be-at-least-32-chars-long-12345';
    envToValidate.CORS_ORIGIN = envToValidate.CORS_ORIGIN || 'http://localhost:3000';
  }

  // Dev only: if APP_URL is unset or points at localhost, sync it to the active PORT
  // so changing PORT in .env doesn't leave media URLs on the old port.
  if (envToValidate.NODE_ENV !== 'production') {
    const port = envToValidate.PORT || 3000;
    if (!envToValidate.APP_URL || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(envToValidate.APP_URL)) {
      envToValidate.APP_URL = `http://localhost:${port}`;
    }
  }

  // KODECMS_* settings are the current names; the older NODEPRESS_* names still work (a KODECMS_ value wins).
  for (const [k, v] of Object.entries(envToValidate)) if (k.startsWith('KODECMS_') && v !== undefined) envToValidate['NODEPRESS_' + k.slice(8)] = v;

  const result = EnvSchema.safeParse(envToValidate);

  if (!result.success) {
    console.error('\n❌  Invalid environment variables — fix these before starting:\n');
    result.error.issues.forEach((issue) => {
      const path = issue.path.join('.');
      console.error(`   ${path}: ${issue.message}`);
    });
    console.error('\nSee backend/.env.example for documentation on all variables.\n');
    process.exit(1);
  }

  // Extra validation: captcha provider requires a secret key
  const data = result.data;
  if (data.SEARCH_DRIVER === 'meilisearch' && !data.MEILISEARCH_URL) {
    console.error('\n❌  SEARCH_DRIVER=meilisearch requires MEILISEARCH_URL to be set\n');
    process.exit(1);
  }
  if (data.CAPTCHA_PROVIDER && !data.CAPTCHA_SECRET_KEY) {
    console.error(`\n❌  CAPTCHA_PROVIDER=${data.CAPTCHA_PROVIDER} requires CAPTCHA_SECRET_KEY to be set\n`);
    process.exit(1);
  }

  // Extra validation: OIDC needs a client id and secret once an issuer is set
  if (data.OIDC_ISSUER && (!data.OIDC_CLIENT_ID || !data.OIDC_CLIENT_SECRET)) {
    console.error('\n❌  OIDC_ISSUER requires OIDC_CLIENT_ID and OIDC_CLIENT_SECRET\n');
    process.exit(1);
  }

  // Extra validation: a CDN purge driver needs its credentials
  const cdnRequired: Record<string, string[]> = {
    cloudflare: ['CLOUDFLARE_ZONE_ID', 'CLOUDFLARE_API_TOKEN'],
    fastly: ['FASTLY_SERVICE_ID', 'FASTLY_API_TOKEN'],
    webhook: ['CDN_PURGE_WEBHOOK_URL'],
  };
  const cdnMissing = (cdnRequired[data.CDN_PURGE_DRIVER] ?? []).filter((k) => !data[k as keyof typeof data]);
  if (cdnMissing.length) {
    console.error(`\n❌  CDN_PURGE_DRIVER=${data.CDN_PURGE_DRIVER} requires: ${cdnMissing.join(', ')}\n`);
    process.exit(1);
  }

  // Extra validation: S3 driver requires bucket + credentials
  if (data.STORAGE_DRIVER === 's3') {
    const missing = ['STORAGE_S3_BUCKET', 'STORAGE_S3_ACCESS_KEY', 'STORAGE_S3_SECRET_KEY'].filter(
      (k) => !data[k as keyof typeof data],
    );
    if (missing.length > 0) {
      console.error(`\n❌  STORAGE_DRIVER=s3 requires: ${missing.join(', ')}\n`);
      process.exit(1);
    }
  }

  // R2 needs the same keys, somewhere to reach it, and a public URL: its API address doesn't serve files.
  if (data.STORAGE_DRIVER === 'r2') {
    const missing = ['STORAGE_S3_BUCKET', 'STORAGE_S3_ACCESS_KEY', 'STORAGE_S3_SECRET_KEY', 'STORAGE_S3_PUBLIC_URL'].filter(
      (k) => !data[k as keyof typeof data],
    );
    if (!data.STORAGE_R2_ACCOUNT_ID && !data.STORAGE_S3_ENDPOINT) missing.push('STORAGE_R2_ACCOUNT_ID');
    if (missing.length > 0) {
      console.error(`\n❌  STORAGE_DRIVER=r2 requires: ${missing.join(', ')}\n`);
      process.exit(1);
    }
  }

  if (data.STORAGE_DRIVER === 'imagekit') {
    const missing = ['STORAGE_IMAGEKIT_PRIVATE_KEY', 'STORAGE_IMAGEKIT_URL_ENDPOINT'].filter(
      (k) => !data[k as keyof typeof data],
    );
    if (missing.length > 0) {
      console.error(`\n❌  STORAGE_DRIVER=imagekit requires: ${missing.join(', ')}\n`);
      process.exit(1);
    }
  }

  return data;
}

export const env = validateEnv(process.env);
export type Env = typeof env;
