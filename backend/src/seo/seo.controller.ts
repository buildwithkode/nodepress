import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { SeoService } from './seo.service';

@ApiExcludeController()
@SkipThrottle()
@Controller()
export class SeoController {
  constructor(private readonly seoService: SeoService) {}

  @Get('sitemap.xml')
  async sitemap(@Res() res: Response) {
    const xml = await this.seoService.generateSitemap();
    res.type('application/xml').send(xml);
  }

  /** Public: everything a site needs for one page's <head>. */
  @Get('seo/head')
  async head(
    @Query('type') type: string,
    @Query('slug') slug: string,
    @Query('locale') locale: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const head = await this.seoService.head(type, slug, locale);
    res.setHeader('Cache-Control', 'public, max-age=60');
    return head;
  }

  @Get('robots.txt')
  async robots(@Res() res: Response) {
    const text = await this.seoService.generateRobots();
    res.type('text/plain').send(text);
  }
}
