import { Body, Controller, Get, HttpCode, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Access } from '../auth/decorators/access.decorator';
import { MAX_MOVE_FILES, MediaMoveService } from './media-move.service';

export class MoveMediaDto {
  @IsIn(['local', 'cloud'])
  to: 'local' | 'cloud';

  @IsOptional()
  @IsBoolean()
  removeOld?: boolean;
}

export class MoveSelectedMediaDto extends MoveMediaDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_MOVE_FILES)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  filenames: string[];
}

const actorOf = (req: any) => ({ id: req.user.id, email: req.user.email, ip: req.ip });

/**
 * Settings → Email & storage → "Existing files": move the whole library
 * between this server and the cloud storage. Same access as changing the storage.
 */
@ApiTags('Settings')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('server-settings/storage/move')
export class MediaMoveController {
  constructor(private readonly move: MediaMoveService) {}

  @Access('server_settings', 'view')
  @Get()
  @ApiOperation({ summary: 'Files on this server, in the cloud storage and elsewhere, and the newest move' })
  status() {
    return this.move.status();
  }

  @Access('server_settings', 'edit')
  @Post()
  @HttpCode(202)
  @ApiOperation({ summary: 'Move every file to this server or the cloud storage and update its links (runs in the background)' })
  start(@Body() dto: MoveMediaDto, @Request() req: any) {
    return this.move.start({ to: dto.to, removeOld: dto.removeOld }, actorOf(req));
  }
}

/** Media → a file's side panel or a selection → "Move to …". */
@ApiTags('Media')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('media/storage')
export class MediaStorageController {
  constructor(private readonly move: MediaMoveService) {}

  @Access('media', 'view')
  @Get()
  @ApiOperation({ summary: 'The cloud storage (if any), where new uploads go, and the newest move' })
  info() {
    return this.move.info();
  }

  @Access('media', 'edit')
  @Post('move')
  @HttpCode(202)
  @ApiOperation({ summary: 'Move these files to this server or the cloud storage and update their links (runs in the background)' })
  moveSelected(@Body() dto: MoveSelectedMediaDto, @Request() req: any) {
    return this.move.start({ to: dto.to, filenames: dto.filenames, removeOld: dto.removeOld }, actorOf(req));
  }
}
