import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { SeoAuditService } from './seo-audit.service';
import { SeoController } from './seo.controller';
import { SeoAdminController } from './seo-admin.controller';
import { SeoService } from './seo.service';
import { SeoSettingsService } from './seo-settings';

@Module({
  imports: [PrismaModule, AuditModule, PermissionsModule],
  controllers: [SeoController, SeoAdminController],
  providers: [SeoService, SeoSettingsService, SeoAuditService],
  exports: [SeoSettingsService],
})
export class SeoModule {}
