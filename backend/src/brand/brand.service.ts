import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** The brand is a singleton — always stored in row id=1. */
const SINGLETON_ID = 1;

/**
 * GET /api/brand is public, and the same row holds the email, storage, SEO and
 * cookie settings. Only these columns may leave this service.
 */
const BRAND_FIELDS = {
  id: true,
  brandName: true,
  brandLogoUrl: true,
  brandColor: true,
  buttonColor: true,
  inputColor: true,
  updatedAt: true,
} as const;

export interface Brand {
  brandName: string;
  brandLogoUrl: string | null;
  brandColor: string;
}

@Injectable()
export class BrandService {
  constructor(private prisma: PrismaService) {}

  /** Return the brand, creating it with schema defaults on first access. */
  async get() {
    const existing = await this.prisma.setting.findUnique({ where: { id: SINGLETON_ID }, select: BRAND_FIELDS });
    return existing ?? this.prisma.setting.create({ data: { id: SINGLETON_ID }, select: BRAND_FIELDS });
  }

  async update(data: {
    brandName?: string;
    brandLogoUrl?: string | null;
    brandColor?: string;
    buttonColor?: string | null;
    inputColor?: string | null;
  }) {
    // An empty string means "clear" → store null (revert to the theme default).
    const patch: typeof data = { ...data };
    if (patch.brandLogoUrl === '') patch.brandLogoUrl = null;
    if (patch.buttonColor === '')  patch.buttonColor = null;
    if (patch.inputColor === '')   patch.inputColor = null;

    return this.prisma.setting.upsert({
      where:  { id: SINGLETON_ID },
      update: patch,
      create: { id: SINGLETON_ID, ...patch },
      select: BRAND_FIELDS,
    });
  }
}
