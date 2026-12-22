import {
  Controller, Get, Post, Put, Delete,
  Param, Body, Query, ParseIntPipe, Request, Res, StreamableFile, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBearerAuth, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Access } from '../auth/decorators/access.decorator';
import { FormsService } from './forms.service';
import { SubmissionService } from './submission.service';
import { contentDisposition } from './form-files';
import { CreateFormDto } from './dto/create-form.dto';
import { UpdateFormDto } from './dto/update-form.dto';
import { ReorderFormsDto } from './dto/reorder-forms.dto';
import { DeleteSubmissionsDto } from './dto/delete-submissions.dto';
import { AuditService } from '../audit/audit.service';

// Forms hold submitters' personal data and email/webhook actions, so the
// whole admin API is for admins and editors. Public submit: SubmitController.
@ApiTags('Forms')
@UseGuards(JwtAuthGuard, RolesGuard)
@Access('forms', 'view')
@Controller('forms')
export class FormsController {
  constructor(
    private readonly forms: FormsService,
    private readonly submissionService: SubmissionService,
    private readonly audit: AuditService,
  ) {}

  // ── Recent submissions across all forms (dashboard) ─────────────────────

  @Get('submissions/recent')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Get 6 most recent submissions across all forms (dashboard)' })
  recentSubmissions() {
    return this.forms.findRecentSubmissions(6);
  }

  // ── Export / import (before :id) ─────────────────────────────────────

  @Get('export')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Export every form (settings and actions, no submissions) as one JSON file' })
  async exportForms(@Res({ passthrough: true }) res: Response) {
    const file = await this.forms.exportFile();
    res.setHeader('Content-Disposition', `attachment; filename="nodepress-forms-${file.exportedAt.slice(0, 10)}.json"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return file;
  }

  @Access('forms', 'edit')
  @Post('import')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Import a forms export. ?dryRun=true previews; ?overwrite=false keeps existing forms' })
  @ApiQuery({ name: 'dryRun', required: false, type: Boolean })
  @ApiQuery({ name: 'overwrite', required: false, type: Boolean })
  importForms(@Body() file: any, @Query('dryRun') dryRun?: string, @Query('overwrite') overwrite?: string) {
    return this.forms.importFile(file, { dryRun: dryRun === 'true', overwrite: overwrite !== 'false' });
  }

  // ── CRUD ──────────────────────────────────────────────────

  @Access('forms', 'edit')
  @Post()
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Create a new form' })
  create(@Body() dto: CreateFormDto) {
    return this.forms.create(dto);
  }

  @Get()
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'List all forms (with submission counts)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  findAll(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.forms.findAll(
      page  ? Math.max(1, parseInt(page, 10))            : 1,
      limit ? Math.min(100, Math.max(1, parseInt(limit, 10))) : 50,
    );
  }

  // Before PUT :id, which would read "order" as an id.
  @Access('forms', 'edit')
  @Put('order')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Save the order of the Forms page' })
  @ApiResponse({ status: 400, description: 'The list must name every form exactly once' })
  reorder(@Body() dto: ReorderFormsDto) {
    return this.forms.reorder(dto.ids);
  }

  @Get(':id')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Get a single form by id' })
  @ApiParam({ name: 'id', type: Number })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.forms.findOne(id);
  }

  @Access('forms', 'edit')
  @Put(':id')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Update a form' })
  @ApiParam({ name: 'id', type: Number })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateFormDto,
  ) {
    return this.forms.update(id, dto);
  }

  @Access('forms', 'edit')
  @Delete(':id')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Delete a form (and all its submissions)' })
  @ApiParam({ name: 'id', type: Number })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.forms.remove(id);
  }

  // ── Submissions (admin view) ─────────────────────────────────────────────

  @Get(':id/submissions')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'List submissions for a form (paginated)' })
  @ApiParam({ name: 'id', type: Number })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async submissions(
    @Param('id', ParseIntPipe) id: number,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    await this.forms.findOne(id); // validates form exists
    return this.forms.findSubmissions(
      id,
      page  ? Math.max(1, parseInt(page, 10))                 : 1,
      limit ? Math.min(200, Math.max(1, parseInt(limit, 10))) : 50,
    );
  }

  /** Delete one or more submissions of this form, with their files. Permanent. */
  @Access('forms', 'edit')
  @Post(':id/submissions/delete')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Delete submissions of a form (and their files), permanently' })
  @ApiParam({ name: 'id', type: Number })
  async deleteSubmissions(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DeleteSubmissionsDto,
    @Request() req: any,
  ) {
    const deleted = await this.submissionService.removeMany(id, dto.ids);
    await this.audit.log(
      { id: req.user?.id, email: req.user?.email, ip: req.ip },
      'deleted', 'form', String(id), { submissions: deleted, count: deleted.length },
    );
    return { deleted: deleted.length, ids: deleted };
  }

  @Access('forms', 'edit')
  @Delete(':id/submissions/:submissionId')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Delete one submission (and its files), permanently' })
  @ApiParam({ name: 'id', type: Number })
  @ApiParam({ name: 'submissionId', type: Number })
  deleteSubmission(
    @Param('id', ParseIntPipe) id: number,
    @Param('submissionId', ParseIntPipe) submissionId: number,
    @Request() req: any,
  ) {
    return this.deleteSubmissions(id, { ids: [submissionId] }, req);
  }

  /** A submission's uploaded file. Always a download, never shown inline, so a crafted file can't run on this origin. */
  @Get(':id/submissions/:submissionId/files/:fileId')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Download a file sent with a submission' })
  async submissionFile(
    @Param('id', ParseIntPipe) id: number,
    @Param('submissionId', ParseIntPipe) submissionId: number,
    @Param('fileId') fileId: string,
  ) {
    const file = await this.submissionService.findFile(id, submissionId, fileId);
    return new StreamableFile(Buffer.from(file.data), {
      type: file.mimetype,
      length: file.size,
      disposition: contentDisposition(file.filename),
    });
  }
}
