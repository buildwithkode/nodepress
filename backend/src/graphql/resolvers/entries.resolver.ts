import { Resolver, Query, Mutation, Args, Int, Context } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { EntriesService } from '../../entries/entries.service';
import { ContentTypeService } from '../../content-type/content-type.service';
import { isPublicContentType } from '../../content-type/public-view';
import { PermissionsService } from '../../permissions/permissions.service';
import { EntryModel, EntryPage, BulkResult, DeleteResult } from '../models/entry.model';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { GqlJwtOptionalGuard } from '../guards/gql-jwt-optional.guard';
import { needsPublish } from '../../entries/entry-status';
import { GqlJwtAuthGuard } from '../guards/gql-jwt-auth.guard';

@Resolver(() => EntryModel)
export class EntriesResolver {
  constructor(
    private readonly entriesService: EntriesService,
    private readonly permissions: PermissionsService,
    private readonly contentTypes: ContentTypeService,
  ) {}

  // ─── Queries ─────────────────────────────────────────────────────────────────

  @UseGuards(GqlJwtOptionalGuard)
  @Query(() => EntryPage, { name: 'entries', description: 'List entries. Authenticated: all statuses of the content types your role may read. Public: published entries of public content types only.' })
  async findAll(
    @Args('contentTypeId', { type: () => Int, nullable: true }) contentTypeId?: number,
    @Args('status', { nullable: true }) status?: string,
    @Args('locale', { nullable: true }) locale?: string,
    @Args('search', { nullable: true }) search?: string,
    @Args('page', { type: () => Int, nullable: true, defaultValue: 1 }) page?: number,
    @Args('limit', { type: () => Int, nullable: true, defaultValue: 20 }) limit?: number,
    @Context() ctx?: any,
  ) {
    const isAuthenticated = !!ctx?.req?.user;
    // Anonymous callers get what the public REST API would list; signed-in
    // users the content types their role may read (an admin, every type).
    const contentTypeIds = isAuthenticated
      ? (await this.permissions.allowedContentTypes(ctx.req.user, 'read'))?.map((ct) => ct.id)
      : (await this.contentTypes.findAll()).filter((ct) => isPublicContentType(ct, 'list')).map((ct) => ct.id);
    return this.entriesService.findAll({
      contentTypeId,
      contentTypeIds,
      status: isAuthenticated ? status : 'published',
      locale,
      search,
      page,
      limit,
      role: ctx?.req?.user,
    }).then((result) => ({ ...result.meta, data: result.data }));
  }

  @UseGuards(GqlJwtOptionalGuard)
  @Query(() => EntryModel, { name: 'entry', nullable: true, description: 'Fetch a single entry by ID (null when your role may not read its content type). Public: published entries of public content types only.' })
  async findOne(
    @Args('id', { type: () => Int }) id: number,
    @Args('populate', { type: () => [String], nullable: true }) populate?: string[],
    @Context() ctx?: any,
  ) {
    try {
      const user = ctx?.req?.user;
      if (user) await this.permissions.assertCanEntries(user, [id], 'read');
      const paths = await this.permissions.readablePopulate(user, id, populate ?? []);
      const entry = await this.entriesService.findOne(id, paths, user);
      if (!ctx?.req?.user && (entry.status !== 'published' || !isPublicContentType(entry.contentType ?? {}, 'read'))) {
        return null;
      }
      return entry;
    } catch {
      return null;
    }
  }

  // ─── Mutations ────────────────────────────────────────────────────────────────

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => EntryModel, { name: 'createEntry', description: 'Create a new entry. Needs create permission on the content type.' })
  async createEntry(
    @Args('contentTypeId', { type: () => Int }) contentTypeId: number,
    @Args('slug') slug: string,
    @Args('locale', { nullable: true, defaultValue: 'en' }) locale: string,
    @Args('status', { nullable: true, defaultValue: 'draft' }) status: string,
    @Args('data', { type: () => String, description: 'JSON string of entry field values' }) dataJson: string,
    @Context() ctx: any,
  ) {
    // Same content permissions as POST /api/entries.
    await this.permissions.assertCanContentType(ctx.req.user, contentTypeId, 'create');
    // An explicit null skips the GraphQL default — keep it a draft rather than the service's published.
    const effective = status ?? 'draft';
    if (needsPublish(effective)) await this.permissions.assertCanContentType(ctx.req.user, contentTypeId, 'publish');
    return this.entriesService.create(
      { contentTypeId, slug, locale, status: effective as any, data: JSON.parse(dataJson) },
      ctx.req?.user?.id,
      ctx.req?.user,
    );
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => EntryModel, { name: 'updateEntry', description: 'Update an existing entry.' })
  async updateEntry(
    @Args('id', { type: () => Int }) id: number,
    @Args('data', { type: () => String, nullable: true, description: 'JSON string of updated field values' }) dataJson?: string,
    @Args('status', { nullable: true }) status?: string,
    @Args('slug', { nullable: true }) slug?: string,
    @Context() ctx?: any,
  ) {
    await this.permissions.assertCanEntries(ctx.req.user, [id], 'update');
    if (needsPublish(status)) await this.permissions.assertCanEntries(ctx.req.user, [id], 'publish');
    return this.entriesService.update(
      id,
      { data: dataJson ? JSON.parse(dataJson) : undefined, status: status as any, slug },
      ctx?.req?.user?.id,
      ctx?.req?.user,
    );
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => DeleteResult, { name: 'deleteEntry', description: 'Soft-delete an entry (recoverable). Needs delete permission.' })
  async deleteEntry(@Args('id', { type: () => Int }) id: number, @Context() ctx: any) {
    await this.permissions.assertCanEntries(ctx.req.user, [id], 'delete');
    return this.entriesService.remove(id);
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Roles('admin')
  @Mutation(() => DeleteResult, { name: 'purgeEntry', description: 'Permanently delete a soft-deleted entry. Admin only.' })
  purgeEntry(@Args('id', { type: () => Int }) id: number) {
    return this.entriesService.purge(id);
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => EntryModel, { name: 'restoreEntry', description: 'Restore a soft-deleted entry.' })
  async restoreEntry(@Args('id', { type: () => Int }) id: number, @Context() ctx: any) {
    await this.permissions.assertCanEntries(ctx.req.user, [id], 'delete', { includeDeleted: true });
    return this.entriesService.restore(id);
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => EntryModel, { name: 'restoreEntryVersion', description: 'Restore an entry to a previous version.' })
  async restoreVersion(
    @Args('entryId', { type: () => Int }) entryId: number,
    @Args('versionId', { type: () => Int }) versionId: number,
    @Context() ctx?: any,
  ) {
    await this.permissions.assertCanEntries(ctx.req.user, [entryId], 'update');
    return this.entriesService.restoreVersion(entryId, versionId, ctx?.req?.user?.id);
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => BulkResult, { name: 'bulkDeleteEntries', description: 'Soft-delete multiple entries.' })
  async bulkDelete(@Args('ids', { type: () => [Int] }) ids: number[], @Context() ctx: any) {
    await this.permissions.assertCanEntries(ctx.req.user, ids, 'delete');
    return this.entriesService.bulkDelete(ids);
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => BulkResult, { name: 'bulkPublishEntries', description: 'Publish multiple entries.' })
  async bulkPublish(@Args('ids', { type: () => [Int] }) ids: number[], @Context() ctx: any) {
    await this.permissions.assertCanEntries(ctx.req.user, ids, 'publish');
    return this.entriesService.bulkPublish(ids);
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => BulkResult, { name: 'bulkArchiveEntries', description: 'Archive multiple entries.' })
  async bulkArchive(@Args('ids', { type: () => [Int] }) ids: number[], @Context() ctx: any) {
    await this.permissions.assertCanEntries(ctx.req.user, ids, 'publish');
    return this.entriesService.bulkArchive(ids);
  }

  @UseGuards(GqlJwtAuthGuard, RolesGuard)
  @Mutation(() => BulkResult, { name: 'bulkSetPendingReviewEntries', description: 'Set multiple entries to pending_review.' })
  async bulkSetPendingReview(@Args('ids', { type: () => [Int] }) ids: number[], @Context() ctx: any) {
    await this.permissions.assertCanEntries(ctx.req.user, ids, 'update');
    return this.entriesService.bulkSetPendingReview(ids);
  }
}
