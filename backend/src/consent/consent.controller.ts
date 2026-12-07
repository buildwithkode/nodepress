import { Body, Controller, Get, Header, Post, Put, Query, Request, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Access } from '../auth/decorators/access.decorator';
import { AuditService } from '../audit/audit.service';
import { ConsentSettingsService } from './consent-settings';
import { consentScript } from './consent-script';
import { env } from '../config/env';

const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** Public: what a website includes for the cookie banner. */
@ApiTags('Cookie consent')
@SkipThrottle()
@Controller('consent')
export class ConsentPublicController {
  constructor(private readonly settings: ConsentSettingsService) {}

  /** `<script src="…/api/consent/script.js" defer></script>` on every page of the site. */
  @Get('script.js')
  @ApiOperation({ summary: 'The cookie banner script for your website (?locale= picks the language; default: the page\'s <html lang>. ?ui=none: no built-in banner, for a site that draws its own)' })
  async script(@Query('locale') locale: string | undefined, @Query('preview') preview: string | undefined, @Query('ui') ui: string | undefined, @Res() res: Response) {
    const config = await this.settings.publicConfig();
    const isPreview = preview === '1' || preview === 'true';
    res.type('application/javascript');
    res.setHeader('Cache-Control', isPreview ? 'no-store' : 'public, max-age=300');
    res.send(consentScript(config, {
      preview: isPreview,
      locale: typeof locale === 'string' && LOCALE.test(locale) ? locale : null,
      // The admin's preview always shows the built-in banner.
      ui: isPreview || ui !== 'none',
    }));
  }

  /** For sites that draw their own banner: the same settings as JSON. */
  @Get('config')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiOperation({ summary: 'Cookie consent settings and wording, for a banner of your own' })
  config() {
    return this.settings.publicConfig();
  }

  /** A blank page with the banner on it, for the admin's Preview button. */
  @Get('preview')
  @ApiExcludeEndpoint()
  preview(@Query('locale') locale: string | undefined, @Res() res: Response) {
    const q = typeof locale === 'string' && LOCALE.test(locale) ? `&locale=${locale}` : '';
    res.type('text/html');
    res.setHeader('Cache-Control', 'no-store');
    res.send(`<!doctype html><html lang="${q ? locale : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cookie banner preview</title><style>body{margin:0;font:15px/1.6 system-ui,sans-serif;color:#59636e;background:#f6f8fa}main{max-width:720px;margin:0 auto;padding:48px 24px}a{color:#0969da}
@media (prefers-color-scheme:dark){body{background:#0d1117;color:#9198a1}a{color:#4493f8}}</style></head>
<body><main><p>Your website. This preview never sets a cookie or loads any script — choices only show how the banner behaves.</p>
<p><a href="#" data-np-consent-open>Cookie settings</a></p></main>
<script src="script.js?preview=1${q}"></script></body></html>`);
  }
}

/** Admin: the Cookie consent page. */
@ApiTags('Cookie consent')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('consent')
export class ConsentAdminController {
  constructor(
    private readonly settings: ConsentSettingsService,
    private readonly audit: AuditService,
  ) {}

  @Get('settings')
  @Access('consent', 'view')
  @ApiOperation({ summary: 'Cookie banner, categories, Google Analytics / Tag Manager and scripts' })
  async get() {
    // The tag to put on the website: the API's own public address.
    return { ...(await this.settings.get()), scriptUrl: `${(env.APP_URL ?? '').replace(/\/+$/, '')}/api/consent/script.js` };
  }

  @Put('settings')
  @Access('consent', 'edit')
  @ApiOperation({ summary: 'Change cookie consent settings (send only what changes)' })
  async update(@Body() body: Record<string, unknown>, @Request() req: any) {
    const saved = await this.settings.update(body);
    await this.audit.log({ id: req.user.id, email: req.user.email, ip: req.ip }, 'updated', 'settings', 'consent', { enabled: saved.enabled });
    return saved;
  }

  @Post('renew')
  @Access('consent', 'edit')
  @ApiOperation({ summary: 'Ask every visitor again: answers given before now no longer count' })
  async renew(@Request() req: any) {
    const saved = await this.settings.renew();
    await this.audit.log({ id: req.user.id, email: req.user.email, ip: req.ip }, 'updated', 'settings', 'consent', { renewed: saved.version });
    return saved;
  }
}
