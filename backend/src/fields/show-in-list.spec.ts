import { SchemaValidator } from './schema.validator';

describe('showInList', () => {
  const validate = (schema: unknown) => new SchemaValidator().validate(schema);

  it('is kept on top-level fields, groups included', () => {
    const schema = validate([
      { name: 'title', type: 'text', showInList: true },
      { name: 'card', type: 'group', showInList: true, options: { subFields: [{ name: 'excerpt', type: 'text' }] } },
    ]);
    expect(schema.map((f) => f.showInList)).toEqual([true, true]);
  });

  it('must be a boolean', () => {
    expect(() => validate([{ name: 'title', type: 'text', showInList: 'yes' }])).toThrow('Invalid schema');
  });

  it('is refused on sub-fields', () => {
    expect(() => validate([
      { name: 'card', type: 'group', options: { subFields: [{ name: 'excerpt', type: 'text', showInList: true }] } },
    ])).toThrow('Invalid schema');
  });
});
