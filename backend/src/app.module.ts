// Copyright (c) 2026-present BuildWithKode
// Licensed under the MIT License. See LICENSE file in the project root for details.

import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { RedisThrottlerStorage } from './common/redis-throttler.storage';
import { GqlThrottlerGuard } from './common/gql-throttler.guard';
import { LoggerModule } from 'nestjs-pino';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { ContentTypeModule } from './content-type/content-type.module';
import { EntriesModule } from './entries/entries.module';
import { MediaModule } from './media/media.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { FormsModule } from './forms/forms.module';
import { DynamicApiModule } from './dynamic-api/dynamic-api.module';
import { ComponentsModule } from './components/components.module';
import { ChoiceListsModule } from './choice-lists/choice-lists.module';
import { HealthModule } from './health/health.module';
import { UsersModule } from './users/users.module';
import { AuditModule } from './audit/audit.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { JobsModule } from './jobs/jobs.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { ReleasesModule } from './releases/releases.module';
import { TemplatesModule } from './templates/templates.module';
import { AiModule } from './ai/ai.module';
import { SearchModule } from './search/search.module';
import { ServerSettingsModule } from './server-settings/server-settings.module';
import { SeoModule } from './seo/seo.module';
import { ConsentModule } from './consent/consent.module';
import { ImporterModule } from './importer/importer.module';
import { RedirectsModule } from './redirects/redirects.module';
import { SiteTransferModule } from './site-transfer/site-transfer.module';
import { OpenApiModule } from './openapi/openapi.module';
import { AppCacheModule } from './cache/cache.module';
import { MetricsModule } from './metrics/metrics.module';
import { HttpMetricsInterceptor } from './metrics/http-metrics.interceptor';
import { ApiKeyRateLimitInterceptor } from './api-keys/api-key-rate-limit.interceptor';
import { PluginModule } from './plugin/plugin.module';
import { pluginHostModule } from './plugin/plugin-loader';
import { PermissionsModule } from './permissions/permissions.module';
import { RolesModule } from './roles/roles.module';
import { GraphqlModule } from './graphql/graphql.module';
import { RealtimeModule } from './realtime/realtime.module';
import { MailModule } from './mail/mail.module';
import { BrandModule } from './brand/brand.module';
import { LocalesModule } from './locales/locales.module';

@Module({
  imports: [
    // ── Structured JSON logging (pino) ─────────────────────────────────────
    // Logs every HTTP request with method, url, status, responseTime, requestId.
    // In production (NODE_ENV=production): pure JSON → pipe to Datadog/Loki/CloudWatch.
    // In development: pretty-printed via pino-pretty.
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
        // Generate a unique request ID for every request — returned in X-Request-Id response header.
        genReqId: (req, res) => {
          const existing = req.headers['x-request-id'];
          const id = existing
            ? String(existing)
            : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
          res.setHeader('X-Request-Id', id);
          return id;
        },
        // Keep credentials out of logs: anyone reading them could sign in with these.
        // np_token and np_refresh travel in Cookie; login sends np_refresh in Set-Cookie.
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers["x-api-key"]',
            'req.headers.cookie',
            'res.headers["set-cookie"]',
          ],
          remove: true,
        },
        // In development: pretty-print with colours. In production: raw JSON.
        transport: process.env.NODE_ENV !== 'production'
          ? { target: 'pino-pretty', options: { colorize: true, singleLine: true, ignore: 'pid,hostname' } }
          : undefined,
        // Don't log health check polls — they're noisy
        autoLogging: {
          ignore: (req) => req.url === '/api/health',
        },
      },
    }),

    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: 'default',
          ttl: 60_000,
          limit: 120,
        },
      ],
      // Shared across replicas when REDIS_URL is set; in-memory otherwise.
      storage: new RedisThrottlerStorage(process.env.REDIS_URL),
    }),

    AppCacheModule,     // Global — AppCacheService available everywhere without re-importing
    LocalesModule,      // Global — LocalesService (enabled content languages)
    BrandModule,        // Global — BrandService (install brand) available everywhere; registered before MailModule which uses it
    MailModule,         // Global — MailService available everywhere without re-importing
    MetricsModule,      // Global — Prometheus metrics + GET /api/metrics endpoint
    PluginModule,       // Global — PluginRegistry + GET /api/plugins endpoint
    // Bundled plugins (plugins.config.ts) + uploaded packages (plugin_packages), loaded before Nest starts
    pluginHostModule(),
    PrismaModule,
    AuthModule,
    AuditModule,        // Global — AuditService available everywhere without re-importing
    WebhooksModule,     // Global — WebhooksService available everywhere without re-importing
    JobsModule,         // Global — JobsService (background jobs: form actions, plugin tasks)
    UsersModule,
    PermissionsModule,
    RolesModule,        // Global — custom roles (RolesService.resolve maps them to their base role)
    GraphqlModule,
    RealtimeModule,
    ContentTypeModule,
    ComponentsModule,   // Reusable field sets used by group/repeater fields
    ChoiceListsModule,  // Shared choice lists for select fields (+ public GET /option-lists)
    EntriesModule,
    MediaModule,
    ApiKeysModule,
    FormsModule,
    HealthModule,
    SchedulerModule,    // Cron: auto-publishes entries when publishAt passes
    ReleasesModule,     // Content releases: entry changes published together, now or on a schedule
    TemplatesModule,    // Starter templates (blog, agency, docs)
    AiModule,           // Optional AI help (ANTHROPIC_API_KEY)
    SearchModule,       // Global — optional external search (SEARCH_DRIVER=meilisearch)
    ServerSettingsModule, // Email + storage set up from the admin
    SeoModule,          // GET /sitemap.xml and GET /robots.txt
    ConsentModule,      // Cookie banner script — GET /api/consent/script.js
    ImporterModule,     // WordPress (WXR) import — POST /api/import/wordpress
    RedirectsModule,    // Global — redirects manager + GET /redirects/resolve (auto 301 on slug change)
    SiteTransferModule, // Whole-site export / import — GET /api/site/export, POST /api/site/import
    OpenApiModule,      // GET /openapi.json — the content API as OpenAPI 3.1

    // DynamicApiModule MUST be last — wildcard /:type routes shadow static routes
    DynamicApiModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: GqlThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpMetricsInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ApiKeyRateLimitInterceptor,
    },
  ],
})
export class AppModule {}
