import { UnprocessableEntityException } from '@nestjs/common';
import { SchemaValidator } from './schema.validator';
import { DataValidator } from './data.validator';
import { buildOpenApiDocument } from '../openapi/openapi.builder';
import { generateTypeScriptDefinitions } from '../common/type-generator';

const schemaOf = (schema: unknown) => new SchemaValidator().validate(schema);

const errorsFor = (data: any, schema: any): string[] => {
  try {
    new DataValidator().validate(data, schema);
    return [];
  } catch (err) {
    expect(err).toBeInstanceOf(UnprocessableEntityException);
    return ((err as UnprocessableEntityException).getResponse() as any).errors;
  }
};

const img = (n: number) => ({ url: `/uploads/${n}.jpg`, alt: `Photo ${n}` });

describe('multiple images: field settings', () => {
  it('takes multiple with optional limits', () => {
    const [field] = schemaOf([{ name: 'photos', type: 'image', options: { multiple: true, minItems: 1, maxItems: 6 } }]);
    expect(field.options).toEqual({ multiple: true, minItems: 1, maxItems: 6 });
  });

  it('keeps a plain image field as it was', () => {
    expect(() => schemaOf([{ name: 'cover', type: 'image' }])).not.toThrow();
    expect(() => schemaOf([{ name: 'cover', type: 'image', options: {} }])).not.toThrow();
  });

  it('refuses limits without multiple, a non-boolean multiple and min above max', () => {
    expect(() => schemaOf([{ name: 'cover', type: 'image', options: { maxItems: 3 } }])).toThrow('Invalid schema');
    expect(() => schemaOf([{ name: 'photos', type: 'image', options: { multiple: 'yes' } }])).toThrow('Invalid schema');
    expect(() => schemaOf([{ name: 'photos', type: 'image', options: { multiple: true, minItems: 4, maxItems: 2 } }])).toThrow('Invalid schema');
    expect(() => schemaOf([{ name: 'photos', type: 'image', options: { multiple: true, maxItems: 0 } }])).toThrow('Invalid schema');
  });

  it('works inside a repeater too', () => {
    expect(() => schemaOf([{
      name: 'locations', type: 'repeater',
      options: { subFields: [{ name: 'name', type: 'text' }, { name: 'photos', type: 'image', options: { multiple: true, maxItems: 20 } }] },
    }])).not.toThrow();
  });
});

describe('multiple images: entry data', () => {
  const schema = [{ name: 'photos', type: 'image', options: { multiple: true, minItems: 2, maxItems: 3 } }];

  it('takes a list of images within the limits', () => {
    expect(errorsFor({ photos: [img(1), img(2)] }, schema)).toEqual([]);
    expect(errorsFor({ photos: [img(1), img(2), img(3)] }, schema)).toEqual([]);
  });

  it('counts against min and max', () => {
    expect(errorsFor({ photos: [img(1)] }, schema).join('\n')).toContain('at least 2 image(s)');
    expect(errorsFor({ photos: [img(1), img(2), img(3), img(4)] }, schema).join('\n')).toContain('at most 3 image(s)');
  });

  it('wants a list, of images', () => {
    expect(errorsFor({ photos: img(1) }, schema).join('\n')).toContain('must be an array of images');
    expect(errorsFor({ photos: [img(1), { alt: 'no address' }] }, schema).join('\n')).toContain('photos[1].url');
  });

  it('treats required as at least one image', () => {
    const required = [{ name: 'photos', type: 'image', required: true, options: { multiple: true } }];
    expect(errorsFor({ photos: [] }, required).join('\n')).toContain('photos: required');
    expect(errorsFor({ photos: [img(1)] }, required)).toEqual([]);
  });

  it('leaves a single image field taking one image', () => {
    const single = [{ name: 'cover', type: 'image' }];
    expect(errorsFor({ cover: img(1) }, single)).toEqual([]);
    expect(errorsFor({ cover: [img(1)] }, single).join('\n')).toContain('must be a URL string or { url, alt } object');
  });
});

describe('repeater limits', () => {
  const schema = [{ name: 'stats', type: 'repeater', options: { subFields: [{ name: 'label', type: 'text' }], minItems: 1, maxItems: 3 } }];

  it('are checked as settings', () => {
    expect(() => schemaOf(schema)).not.toThrow();
    expect(() => schemaOf([{ ...schema[0], options: { ...schema[0].options, minItems: 5 } }])).toThrow('Invalid schema');
  });

  it('are checked on entries', () => {
    expect(errorsFor({ stats: [] }, schema).join('\n')).toContain('at least 1 item(s)');
    expect(errorsFor({ stats: [{}, {}, {}, {}] }, schema).join('\n')).toContain('at most 3 item(s)');
    expect(errorsFor({ stats: [{ label: 'a' }] }, schema)).toEqual([]);
  });
});

describe('multiple images: API descriptions', () => {
  const gallery = {
    name: 'gallery',
    schema: [
      { name: 'photos', type: 'image', options: { multiple: true, maxItems: 4 } },
      { name: 'cover', type: 'image' },
    ],
  };

  it('describe a list of images in OpenAPI', () => {
    const p = buildOpenApiDocument([gallery]).components.schemas.GalleryData.properties;
    const inner = (s: any) => s.oneOf?.[0] ?? s;
    expect(inner(p.photos)).toEqual({ type: 'array', items: { $ref: '#/components/schemas/NodePressImage' }, maxItems: 4 });
    expect(inner(p.cover)).toEqual({ $ref: '#/components/schemas/NodePressImage' });
  });

  it('type a list of images in generated TypeScript', () => {
    const ts = generateTypeScriptDefinitions([gallery]);
    expect(ts).toContain('photos?: Array<{ url: string; alt?: string }>');
    expect(ts).toContain('cover?: { url: string; alt?: string }');
  });
});

describe('a minimum makes a list mandatory', () => {
  const photos = [{ name: 'photos', type: 'image', options: { multiple: true, minItems: 3, maxItems: 5 } }];
  const stats = [{ name: 'stats', type: 'repeater', options: { subFields: [{ name: 'label', type: 'text' }], minItems: 2 } }];
  const blocks = [{ name: 'sections', type: 'flexible', options: { layouts: [{ name: 'hero', fields: [] }], minItems: 1 } }];

  it('refuses a missing or empty list, not only a short one', () => {
    expect(errorsFor({}, photos).join('\n')).toContain('photos: must have at least 3 image(s)');
    expect(errorsFor({ photos: [] }, photos).join('\n')).toContain('at least 3 image(s)');
    expect(errorsFor({}, stats).join('\n')).toContain('stats: must have at least 2 item(s)');
    expect(errorsFor({}, blocks).join('\n')).toContain('sections: must have at least 1 block(s)');
  });

  it('takes min to max, and refuses more', () => {
    expect(errorsFor({ photos: [img(1), img(2), img(3)] }, photos)).toEqual([]);
    expect(errorsFor({ photos: [1, 2, 3, 4, 5].map(img) }, photos)).toEqual([]);
    expect(errorsFor({ photos: [1, 2, 3, 4, 5, 6].map(img) }, photos).join('\n')).toContain('at most 5 image(s)');
  });

  it('leaves a list with only a max, or min 0, optional', () => {
    expect(errorsFor({}, [{ name: 'photos', type: 'image', options: { multiple: true, maxItems: 5 } }])).toEqual([]);
    expect(errorsFor({}, [{ name: 'stats', type: 'repeater', options: { subFields: [], minItems: 0 } }])).toEqual([]);
  });

  it('is not checked for a field its condition hides, or on a partial update', () => {
    const conditional = [
      { name: 'show_gallery', type: 'boolean' },
      { ...photos[0], condition: { field: 'show_gallery', op: 'eq', value: true } },
    ];
    expect(errorsFor({ show_gallery: false }, conditional)).toEqual([]);
    expect(errorsFor({ show_gallery: false, photos: [img(1)] }, conditional)).toEqual([]);
    expect(errorsFor({ show_gallery: true }, conditional).join('\n')).toContain('at least 3 image(s)');
    expect(() => new DataValidator().validate({}, photos as any, { partial: true })).not.toThrow();
  });

  it('applies to each row of a repeater', () => {
    const tabs = [{ name: 'tabs', type: 'repeater', options: { subFields: [{ name: 'slides', type: 'image', options: { multiple: true, minItems: 1 } }] } }];
    expect(errorsFor({ tabs: [{ slides: [img(1)] }, {}] }, tabs).join('\n')).toContain('tabs[1].slides: must have at least 1 image(s)');
  });
});
