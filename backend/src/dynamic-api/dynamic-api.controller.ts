import {
  Controller, Get, Post, Put, Delete,
  Param, Body, Query, Headers, BadRequestException, UseGuards, UseInterceptors, Req, Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ApiTags, ApiOperation, ApiResponse,
  ApiBearerAuth, ApiParam, ApiBody, ApiHeader, ApiQuery,
} from '@nestjs/swagger';
import { DynamicApiService } from './dynamic-api.service';
import { JwtOrApiKeyGuard } from '../api-keys/jwt-or-api-key.guard';
import { TimeoutInterceptor } from '../common/timeout.interceptor';
import { HttpCacheInterceptor } from '../common/http-cache.interceptor';
import { StageAccessGuard, requestedStage } from './stage-access.guard';
import { assertValidSlug, canonicalLocale } from '../common/slug-locale.util';

@ApiTags('Dynamic API')
@Controller()
export class DynamicApiController {
  constructor(private readonly dynamicApiService: DynamicApiService) {}

  @Get(':type')
  @UseGuards(StageAccessGuard)
  @UseInterceptors(new TimeoutInterceptor(10_000), new HttpCacheInterceptor())
  @ApiOperation({
    summary: 'List published (or staged) entries for a content type with pagination, filtering, search, and relations',
  })
  @ApiParam({ name: 'type', example: 'blog', description: 'Content type name (e.g. blog, article, product)' })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiQuery({ name: 'cursor', required: false, type: String, description: 'Keyset cursor from meta.nextCursor — faster than page for deep pagination; skips the total count' })
  @ApiQuery({ name: 'sort', required: false, example: 'createdAt:desc', description: 'field:direction' })
  @ApiQuery({ name: 'stage', required: false, enum: ['published', 'staging', 'draft', 'all'], description: 'Environment stage. Defaults to "published". Set to "staging" for staging previews.' })
  @ApiQuery({ name: 'where', required: false, description: 'where[field][operator]=value — supports eq, ne, gt, gte, lt, lte, in, notIn, contains, startsWith, endsWith, null, notNull' })
  @ApiQuery({ name: 'filters', required: false, description: 'Strapi-compatible alias for where parameter' })
  @ApiQuery({ name: 'filter', required: false, description: 'Legacy filter[fieldName]=value — partial match on data field' })
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Full-text search on slug and all data fields' })
  @ApiQuery({ name: 'locale', required: false, type: String, description: 'Filter by locale (e.g. en, fr, de). Default: all locales.' })
  @ApiQuery({ name: 'fallback', required: false, type: Boolean, description: 'With locale: also list default-language entries that have no translation in it (each entry\'s locale says which was served)' })
  @ApiQuery({ name: 'populate', required: false, type: String, description: 'Comma-separated relation field names to populate inline' })
  @ApiQuery({ name: 'fields', required: false, type: String, description: 'Comma-separated data field names to include (projection). Omit for all fields.' })
  @ApiQuery({ name: 'byKey', required: false, type: Boolean, description: 'true = add <field>_by_key beside each flexible field: its sections by _key (or by layout name when used once). Off by default.' })
  @ApiHeader({ name: 'x-nodepress-environment', required: false, description: 'Target environment: "staging" or "production"' })
  @ApiResponse({ status: 200, description: '{ data: Entry[], meta: { total, page, limit, totalPages, nextCursor } } — with ?cursor=, meta is { limit, nextCursor }' })
  @ApiResponse({ status: 404, description: 'Content type not found or method disabled' })
  async findAll(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('type') type: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('sort') sort?: string,
    @Query('stage') stage?: any,
    @Query('where') where?: Record<string, any>,
    @Query('filters') filters?: Record<string, any>,
    @Query('filter') filter?: Record<string, string>,
    @Query('search') search?: string,
    @Query('locale') locale?: string,
    @Query('populate') populate?: string,
    @Query('fields') fields?: string,
    @Query('fallback') fallback?: string,
    @Query('byKey') byKey?: string,
    @Headers('x-nodepress-environment') envHeader?: string,
    @Headers('x-kodecms-environment') kodecmsEnvHeader?: string,
  ) {
    const effectiveStage = stage || ((kodecmsEnvHeader ?? envHeader) === 'staging' ? 'staging' : undefined);
    const result = await this.dynamicApiService.findAll(type, {
      fallback: fallback === 'true' || fallback === '1',
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
      cursor: cursor || undefined,
      sort,
      stage: effectiveStage,
      where: where || filters || undefined,
      filter: filter && typeof filter === 'object' ? filter : undefined,
      search: search?.trim() || undefined,
      locale: locale?.trim() || undefined,
      populate: populate ? populate.split(',').map((f) => f.trim()).filter(Boolean) : undefined,
      fields: fields ? fields.split(',').map((f) => f.trim()).filter(Boolean) : undefined,
      byKey: byKey === 'true' || byKey === '1',
    });
    await this.tagForCdn(req, res, type);
    return result;
  }

  @Get(':type/:slug')
  @UseGuards(StageAccessGuard)
  @UseInterceptors(new TimeoutInterceptor(10_000), new HttpCacheInterceptor())
  @ApiOperation({ summary: 'Get a single published entry by slug (public)' })
  @ApiParam({ name: 'type', example: 'blog' })
  @ApiParam({ name: 'slug', example: 'my-first-post' })
  @ApiQuery({ name: 'locale', required: false, type: String, description: 'Locale of the entry to fetch. Default: the configured default language.' })
  @ApiQuery({ name: 'fallback', required: false, type: Boolean, description: 'true = serve the default-language version when this locale has no translation (Content-Language says which was served)' })
  @ApiQuery({ name: 'stage', required: false, enum: ['published', 'staging', 'draft', 'all'], description: 'Environment stage targeting.' })
  @ApiQuery({ name: 'populate', required: false, type: String, description: 'Comma-separated relation field names to populate inline' })
  @ApiQuery({ name: 'fields', required: false, type: String, description: 'Comma-separated data field names to include (projection). Omit for all fields.' })
  @ApiQuery({ name: 'byKey', required: false, type: Boolean, description: 'true = add <field>_by_key beside each flexible field: its sections by _key (or by layout name when used once). Off by default.' })
  @ApiHeader({ name: 'x-nodepress-environment', required: false, description: 'Target environment: "staging" or "production"' })
  @ApiResponse({ status: 200, description: 'Entry found' })
  @ApiResponse({ status: 404, description: 'Entry not found or not published' })
  async findOne(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('type') type: string,
    @Param('slug') slug: string,
    @Query('locale') locale?: string,
    @Query('stage') stage?: any,
    @Query('populate') populate?: string,
    @Query('fields') fields?: string,
    @Query('fallback') fallback?: string,
    @Query('byKey') byKey?: string,
    @Headers('x-nodepress-environment') envHeader?: string,
    @Headers('x-kodecms-environment') kodecmsEnvHeader?: string,
  ) {
    const effectiveStage = stage || ((kodecmsEnvHeader ?? envHeader) === 'staging' ? 'staging' : undefined);
    const result = await this.dynamicApiService.findOne(type, slug, {
      fallback: fallback === 'true' || fallback === '1',
      locale: locale?.trim() || undefined,
      stage: effectiveStage,
      populate: populate ? populate.split(',').map((f) => f.trim()).filter(Boolean) : undefined,
      fields: fields ? fields.split(',').map((f) => f.trim()).filter(Boolean) : undefined,
      byKey: byKey === 'true' || byKey === '1',
    });
    await this.tagForCdn(req, res, type);
    // Which translation was served (differs from ?locale= when it fell back).
    if (result?.locale) res.setHeader('Content-Language', result.locale);
    return result;
  }

  /**
   * Tag published responses so a CDN can purge them per content type
   * (Cloudflare: Cache-Tag, Fastly: Surrogate-Key). Unpublished stages are
   * private and never tagged.
   */
  private async tagForCdn(req: Request, res: Response, type: string) {
    if (requestedStage(req) !== 'published') return;
    const tags = await this.dynamicApiService.publicCacheTags(type);
    if (!tags.length) return;
    res.setHeader('Cache-Tag', tags.join(','));
    res.setHeader('Surrogate-Key', tags.join(' '));
  }

  @Get(':type/:slug/preview')
  @UseInterceptors(new TimeoutInterceptor(10_000))
  @ApiOperation({
    summary: 'Preview a draft entry by slug (requires signed preview token)',
    description:
      'Returns any entry regardless of publish status. Requires a valid `?token=` generated ' +
      'by `POST /api/entries/:id/preview-url`. Tokens expire after 1 hour. ' +
      'Useful for previewing draft content in a front-end before publishing.',
  })
  @ApiParam({ name: 'type', example: 'blog' })
  @ApiParam({ name: 'slug', example: 'my-draft-post' })
  @ApiQuery({ name: 'token', required: true, type: String, description: 'Signed preview token from POST /api/entries/:id/preview-url' })
  @ApiQuery({ name: 'locale', required: false, type: String })
  @ApiResponse({ status: 200, description: 'Draft entry returned with _preview: true flag' })
  @ApiResponse({ status: 401, description: 'Token invalid or expired' })
  @ApiResponse({ status: 404, description: 'Entry not found' })
  findOnePreview(
    @Param('type') type: string,
    @Param('slug') slug: string,
    @Query('token') token: string,
    @Query('locale') locale?: string,
  ) {
    return this.dynamicApiService.findOnePreview(type, slug, token, locale?.trim() || 'en');
  }

  @UseGuards(JwtOrApiKeyGuard)
  @Post(':type')
  @ApiBearerAuth('JWT')
  @ApiHeader({ name: 'X-API-Key', description: 'Write API key (alternative to JWT)', required: false })
  @ApiOperation({ summary: 'Create an entry (JWT or write/all API key required)' })
  @ApiParam({ name: 'type', example: 'blog' })
  @ApiBody({
    schema: {
      example: {
        slug: 'my-first-post',
        data: { title: 'My Post', content: 'Hello world' },
        status: 'published', // or 'draft' — default published
      },
    },
  })
  create(
    @Param('type') type: string,
    @Body('slug') slug: string,
    @Body('data') data: Record<string, any>,
    @Body('locale') locale?: string,
    @Body('status') status?: string,
  ) {
    if (!slug) throw new BadRequestException('slug is required');
    if (!data) throw new BadRequestException('data is required');
    if (status !== undefined && status !== 'draft' && status !== 'published') {
      throw new BadRequestException('status must be "draft" or "published"');
    }
    return this.dynamicApiService.create(type, assertValidSlug(slug), data, canonicalLocale(locale), (status as 'draft' | 'published' | undefined) ?? 'published');
  }

  @UseGuards(JwtOrApiKeyGuard)
  @Put(':type/:slug')
  @ApiBearerAuth('JWT')
  @ApiHeader({ name: 'X-API-Key', description: 'Write API key (alternative to JWT)', required: false })
  @ApiOperation({ summary: 'Update an entry (JWT or write/all API key required)' })
  @ApiParam({ name: 'type', example: 'blog' })
  @ApiParam({ name: 'slug', example: 'my-first-post' })
  @ApiBody({ schema: { example: { data: { title: 'Updated Title' } } } })
  update(
    @Param('type') type: string,
    @Param('slug') slug: string,
    @Body('data') data: Record<string, any>,
    @Body('locale') locale?: string,
  ) {
    if (!data) throw new BadRequestException('data is required');
    return this.dynamicApiService.update(type, slug, data, locale?.trim() || 'en');
  }

  @UseGuards(JwtOrApiKeyGuard)
  @Delete(':type/:slug')
  @ApiBearerAuth('JWT')
  @ApiHeader({ name: 'X-API-Key', description: 'Write API key (alternative to JWT)', required: false })
  @ApiOperation({ summary: 'Soft-delete an entry (JWT or write/all API key required)' })
  @ApiParam({ name: 'type', example: 'blog' })
  @ApiParam({ name: 'slug', example: 'my-first-post' })
  remove(
    @Param('type') type: string,
    @Param('slug') slug: string,
    @Query('locale') locale?: string,
  ) {
    return this.dynamicApiService.remove(type, slug, locale?.trim() || 'en');
  }
}
