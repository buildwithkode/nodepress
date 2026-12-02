import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Access } from '../auth/decorators/access.decorator';
import { AuditService } from '../audit/audit.service';
import { SeoSettingsService } from './seo-settings';
import { SeoAuditService } from './seo-audit.service';
import { PermissionsService } from '../permissions/permissions.service';

/** Admin: site-wide SEO settings and the site audit (the SEO page). */
@ApiTags('SEO')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('seo')
export class SeoAdminController {
  constructor(
    private readonly settings: SeoSettingsService,
    private readonly audit: AuditService,
    private readonly seoAudit: SeoAuditService,
    private readonly permissions: PermissionsService,
  ) {}

  /** A run's page list cut to the content types this user may read. */
  private async visible(run: any, user: any) {
    if (!run) return null;
    const types = await this.permissions.allowedContentTypes(user, 'read');
    if (!types) return run;
    const names = new Set(types.map((t) => t.name));
    return { ...run, details: (run.details as any[]).filter((p) => names.has(p.contentType)) };
  }

  @Get('audit')
  @Access('seo', 'view')
  @ApiOperation({ summary: 'The newest SEO audit run (null before the first one)' })
  async latest(@Request() req: any) {
    return this.visible(await this.seoAudit.latest(), req.user);
  }

  @Get('audit/history')
  @Access('seo', 'view')
  @ApiOperation({ summary: 'Audit scores over time, newest first' })
  history() {
    return this.seoAudit.history();
  }

  @Get('audit/:id')
  @Access('seo', 'view')
  @ApiOperation({ summary: 'One audit run with its page list' })
  async one(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.visible(await this.seoAudit.get(id), req.user);
  }

  @Post('audit')
  @Access('seo', 'edit')
  @ApiOperation({ summary: 'Check every published page now and save the result' })
  async run(@Request() req: any) {
    return this.visible(await this.seoAudit.run(req.user.id), req.user);
  }

  /** For the page editors (any signed-in user): page addresses and Live Preview are built on this. */
  @Get('site')
  @ApiOperation({ summary: 'Website address (and whether it was set on the SEO page) and the default language' })
  async site() {
    const { settings, websiteUrl, defaultLocale } = await this.settings.context();
    return { websiteUrl, websiteUrlSet: !!settings.websiteUrl, defaultLocale };
  }

  @Get('settings')
  @Access('seo', 'view')
  @ApiOperation({ summary: 'Website address, default share image, title template and X handle' })
  get() {
    return this.settings.get();
  }

  @Put('settings')
  @Access('seo', 'edit')
  @ApiOperation({ summary: 'Change SEO settings (send only what changes; empty clears)' })
  async update(@Body() body: Record<string, unknown>, @Request() req: any) {
    const saved = await this.settings.update(body);
    await this.audit.log({ id: req.user.id, email: req.user.email, ip: req.ip }, 'updated', 'settings', 'seo', {});
    return saved;
  }
}
