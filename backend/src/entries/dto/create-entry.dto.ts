import {
  IsString, IsNotEmpty, IsInt, IsObject,
  IsOptional, IsIn, IsBoolean, IsDateString, ValidateNested, MaxLength, Matches,
} from 'class-validator';
import { PAGE_PATH_MAX_LENGTH, PAGE_PATH_SHAPE } from '../../common/entry-url';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const ENTRY_STATUSES = ['draft', 'pending_review', 'staging', 'published', 'archived'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export class SeoDto {
  @ApiPropertyOptional({ example: 'Custom SEO Title' })
  @IsOptional()
  @IsString()
  title?: string;

  @ApiPropertyOptional({ example: 'A short description for search engines.' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: 'https://example.com/og-image.jpg' })
  @IsOptional()
  @IsString()
  image?: string;

  @ApiPropertyOptional({ example: false, description: 'Set true to add noindex meta tag' })
  @IsOptional()
  @IsBoolean()
  noIndex?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Set true to tell search engines not to follow the page\'s links (robots nofollow)' })
  @IsOptional()
  @IsBoolean()
  noFollow?: boolean;

  @ApiPropertyOptional({ example: 'headless cms', description: 'The phrase this page should rank for. Used by the editor\'s checks and the site audit; not part of the page head' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  focusKeyword?: string;

  @ApiPropertyOptional({ example: false, description: 'Set true to leave the page out of sitemap.xml (it can still be indexed)' })
  @IsOptional()
  @IsBoolean()
  noSitemap?: boolean;

  @ApiPropertyOptional({ example: 'https://example.com/blog/original-post', description: 'Canonical URL; empty = the page\'s own address' })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  canonical?: string;

  @ApiPropertyOptional({ example: '/about-us', description: 'The page\'s own path on the website, from "/"; empty = built from the content type\'s URL pattern. The website address (SEO settings) goes in front of it' })
  @IsOptional()
  @IsString()
  @MaxLength(PAGE_PATH_MAX_LENGTH)
  @Matches(/^(\/[^\s?#]*)?$/, { message: 'seo.path must be a path starting with / (no domain, ? or #)' })
  path?: string;

  @ApiPropertyOptional({ description: 'Open Graph title (Facebook, LinkedIn…); empty = the SEO title' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  ogTitle?: string;

  @ApiPropertyOptional({ description: 'Open Graph description; empty = the SEO description' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  ogDescription?: string;

  @ApiPropertyOptional({ description: 'Open Graph image URL; empty = the SEO image, then the site default' })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  ogImage?: string;

  @ApiPropertyOptional({ description: 'X/Twitter title; empty = the Open Graph title' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  twitterTitle?: string;

  @ApiPropertyOptional({ description: 'X/Twitter description; empty = the Open Graph description' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  twitterDescription?: string;

  @ApiPropertyOptional({ description: 'X/Twitter image URL; empty = the Open Graph image' })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  twitterImage?: string;

  @ApiPropertyOptional({ enum: ['summary', 'summary_large_image'], description: 'X/Twitter card size; default summary_large_image when there is an image' })
  @IsOptional()
  @IsIn(['summary', 'summary_large_image'])
  twitterCard?: 'summary' | 'summary_large_image';
}

export class CreateEntryDto {
  @ApiProperty({ example: 1, description: 'ID of the content type this entry belongs to' })
  @IsInt()
  contentTypeId: number;

  @ApiProperty({ example: 'my-first-post', description: 'URL-friendly unique identifier within the content type' })
  @IsString()
  @IsNotEmpty()
  slug: string;

  @ApiPropertyOptional({ example: 'en', description: 'BCP 47 locale code (e.g. en, fr, de). Defaults to en.' })
  @IsOptional()
  @IsString()
  locale?: string;

  @ApiPropertyOptional({
    example: 'published',
    enum: ENTRY_STATUSES,
    description: 'Entry visibility status. Defaults to "published". Use "pending_review" for a contributor-submitted entry awaiting editor approval.',
  })
  @IsOptional()
  @IsIn(ENTRY_STATUSES)
  status?: EntryStatus;

  @ApiProperty({
    example: { title: 'My Post', content: 'Hello world' },
    description: 'Entry content — shape defined by the content type schema',
  })
  @IsObject()
  data: Record<string, any>;

  @ApiPropertyOptional({ description: 'SEO meta overrides (title, description, image, noIndex)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => SeoDto)
  seo?: SeoDto;

  @ApiPropertyOptional({
    example: '2026-04-01T09:00:00.000Z',
    description: 'ISO datetime — entry auto-publishes when this time passes (requires status: draft)',
  })
  @IsOptional()
  @IsDateString()
  publishAt?: string;

  @ApiPropertyOptional({
    example: '2026-05-01T09:00:00.000Z',
    description: 'ISO datetime — a published entry goes back to draft when this time passes',
  })
  @IsOptional()
  @IsDateString()
  unpublishAt?: string;
}
