/** @type {import('next').NextConfig} */
const fs = require('fs');
const path = require('path');

// Dynamically resolve the backend URL:
// 1. If BACKEND_URL is explicitly configured to a non-localhost remote URL (e.g. production/docker), use it.
// 2. In local dev, auto-detect the backend's configured PORT from ../backend/.env so changing PORT just works.
// 3. Fallback to process.env.BACKEND_URL or http://localhost:3000.
function resolveBackendUrl() {
  const envUrl = process.env.BACKEND_URL;
  const isLocal = !envUrl || envUrl.includes('localhost') || envUrl.includes('127.0.0.1');

  if (isLocal) {
    try {
      const backendEnvPath = path.resolve(__dirname, '../backend/.env');
      if (fs.existsSync(backendEnvPath)) {
        const content = fs.readFileSync(backendEnvPath, 'utf8');
        const portMatch = content.match(/^\s*PORT\s*=\s*["']?(\d+)["']?/m);
        if (portMatch && portMatch[1]) {
          return `http://localhost:${portMatch[1]}`;
        }
      }
    } catch {
      // ignore read errors and fall through
    }
  }

  return envUrl || 'http://localhost:3000';
}

const BACKEND_URL = resolveBackendUrl();

// The /api rewrite passes on only the first 10 MB of a request body unless told
// otherwise (Next's middlewareClientMaxBodySize, which applies because the admin
// has a middleware.ts); the API then waits for the rest and the upload hangs.
// Let through the largest body the API accepts: a site import (SITE_IMPORT_MAX_MB,
// default 250), a WordPress import (WP_IMPORT_MAX_MB, 250), a media file (MEDIA_MAX_MB, 250) or a plugin
// (PLUGIN_MAX_UPLOAD_MB), plus 1 MB for the multipart wrapping. Read from the
// environment, or from ../backend/.env in local dev like PORT above.
function apiBodyLimitMb() {
  let fileEnv = '';
  try {
    fileEnv = fs.readFileSync(path.resolve(__dirname, '../backend/.env'), 'utf8');
  } catch {
    // no backend/.env (Docker, a separate admin server): the environment only
  }
  const mb = (name) => {
    const m = fileEnv.match(new RegExp(`^\\s*${name}\\s*=\\s*["']?([\\d.]+)`, 'm'));
    const n = Number(process.env[name] ?? m?.[1]);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  return Math.ceil(Math.max(250, mb('SITE_IMPORT_MAX_MB'), mb('WP_IMPORT_MAX_MB'), mb('MEDIA_MAX_MB'), mb('PLUGIN_MAX_UPLOAD_MB'))) + 1;
}

// `env` values are inlined into the client bundle at build time. Only do that for a
// local backend: a remote BACKEND_URL may be an internal hostname (e.g. http://backend:3000
// in Docker) that browsers can't reach, so NEXT_PUBLIC_* must then be set explicitly.
// The server zip (NODEPRESS_BUNDLE=1) runs the admin inside the API's process
// (backend/src/admin-host.ts), on whatever port and domain it's installed at:
// nothing about the backend may be inlined, so server code reads BACKEND_URL at
// runtime and the browser uses the page's own origin.
const isBundle = process.env.NODEPRESS_BUNDLE === '1';
const isLocalBackend = !isBundle && /localhost|127\.0\.0\.1/.test(BACKEND_URL);

// `next dev --turbopack`: tw-animate-css only exports its stylesheet under the
// "style" condition, which Turbopack's CSS @import doesn't use. Point it at the
// file directly, wherever npm installed the package (frontend/ or the root).
const twAnimateCss = [__dirname, path.join(__dirname, '..')]
  .map((dir) => path.join(dir, 'node_modules', 'tw-animate-css', 'dist', 'tw-animate.css'))
  .find((file) => fs.existsSync(file));

const nextConfig = {
  // Next's dev-only badge: bottom-right, so it doesn't cover the sidebar's last items.
  devIndicators: { position: 'bottom-right' },
  turbopack: {
    // npm workspaces hoist packages to the repo root; Turbopack must see it.
    root: path.join(__dirname, '..'),
    resolveAlias: twAnimateCss ? { 'tw-animate-css': path.relative(__dirname, twAnimateCss).split(path.sep).join('/').replace(/^(?!\.)/, './') } : {},
  },
  // The admin never uses next/image, so switch off the /_next/image optimizer
  // endpoint entirely — it is attack surface with nothing to gain (it was the
  // vector for an unauthenticated RCE fixed in Next 15.5.24).
  images: { unoptimized: true },
  // The /api rewrite below is a proxy that gives up after 30 s by default, so a
  // long export (whole site, all entries) failed on a slow database even though
  // the browser would wait 5 minutes (lib/download.ts EXPORT_REQUEST).
  experimental: { proxyTimeout: 300_000, middlewareClientMaxBodySize: `${apiBodyLimitMb()}mb` },
  // Don't advertise the framework (the API's Express header is already off via Helmet).
  poweredByHeader: false,
  env: isLocalBackend
    ? {
        BACKEND_URL,
        NEXT_PUBLIC_BACKEND_URL: BACKEND_URL,
        // Live updates: `next dev` talks to the local backend directly. A production
        // build (a server without Docker, BACKEND_URL=http://127.0.0.1:3000) must not
        // inline localhost — every visitor's browser would connect to its own machine.
        // Left empty, the page's own origin is used, which the reverse proxy routes.
        NEXT_PUBLIC_API_URL:
          process.env.NEXT_PUBLIC_API_URL || (process.env.NODE_ENV === 'production' ? '' : BACKEND_URL),
      }
    : {},
  // Entries are called Pages in the admin: old /entries links and bookmarks
  // land on the same screen (the query string is kept).
  async redirects() {
    return [
      { source: '/entries', destination: '/pages', permanent: true },
      { source: '/entries/:path*', destination: '/pages/:path*', permanent: true },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${BACKEND_URL}/api/:path*`,
      },
      {
        source: '/uploads/:path*',
        destination: `${BACKEND_URL}/uploads/:path*`,
      },
      {
        source: '/graphql',
        destination: `${BACKEND_URL}/graphql`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/graphql',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
    ];
  },
};

// Wrap with Sentry only when NEXT_PUBLIC_SENTRY_DSN is set AND @sentry/nextjs is
// installed. Projects scaffolded without `--sentry` omit the package, so the
// require is done lazily inside a try/catch — when it's missing (or the DSN is
// unset) next.config works as normal with no SDK overhead and no build dependency.
let exported = nextConfig;
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  try {
    const { withSentryConfig } = require('@sentry/nextjs');
    exported = withSentryConfig(nextConfig, {
      silent: true,                 // Suppress Sentry CLI output during builds
      disableLogger: true,          // Tree-shake Sentry logger in production bundle
      widenClientFileUpload: true,  // Upload source maps for readable stack traces
    });
  } catch {
    // eslint-disable-next-line no-console
    console.warn(
      '[next.config] NEXT_PUBLIC_SENTRY_DSN is set but @sentry/nextjs is not installed — ' +
        'error tracking is disabled. Re-scaffold with --sentry or install @sentry/nextjs.',
    );
  }
}

module.exports = exported;
