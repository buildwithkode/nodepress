import { JSON_LD_MAX_LENGTH } from '../../seo/json-ld';
import { URL_PATTERN_MAX_LENGTH, URL_PATTERN_SHAPE } from '../../common/entry-url';
import { IsString, IsArray, IsInt, IsOptional, ValidateNested, IsIn, ArrayUnique, IsNotEmpty } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FieldDto } from './create-content-type.dto';
import { Matches, MaxLength, IsBoolean } from 'class-validator';
import { PREVIEW_URL_MAX_LENGTH, PREVIEW_URL_PATTERN } from '../preview-url';

export class FieldRenameDto {
  @IsString()
  @IsNotEmpty()
  from: string;

  @IsString()
  @IsNotEmpty()
  to: string;
}

/** Move existing entry data along with the schema change (top-level fields). */
export class FieldMigrationsDto {
  @ApiPropertyOptional({ example: [{ from: 'headline', to: 'title' }], description: 'Move values to the renamed field' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FieldRenameDto)
  renames?: FieldRenameDto[];

  @ApiPropertyOptional({ example: ['price'], description: 'Retyped fields whose values are converted; values that cannot be converted are removed' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  convert?: string[];

  @ApiPropertyOptional({ example: ['legacy_notes'], description: 'Removed fields whose stored values are deleted' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  drop?: string[];
}

const ALLOWED_METHODS = ['list', 'read', 'create', 'update', 'delete'] as const;

export class UpdateContentTypeDto {
  @ApiPropertyOptional({ example: 'article' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({
    example: 'Articles',
    description: 'Human-readable label shown in the admin UI. The snake_case key is still derived from `name`.',
  })
  @IsOptional()
  @IsString()
  displayName?: string;

  @ApiPropertyOptional({ type: [FieldDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FieldDto)
  schema?: FieldDto[];

  @ApiPropertyOptional({
    example: ['list', 'read'],
    description: 'Which API endpoints are enabled. null = all enabled.',
  })
  @IsOptional()
  @IsArray()
  @IsIn(ALLOWED_METHODS, { each: true })
  @ArrayUnique()
  allowedMethods?: string[];

  @ApiPropertyOptional({
    example: 'https://site.example/blog/{slug}?token={token}',
    description: 'Live preview page for the entry editor. {slug}, {locale} and {token} are filled in. Empty or null clears it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(PREVIEW_URL_MAX_LENGTH)
  @Matches(PREVIEW_URL_PATTERN, { message: 'previewUrl must be an http(s) URL template' })
  previewUrl?: string | null;

  @ApiPropertyOptional({ example: '/blog/{slug}', description: 'Where entries live on the website: a path or http(s) URL with {slug}, {locale}, {localePrefix}. Empty clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(URL_PATTERN_MAX_LENGTH)
  @Matches(URL_PATTERN_SHAPE, { message: 'urlPattern must be a path starting with / (e.g. /blog/{slug}) or an http(s) URL' })
  urlPattern?: string | null;

  @ApiPropertyOptional({ example: ['blog', 'contact'], description: 'Slugs entries may not take because the website uses them for its own pages. Empty or null clears it.' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  reservedSlugs?: string[] | null;

  @ApiPropertyOptional({ example: true, description: 'false leaves this type out of sitemap.xml' })
  @IsOptional()
  @IsBoolean()
  inSitemap?: boolean;

  @ApiPropertyOptional({ example: false, description: 'true = the type holds one page only (in each language), such as a Header or Footer. The admin lists it under Site layout and opens that page directly; a second page is refused.' })
  @IsOptional()
  @IsBoolean()
  singleEntry?: boolean;

  @ApiPropertyOptional({ example: '{"@context":"https://schema.org","@type":"Article","headline":"{{title}}"}', description: 'Structured data (JSON-LD) template with {{placeholders}}. Empty clears it.' })
  @IsOptional()
  @IsString()
  @MaxLength(JSON_LD_MAX_LENGTH)
  jsonLd?: string | null;

  @ApiPropertyOptional({ type: FieldMigrationsDto, description: 'Migrate existing entry data: renames, conversions, drops' })
  @IsOptional()
  @ValidateNested()
  @Type(() => FieldMigrationsDto)
  fieldMigrations?: FieldMigrationsDto;
}

export class ReorderContentTypesDto {
  @ApiProperty({ example: [3, 1, 2], description: 'Every content type id, in the new order' })
  @IsArray()
  @IsInt({ each: true })
  ids: number[];
}
