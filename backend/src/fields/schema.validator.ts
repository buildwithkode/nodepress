import { Injectable, BadRequestException } from '@nestjs/common';
import {
  ALL_FIELD_TYPES,
  INDEXABLE_FIELD_TYPES,
  SIMPLE_FIELD_TYPES,
  SimpleFieldType,
  FieldDef,
} from './field.types';
import { conditionErrors } from './field-condition';
import { FIELD_WIDTHS } from './field.types';

/**
 * How deep repeaters, groups and flexible fields may nest: a flexible field
 * whose layout has a repeater of groups is 3 levels. Like ACF's flexible
 * content, but bounded — every level multiplies editor and query work.
 */
export const MAX_NESTING = 3;

/**
 * SchemaValidator — validates that a content type schema (array of field defs)
 * is structurally correct before it is persisted.
 *
 * Call validate() and it throws BadRequestException with all problems collected.
 */
@Injectable()
export class SchemaValidator {
  /** Field name: must start with letter/underscore, contain only [a-z0-9_] */
  private static readonly NAME_RE = /^[a-z_][a-z0-9_]*$/;
  /** A field directly inside a layout of a top-level flexible field — may use a component. */
  private static readonly LAYOUT_FIELD_PATH = /^schema\[\d+\]\.options\.layouts\[\d+\]\.fields\[\d+\]$/;

  // ─── Public entry point ────────────────────────────────────────────────────

  validate(schema: unknown): FieldDef[] {
    const errors: string[] = [];

    if (!Array.isArray(schema)) {
      throw new BadRequestException('schema must be an array of field definitions');
    }

    const fields = schema as any[];
    const names = new Set<string>();

    for (let i = 0; i < fields.length; i++) {
      this.validateField(fields[i], `schema[${i}]`, names, errors, 0);
    }
    errors.push(...conditionErrors(fields, (i) => `schema[${i}]`));

    if (errors.length) {
      throw new BadRequestException({ message: 'Invalid schema', errors });
    }

    return fields as FieldDef[];
  }

  // ─── Field-level validation ────────────────────────────────────────────────

  private validateField(
    field: any,
    path: string,
    names: Set<string>,
    errors: string[],
    /** How many repeaters/groups/flexible fields this field is inside (0 = top level). */
    depth: number,
  ): void {
    const isSubField = depth > 0;
    if (typeof field !== 'object' || field === null || Array.isArray(field)) {
      errors.push(`${path}: must be an object`);
      return;
    }

    // name
    if (typeof field.name !== 'string' || !field.name) {
      errors.push(`${path}.name: required string`);
    } else if (!SchemaValidator.NAME_RE.test(field.name)) {
      errors.push(
        `${path}.name "${field.name}": must be lowercase letters, digits, or underscores, starting with a letter or underscore`,
      );
    } else if (names.has(field.name)) {
      errors.push(`${path}.name "${field.name}": duplicate field name`);
    } else {
      names.add(field.name);
    }

    // type
    if (!ALL_FIELD_TYPES.includes(field.type)) {
      errors.push(
        `${path}.type "${field.type}": must be one of ${ALL_FIELD_TYPES.join(', ')}`,
      );
      return; // can't validate options without knowing the type
    }

    // Repeaters, groups and flexible fields nest, up to MAX_NESTING levels.
    const isContainer = field.type === 'repeater' || field.type === 'flexible' || field.type === 'group';
    if (isContainer && depth >= MAX_NESTING) {
      errors.push(`${path}.type: repeater/flexible/group fields can be nested at most ${MAX_NESTING} levels deep`);
      return;
    }

    // optional top-level flags
    if (field.required !== undefined && typeof field.required !== 'boolean') {
      errors.push(`${path}.required: must be boolean`);
    }
    if (field.label !== undefined && typeof field.label !== 'string') {
      errors.push(`${path}.label: must be string`);
    }
    if (field.description !== undefined && typeof field.description !== 'string') {
      errors.push(`${path}.description: must be string`);
    }
    if (field.width !== undefined && !FIELD_WIDTHS.includes(field.width)) {
      errors.push(`${path}.width: must be one of ${FIELD_WIDTHS.join(', ')}`);
    }
    // `component` marks a field inserted inline from a reusable component.
    if (field.component !== undefined) {
      if (isSubField) {
        errors.push(`${path}.component: only top-level fields can come from an inline component`);
      } else if (typeof field.component !== 'string' || !SchemaValidator.NAME_RE.test(field.component)) {
        errors.push(`${path}.component: must be the name of a component`);
      }
    }
    if (field.indexed !== undefined) {
      if (typeof field.indexed !== 'boolean') {
        errors.push(`${path}.indexed: must be boolean`);
      } else if (field.indexed && (isSubField || !INDEXABLE_FIELD_TYPES.has(field.type))) {
        errors.push(
          `${path}.indexed: only top-level ${[...INDEXABLE_FIELD_TYPES].join(', ')} fields can be indexed`,
        );
      }
    }

    if (field.showInList !== undefined) {
      if (typeof field.showInList !== 'boolean') {
        errors.push(`${path}.showInList: must be boolean`);
      } else if (field.showInList && isSubField) {
        errors.push(`${path}.showInList: only top-level fields can be list columns`);
      }
    }

    // type-specific option validation
    switch (field.type as string) {
      case 'text':
      case 'textarea':
      case 'richtext':
        this.validateTextOptions(field.options, path, errors);
        break;
      case 'number':
        this.validateNumberOptions(field.options, path, errors);
        break;
      case 'boolean':
        this.validateBooleanOptions(field.options, path, errors);
        break;
      case 'select':
        this.validateSelectOptions(field.options, path, errors);
        break;
      case 'image':
        this.validateImageOptions(field.options, path, errors);
        break;
      case 'relation':
        this.validateRelationOptions(field, path, errors, isSubField);
        break;
      case 'repeater':
        this.validateRepeaterOptions(field.options, path, errors, depth);
        break;
      case 'flexible':
        this.validateFlexibleOptions(field.options, path, errors, depth);
        break;
      case 'group':
        this.validateGroupOptions(field.options, path, errors, depth);
        break;
    }
  }

  // ─── Options validators ────────────────────────────────────────────────────

  private validateTextOptions(options: any, path: string, errors: string[]): void {
    if (options === undefined || options === null) return;
    if (typeof options !== 'object') {
      errors.push(`${path}.options: must be an object`);
      return;
    }
    if (options.minLength !== undefined && (!Number.isInteger(options.minLength) || options.minLength < 0)) {
      errors.push(`${path}.options.minLength: must be a non-negative integer`);
    }
    if (options.maxLength !== undefined && (!Number.isInteger(options.maxLength) || options.maxLength < 1)) {
      errors.push(`${path}.options.maxLength: must be a positive integer`);
    }
    if (
      options.minLength !== undefined &&
      options.maxLength !== undefined &&
      options.minLength > options.maxLength
    ) {
      errors.push(`${path}.options: minLength must not exceed maxLength`);
    }
    if (options.pattern !== undefined) {
      if (typeof options.pattern !== 'string') {
        errors.push(`${path}.options.pattern: must be a string`);
      } else {
        try { new RegExp(options.pattern); } catch {
          errors.push(`${path}.options.pattern: invalid regular expression`);
        }
      }
    }
  }

  private validateNumberOptions(options: any, path: string, errors: string[]): void {
    if (options === undefined || options === null) return;
    if (typeof options !== 'object') {
      errors.push(`${path}.options: must be an object`);
      return;
    }
    if (options.min !== undefined && typeof options.min !== 'number') {
      errors.push(`${path}.options.min: must be a number`);
    }
    if (options.max !== undefined && typeof options.max !== 'number') {
      errors.push(`${path}.options.max: must be a number`);
    }
    if (
      typeof options.min === 'number' &&
      typeof options.max === 'number' &&
      options.min > options.max
    ) {
      errors.push(`${path}.options: min must not exceed max`);
    }
    if (options.integer !== undefined && typeof options.integer !== 'boolean') {
      errors.push(`${path}.options.integer: must be boolean`);
    }
  }

  private validateBooleanOptions(options: any, path: string, errors: string[]): void {
    if (options === undefined || options === null) return;
    if (options.defaultValue !== undefined && typeof options.defaultValue !== 'boolean') {
      errors.push(`${path}.options.defaultValue: must be boolean`);
    }
  }

  private validateSelectOptions(options: any, path: string, errors: string[]): void {
    if (!options || typeof options !== 'object') {
      errors.push(`${path}.options: required for select fields`);
      return;
    }
    // A shared choice list (`options.choiceList`) fills choices/choiceLabels in
    // on save (ChoiceListsService.expand). Content types are expanded before
    // they get here; a component's fields are expanded as they are written.
    const listName = options.choiceList;
    if (listName !== undefined && (typeof listName !== 'string' || !listName.trim())) {
      errors.push(`${path}.options.choiceList: must be the name of a choice list`);
    }
    if (options.choiceLabels !== undefined && (
      !options.choiceLabels || typeof options.choiceLabels !== 'object' || Array.isArray(options.choiceLabels) ||
      Object.values(options.choiceLabels).some((l) => typeof l !== 'string')
    )) {
      errors.push(`${path}.options.choiceLabels: must be an object of value → label strings`);
    }
    if (typeof listName === 'string' && listName.trim() && options.choices === undefined) {
      // choices come from the list when it is written
    } else if (!Array.isArray(options.choices) || options.choices.length === 0) {
      errors.push(`${path}.options.choices: must be a non-empty array of strings`);
    } else {
      options.choices.forEach((c: any, i: number) => {
        if (typeof c !== 'string' || !c) {
          errors.push(`${path}.options.choices[${i}]: must be a non-empty string`);
        }
      });
      const unique = new Set(options.choices);
      if (unique.size !== options.choices.length) {
        errors.push(`${path}.options.choices: duplicate values are not allowed`);
      }
    }
    if (options.multiple !== undefined && typeof options.multiple !== 'boolean') {
      errors.push(`${path}.options.multiple: must be boolean`);
    }
  }

  private validateRelationOptions(field: any, path: string, errors: string[], isSubField: boolean): void {
    const options = field.options;
    if (options === undefined || options === null) return;
    if (typeof options !== 'object') {
      errors.push(`${path}.options: must be an object`);
      return;
    }
    if (options.cardinality !== undefined && options.cardinality !== 'one' && options.cardinality !== 'many') {
      errors.push(`${path}.options.cardinality: must be "one" or "many"`);
    }
    if (options.mappedBy === undefined || options.mappedBy === '') return;
    // Reverse field: read-only, resolved from the other side's relation field.
    if (typeof options.mappedBy !== 'string' || !SchemaValidator.NAME_RE.test(options.mappedBy)) {
      errors.push(`${path}.options.mappedBy: must be the name of a relation field`);
    }
    if (typeof options.relatedContentType !== 'string' || !options.relatedContentType) {
      errors.push(`${path}.options.relatedContentType: required for a reverse field`);
    }
    if (isSubField) errors.push(`${path}: reverse fields (mappedBy) must be top-level`);
    if (field.required) errors.push(`${path}.required: a reverse field is read-only and can't be required`);
    if (field.indexed) errors.push(`${path}.indexed: index the forward field instead`);
  }

  /** `minItems` / `maxItems` of a list: whole numbers, min ≥ 0, max ≥ 1, min ≤ max. */
  private validateItemLimits(options: any, path: string, errors: string[]): void {
    if (options.minItems !== undefined && (!Number.isInteger(options.minItems) || options.minItems < 0)) {
      errors.push(`${path}.options.minItems: must be a non-negative integer`);
    }
    if (options.maxItems !== undefined && (!Number.isInteger(options.maxItems) || options.maxItems < 1)) {
      errors.push(`${path}.options.maxItems: must be a positive integer`);
    }
    if (
      typeof options.minItems === 'number' &&
      typeof options.maxItems === 'number' &&
      options.minItems > options.maxItems
    ) {
      errors.push(`${path}.options: minItems must not exceed maxItems`);
    }
  }

  /** `multiple` (a list of images), with optional `minItems` / `maxItems` for the list. */
  private validateImageOptions(options: any, path: string, errors: string[]): void {
    if (options === undefined || options === null) return;
    if (typeof options !== 'object' || Array.isArray(options)) {
      errors.push(`${path}.options: must be an object`);
      return;
    }
    if (options.multiple !== undefined && typeof options.multiple !== 'boolean') {
      errors.push(`${path}.options.multiple: must be a boolean`);
    }
    if (!options.multiple && (options.minItems !== undefined || options.maxItems !== undefined)) {
      errors.push(`${path}.options: minItems and maxItems need multiple: true`);
      return;
    }
    this.validateItemLimits(options, path, errors);
  }

  private validateRepeaterOptions(options: any, path: string, errors: string[], depth: number): void {
    if (!options || typeof options !== 'object') {
      errors.push(`${path}.options: required for repeater fields`);
      return;
    }
    this.validateComponentOption(options, path, errors, depth);
    if (!Array.isArray(options.subFields) || options.subFields.length === 0) {
      errors.push(`${path}.options.subFields: must be a non-empty array`);
    } else {
      const subNames = new Set<string>();
      options.subFields.forEach((sf: any, i: number) => {
        this.validateField(sf, `${path}.options.subFields[${i}]`, subNames, errors, depth + 1);
      });
      errors.push(...conditionErrors(options.subFields, (i) => `${path}.options.subFields[${i}]`));
    }
    this.validateItemLimits(options, path, errors);
  }

  /**
   * `options.component` (or a layout's `component`) names a reusable component;
   * its fields are copied in. Components resolve in a content type's top-level
   * fields and in the fields of a top-level flexible field's layouts — deeper
   * containers (and components themselves) list their fields.
   */
  private validateComponentOption(options: any, path: string, errors: string[], depth: number, at = '.options'): void {
    if (options.component === undefined) return;
    if (depth > 0 && !(depth === 1 && SchemaValidator.LAYOUT_FIELD_PATH.test(path))) {
      errors.push(`${path}${at}.component: components can only be used by top-level fields`);
    } else if (typeof options.component !== 'string' || !SchemaValidator.NAME_RE.test(options.component)) {
      errors.push(`${path}${at}.component: must be the name of a component`);
    }
  }

  private validateGroupOptions(options: any, path: string, errors: string[], depth: number): void {
    if (!options || typeof options !== 'object') {
      errors.push(`${path}.options: required for group fields`);
      return;
    }
    this.validateComponentOption(options, path, errors, depth);
    if (!Array.isArray(options.subFields) || options.subFields.length === 0) {
      errors.push(`${path}.options.subFields: must be a non-empty array`);
    } else {
      const subNames = new Set<string>();
      options.subFields.forEach((sf: any, i: number) => {
        this.validateField(sf, `${path}.options.subFields[${i}]`, subNames, errors, depth + 1);
      });
      errors.push(...conditionErrors(options.subFields, (i) => `${path}.options.subFields[${i}]`));
    }
  }

  private validateFlexibleOptions(options: any, path: string, errors: string[], depth: number): void {
    if (!options || typeof options !== 'object') {
      errors.push(`${path}.options: required for flexible fields`);
      return;
    }
    if (!Array.isArray(options.layouts) || options.layouts.length === 0) {
      errors.push(`${path}.options.layouts: must be a non-empty array`);
    } else {
      const layoutNames = new Set<string>();
      options.layouts.forEach((layout: any, i: number) => {
        const lPath = `${path}.options.layouts[${i}]`;
        if (typeof layout.name !== 'string' || !layout.name) {
          errors.push(`${lPath}.name: required string`);
        } else if (!SchemaValidator.NAME_RE.test(layout.name)) {
          errors.push(`${lPath}.name "${layout.name}": must be lowercase letters, digits, or underscores`);
        } else if (layoutNames.has(layout.name)) {
          errors.push(`${lPath}.name "${layout.name}": duplicate layout name`);
        } else {
          layoutNames.add(layout.name);
        }
        if (layout.label !== undefined && typeof layout.label !== 'string') {
          errors.push(`${lPath}.label: must be string`);
        }
        this.validateComponentOption(layout, lPath, errors, depth, '');
        if (!Array.isArray(layout.fields) || layout.fields.length === 0) {
          errors.push(`${lPath}.fields: must be a non-empty array`);
        } else {
          const fieldNames = new Set<string>();
          layout.fields.forEach((f: any, fi: number) => {
            this.validateField(f, `${lPath}.fields[${fi}]`, fieldNames, errors, depth + 1);
          });
          errors.push(...conditionErrors(layout.fields, (fi) => `${lPath}.fields[${fi}]`));
        }
      });
    }
    if (options.minItems !== undefined && (!Number.isInteger(options.minItems) || options.minItems < 0)) {
      errors.push(`${path}.options.minItems: must be a non-negative integer`);
    }
    if (options.maxItems !== undefined && (!Number.isInteger(options.maxItems) || options.maxItems < 1)) {
      errors.push(`${path}.options.maxItems: must be a positive integer`);
    }
  }
}
