import { FieldIndexService } from './field-index.service';
import { Test, TestingModule } from '@nestjs/testing';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { ContentTypeService } from './content-type.service';
import { PrismaService } from '../prisma/prisma.service';
import { AppCacheService } from '../cache/app-cache.service';
import { SchemaValidator } from '../fields/schema.validator';
import { FormGenerator } from '../fields/form.generator';

// ── Fixtures ──────────────────────────────────────────────────────────────────

const mockCT = {
  id: 1,
  name: 'blog',
  schema: [{ name: 'title', type: 'text', required: true }],
  allowedMethods: null,
  createdAt: new Date(),
};

// ── Mocks ─────────────────────────────────────────────────────────────────────

const mockPrisma = {
  contentType: {
    findUnique:  jest.fn(),
    findFirst:   jest.fn(),
    findMany:    jest.fn(),
    create:      jest.fn(),
    update:      jest.fn(),
    delete:      jest.fn(),
    aggregate:   jest.fn(),
  },
  contentTypeSchemaVersion: { create: jest.fn() },
  entry: { count: jest.fn(), findMany: jest.fn() },
  $executeRaw: jest.fn(),
};

const mockCache = {
  get:              jest.fn().mockResolvedValue(undefined),
  set:              jest.fn(),
  del:              jest.fn(),
  invalidatePrefix: jest.fn(),
};

const mockSchemaValidator = { validate: jest.fn((s) => s) };
const mockFormGenerator   = { generate: jest.fn().mockReturnValue([]) };

// ── Suite ─────────────────────────────────────────────────────────────────────

describe('ContentTypeService', () => {
  let service: ContentTypeService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContentTypeService,
        { provide: PrismaService,    useValue: mockPrisma },
        { provide: AppCacheService,  useValue: mockCache },
        { provide: SchemaValidator,  useValue: mockSchemaValidator },
        { provide: FormGenerator,    useValue: mockFormGenerator },
        { provide: FieldIndexService, useValue: { sync: jest.fn(), dropAll: jest.fn() } },
      ],
    }).compile();

    service = module.get<ContentTypeService>(ContentTypeService);
  });

  // ── create ─────────────────────────────────────────────────────────────────

  describe('create()', () => {
    it('creates a content type with normalized name', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(null);
      mockPrisma.contentType.create.mockResolvedValue(mockCT);
      mockPrisma.contentType.aggregate.mockResolvedValue({ _max: { position: 4 } });

      const result = await service.create({ name: 'Blog Posts', schema: [] } as any);
      // name normalized to snake_case
      expect(mockPrisma.contentType.create.mock.calls[0][0].data.position).toBe(5);
      expect(mockPrisma.contentType.create.mock.calls[0][0].data.name).toBe('blog_posts');
    });

    it('throws ConflictException for duplicate name', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT);
      await expect(service.create({ name: 'blog', schema: [] } as any)).rejects.toThrow(ConflictException);
    });

    it('throws BadRequestException for reserved name "auth"', async () => {
      await expect(service.create({ name: 'auth', schema: [] } as any)).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException for reserved name "media"', async () => {
      await expect(service.create({ name: 'media', schema: [] } as any)).rejects.toThrow(BadRequestException);
    });
  });

  // ── findAll ────────────────────────────────────────────────────────────────

  describe('findAll()', () => {
    it('returns all content types', async () => {
      mockPrisma.contentType.findMany.mockResolvedValue([mockCT]);
      const result = await service.findAll();
      expect(result).toHaveLength(1);
    });
  });

  // ── findOne ────────────────────────────────────────────────────────────────

  describe('findOne()', () => {
    it('returns content type by id', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT);
      expect(await service.findOne(1)).toEqual(mockCT);
    });

    it('throws NotFoundException for unknown id', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(null);
      await expect(service.findOne(99)).rejects.toThrow(NotFoundException);
    });
  });

  // ── update ─────────────────────────────────────────────────────────────────

  describe('update()', () => {
    it('snapshots schema version before updating', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT);
      mockPrisma.contentType.findFirst.mockResolvedValue(null);
      mockPrisma.contentType.update.mockResolvedValue(mockCT);
      mockPrisma.entry.count.mockResolvedValue(0);

      await service.update(1, { schema: [{ name: 'title', type: 'text' }] } as any, 1);
      expect(mockPrisma.contentTypeSchemaVersion.create).toHaveBeenCalled();
    });

    it('invalidates cache after update', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT);
      mockPrisma.contentType.findFirst.mockResolvedValue(null);
      mockPrisma.contentType.update.mockResolvedValue(mockCT);
      mockPrisma.entry.count.mockResolvedValue(0);

      await service.update(1, { schema: [] } as any, 1);
      expect(mockCache.invalidatePrefix).toHaveBeenCalled();
    });

    it('returns warnings when required field added to type with existing entries', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT);
      mockPrisma.contentType.findFirst.mockResolvedValue(null);
      mockPrisma.contentType.update.mockResolvedValue({ ...mockCT, schema: [{ name: 'new_field', type: 'text', required: true }] });
      mockPrisma.entry.count.mockResolvedValue(5); // 5 existing entries

      // Old schema has 'title'; new schema replaces it with 'new_field' (required).
      // Warnings: (1) "title" removed, (2) "new_field" is new + required.
      const newSchema = [{ name: 'new_field', type: 'text', required: true }];
      const result = await service.update(1, { schema: newSchema } as any, 1) as any;
      expect(result.warnings).toBeDefined();
      expect(result.warnings.length).toBeGreaterThanOrEqual(2);
      // One warning must mention new_field, another must mention title
      expect(result.warnings.some((w: string) => w.includes('new_field'))).toBe(true);
      expect(result.warnings.some((w: string) => w.includes('title'))).toBe(true);
    });

    it('warns when field removed from type with existing entries', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT); // has 'title' field
      mockPrisma.contentType.findFirst.mockResolvedValue(null);
      mockPrisma.contentType.update.mockResolvedValue({ ...mockCT, schema: [] }); // removed 'title'
      mockPrisma.entry.count.mockResolvedValue(3);

      const result = await service.update(1, { schema: [] } as any, 1) as any;
      expect(result.warnings).toBeDefined();
      expect(result.warnings[0]).toContain('title');
    });

    it('makes a type with one page a single-entry type', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT);
      mockPrisma.contentType.update.mockResolvedValue({ ...mockCT, singleEntry: true });
      mockPrisma.entry.count.mockResolvedValue(1);
      mockPrisma.entry.findMany.mockResolvedValue([{ slug: 'footer' }]);

      await service.update(1, { singleEntry: true } as any, 1);
      expect(mockPrisma.contentType.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ singleEntry: true }) }));
    });

    it('refuses single-entry for a type that already has several pages', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT);
      mockPrisma.entry.findMany.mockResolvedValue([{ slug: 'one' }, { slug: 'two' }]);

      await expect(service.update(1, { singleEntry: true } as any, 1)).rejects.toThrow(BadRequestException);
      expect(mockPrisma.contentType.update).not.toHaveBeenCalled();
    });
  });

  // ── remove ─────────────────────────────────────────────────────────────────

  describe('remove()', () => {
    it('deletes content type and busts cache', async () => {
      mockPrisma.contentType.findUnique.mockResolvedValue(mockCT);
      mockPrisma.contentType.delete.mockResolvedValue(mockCT);

      await service.remove(1);
      expect(mockPrisma.contentType.delete).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(mockCache.invalidatePrefix).toHaveBeenCalled();
    });
  });

  // ── importSchemas ──────────────────────────────────────────────────────────

  describe('importSchemas()', () => {
    const existing = { id: 1, name: 'blog', schema: [{ name: 'title', type: 'text' }, { name: 'old', type: 'text' }] };

    beforeEach(() => {
      mockPrisma.contentType.findMany.mockResolvedValue([existing]);
      mockSchemaValidator.validate.mockImplementation((s) => s);
    });

    it('dry run reports field-level changes for existing types', async () => {
      const result: any = await service.importSchemas({
        dryRun: true,
        contentTypes: [
          { name: 'blog', schema: [{ name: 'title', type: 'richtext' }, { name: 'tags', type: 'text' }] },
          { name: 'page', schema: [{ name: 'title', type: 'text' }] },
        ],
      });
      expect(result).toMatchObject({ dryRun: true, valid: true, toCreate: 1, toUpdate: 1 });
      const blog = result.preview.find((p: any) => p.name === 'blog');
      expect(blog.changes).toMatchObject({
        added: ['tags'],
        removed: ['old'],
        typeChanged: [{ name: 'title', from: 'text', to: 'richtext' }],
        unchanged: false,
      });
      expect(result.preview.find((p: any) => p.name === 'page').changes).toBeUndefined();
      expect(mockPrisma.contentType.create).not.toHaveBeenCalled();
    });

    it('dry run catches schemas the validator rejects', async () => {
      mockSchemaValidator.validate.mockImplementation(() => { throw new Error('Field "x" has unknown type'); });
      const result: any = await service.importSchemas({ dryRun: true, contentTypes: [{ name: 'page', schema: [{ name: 'x', type: 'nope' }] }] });
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain('unknown type');
    });

    it('a real import with any invalid schema changes nothing', async () => {
      mockSchemaValidator.validate.mockImplementation((s: any[]) => {
        if (s.some((f) => f.type === 'nope')) throw new Error('bad');
        return s;
      });
      await expect(
        service.importSchemas({
          contentTypes: [
            { name: 'page', schema: [{ name: 'title', type: 'text' }] },
            { name: 'broken', schema: [{ name: 'x', type: 'nope' }] },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.contentType.create).not.toHaveBeenCalled();
      expect(mockPrisma.contentType.update).not.toHaveBeenCalled();
    });
  });

  describe('reorder', () => {
    beforeEach(() => {
      mockPrisma.contentType.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }]);
      mockPrisma.$executeRaw.mockClear();
    });

    it.each([
      ['misses one', [3, 1]],
      ['repeats one', [3, 1, 1]],
      ['names an unknown one', [3, 1, 9]],
    ])('refuses a list that %s', async (_label, ids) => {
      await expect(service.reorder(ids)).rejects.toThrow(BadRequestException);
      expect(mockPrisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('saves a full list and clears the cached list', async () => {
      mockCache.invalidatePrefix.mockClear();
      await service.reorder([3, 1, 2]);
      expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1);
      expect(mockCache.invalidatePrefix).toHaveBeenCalledWith('ct:meta');
    });
  });
});
