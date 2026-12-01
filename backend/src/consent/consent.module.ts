import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { ConsentAdminController, ConsentPublicController } from './consent.controller';
import { ConsentSettingsService } from './consent-settings';

/** Cookie consent: the banner script for the website and its settings (the Cookie consent page). */
@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [ConsentPublicController, ConsentAdminController],
  providers: [ConsentSettingsService],
  exports: [ConsentSettingsService],
})
export class ConsentModule {}
