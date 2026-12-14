import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import {
  FieldDef,
  SimpleFieldDef,
  TextFieldDef,
  NumberFieldDef,
  SelectFieldDef,
  ImageFieldDef,
  RepeaterFieldDef,
  FlexibleFieldDef,
  GroupFieldDef,
  ContentSchema,
  isReverseRelation,
  RelationFieldDef,
} from './field.types';
import { hiddenFields } from './field-condition';
import { linkValueErrors } from './link';
import { sectionKeyErrors } from '../common/section-keys';

/**
 * DataValidator — validates that entry data satisfies a content type schema.
 *
 * Design choices:
 *  - All errors are collected before throwing (full error list per request).
 *  - Extra keys in data beyond what the schema defines are silently ignored
 *    (allows schema evolution without breaking existing entries).
 *  - Coercion is NOT performed — values must already be the correct JS type.
 *  - Validation runs on create AND update. For partial updates (data is a
 *    subset of all fields) pass `partial: true` to skip required-field checks
 *    for absent keys.
 */
/** A list field's minimum (repeater, flexible, multiple image), or 0 when it has none. */
function listMinimum(field: FieldDef): number {
  const options = (field as any).options;
  const isList = field.type === 'repeater' || field.type === 'flexible' || (field.type === 'image' && options?.multiple);
  return isList && typeof options?.minItems === 'number' && options.minItems > 0 ? options.minItems : 0;
}

/** What a list holds, for its messages. */
const listNoun = (field: FieldDef) => (field.type === 'flexible' ? 'block' : field.type === 'image' ? 'image' : 'item');

@Injectable()
export class DataValidator {

  // ─── Public entry point ────────────────────────────────────────────────────

  validate(
    data: Record<string, unknown>,
    schema: ContentSchema,
    options: { partial?: boolean } = {},
  ): void {
    const errors: string[] = [];
    this.validateFields(data, schema, '', errors, options.partial ?? false);

    if (errors.length) {
      throw new UnprocessableEntityException({ message: 'Data validation failed', errors });
    }
  }

  // ─── Top-level field loop ──────────────────────────────────────────────────

  private validateFields(
    data: Record<string, unknown>,
    schema: ContentSchema,
    pathPrefix: string,
    errors: string[],
    partial: boolean,
  ): void {
    // Fields hidden by their condition are never required.
    const hidden = hiddenFields(schema, data);
    for (let field of schema) {
      const path = pathPrefix ? `${pathPrefix}.${field.name}` : field.name;
      const value = data[field.name];
      const absent = value === undefined || value === null || value === '';

      const min = listMinimum(field);
      if (absent) {
        if (!partial && !hidden.has(field.name)) {
          // A list's minimum makes it mandatory too: empty is fewer than the minimum.
          if (field.required) errors.push(`${path}: required`);
          else if (min) errors.push(`${path}: must have at least ${min} ${listNoun(field)}(s)`);
        }
        continue; // nothing more to validate for absent values
      }

      // A list hidden by its condition isn't held to its minimum (nor is any hidden field to required).
      if (hidden.has(field.name) && min) field = { ...field, options: { ...(field as any).options, minItems: undefined } } as FieldDef;

      switch (field.type) {
        case 'text':
        case 'textarea':
        case 'richtext':
          this.validateText(value, field as TextFieldDef, path, errors);
          break;
        case 'number':
          this.validateNumber(value, field as NumberFieldDef, path, errors);
          break;
        case 'boolean':
          this.validateBoolean(value, path, errors);
          break;
        case 'select':
          this.validateSelect(value, field as SelectFieldDef, path, errors);
          break;
        case 'image':
          if ((field as ImageFieldDef).options?.multiple) {
            this.validateImageList(value, field as ImageFieldDef, path, errors, partial);
          } else {
            this.validateImage(value, path, errors);
          }
          break;
        case 'relation':
          if (isReverseRelation(field)) {
            const { relatedContentType, mappedBy } = (field as RelationFieldDef).options;
            errors.push(`${path}: is read-only — it lists the ${relatedContentType} entries whose "${mappedBy}" points here`);
          } else {
            this.validateRelation(value, path, errors);
          }
          break;
        case 'color':
          this.validateColor(value, path, errors);
          break;
        case 'link':
          errors.push(...linkValueErrors(value, path));
          break;
        case 'date':
          this.validateDate(value, path, errors);
          break;
        case 'datetime':
          this.validateDatetime(value, path, errors);
          break;
        case 'json':
          this.validateJson(value, path, errors);
          break;
        case 'repeater':
          this.validateRepeater(value, field as RepeaterFieldDef, path, errors, partial);
          break;
        case 'flexible':
          this.validateFlexible(value, field as FlexibleFieldDef, path, errors, partial);
          break;
        case 'group':
          this.validateGroup(value, field as GroupFieldDef, path, errors, partial);
          break;
      }
    }
  }

  // ─── Simple type validators ────────────────────────────────────────────────

  private validateText(
    value: unknown,
    field: TextFieldDef,
    path: string,
    errors: string[],
  ): void {
    if (typeof value !== 'string') {
      errors.push(`${path}: must be a string`);
      return;
    }
    const opts = field.options;
    if (!opts) return;

    if (opts.minLength !== undefined && value.length < opts.minLength) {
      errors.push(`${path}: must be at least ${opts.minLength} characters`);
    }
    if (opts.maxLength !== undefined && value.length > opts.maxLength) {
      errors.push(`${path}: must be at most ${opts.maxLength} characters`);
    }
    if (opts.pattern) {
      try {
        if (!new RegExp(opts.pattern).test(value)) {
          errors.push(`${path}: does not match required pattern`);
        }
      } catch {
        // invalid pattern — already caught by schema validator, skip here
      }
    }
  }

  private validateNumber(
    value: unknown,
    field: NumberFieldDef,
    path: string,
    errors: string[],
  ): void {
    if (typeof value !== 'number' || !isFinite(value)) {
      errors.push(`${path}: must be a finite number`);
      return;
    }
    const opts = field.options;
    if (!opts) return;

    if (opts.integer && !Number.isInteger(value)) {
      errors.push(`${path}: must be an integer`);
    }
    if (opts.min !== undefined && value < opts.min) {
      errors.push(`${path}: must be ≥ ${opts.min}`);
    }
    if (opts.max !== undefined && value > opts.max) {
      errors.push(`${path}: must be ≤ ${opts.max}`);
    }
  }

  private validateBoolean(value: unknown, path: string, errors: string[]): void {
    if (typeof value !== 'boolean') {
      errors.push(`${path}: must be a boolean`);
    }
  }

  private validateSelect(
    value: unknown,
    field: SelectFieldDef,
    path: string,
    errors: string[],
  ): void {
    const { choices, multiple } = field.options;

    if (multiple) {
      if (!Array.isArray(value)) {
        errors.push(`${path}: must be an array (multiple select)`);
        return;
      }
      (value as unknown[]).forEach((v, i) => {
        if (typeof v !== 'string') {
          errors.push(`${path}[${i}]: must be a string`);
        } else if (!choices.includes(v)) {
          errors.push(`${path}[${i}]: "${v}" is not a valid choice (${choices.join(', ')})`);
        }
      });
    } else {
      if (typeof value !== 'string') {
        errors.push(`${path}: must be a string`);
        return;
      }
      if (!choices.includes(value)) {
        errors.push(`${path}: "${value}" is not a valid choice (${choices.join(', ')})`);
      }
    }
  }

  /** A multiple image field: a list of images, within its min/max. Required means at least one. */
  private validateImageList(value: unknown, field: ImageFieldDef, path: string, errors: string[], partial: boolean): void {
    if (!Array.isArray(value)) {
      errors.push(`${path}: must be an array of images ({ url, alt } objects)`);
      return;
    }
    const { minItems, maxItems } = field.options ?? {};
    if (field.required && !partial && value.length === 0) errors.push(`${path}: required`);
    if (minItems !== undefined && value.length < minItems) {
      errors.push(`${path}: must have at least ${minItems} image(s)`);
    }
    if (maxItems !== undefined && value.length > maxItems) {
      errors.push(`${path}: must have at most ${maxItems} image(s)`);
    }
    value.forEach((item, i) => this.validateImage(item, `${path}[${i}]`, errors));
  }

  private validateImage(value: unknown, path: string, errors: string[]): void {
    // Legacy: plain URL string
    if (typeof value === 'string') {
      if (!value) errors.push(`${path}: must be a non-empty URL`);
      return;
    }
    // Current: { url, alt? } object
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const img = value as Record<string, unknown>;
      if (typeof img.url !== 'string' || !img.url) {
        errors.push(`${path}.url: must be a non-empty string`);
      }
      if (img.alt !== undefined && typeof img.alt !== 'string') {
        errors.push(`${path}.alt: must be a string`);
      }
      return;
    }
    errors.push(`${path}: must be a URL string or { url, alt } object`);
  }

  private validateRelation(value: unknown, path: string, errors: string[]): void {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (Array.isArray(value)) {
      value.forEach((v, i) => {
        if (typeof v !== 'string' || !uuidRe.test(v)) {
          errors.push(`${path}[${i}]: must be a valid UUID (publicId)`);
        }
      });
    } else if (typeof value === 'string') {
      if (!uuidRe.test(value)) {
        errors.push(`${path}: must be a valid UUID (publicId)`);
      }
    } else {
      errors.push(`${path}: must be a UUID string or array of UUID strings`);
    }
  }

  private validateColor(value: unknown, path: string, errors: string[]): void {
    if (typeof value !== 'string') {
      errors.push(`${path}: must be a string`);
      return;
    }
    if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)) {
      errors.push(`${path}: must be a valid hex color (e.g. #ff0000 or #f00)`);
    }
  }

  private validateDate(value: unknown, path: string, errors: string[]): void {
    if (typeof value !== 'string') {
      errors.push(`${path}: must be a string`);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || isNaN(Date.parse(value))) {
      errors.push(`${path}: must be a valid ISO date (YYYY-MM-DD)`);
    }
  }

  private validateDatetime(value: unknown, path: string, errors: string[]): void {
    if (typeof value !== 'string') {
      errors.push(`${path}: must be a string`);
      return;
    }
    if (isNaN(new Date(value).getTime())) {
      errors.push(`${path}: must be a valid ISO datetime`);
    }
  }

  private validateJson(value: unknown, path: string, errors: string[]): void {
    if (typeof value !== 'object' || value === null) {
      errors.push(`${path}: must be a JSON object or array`);
    }
  }

  // ─── Complex type validators ───────────────────────────────────────────────

  private validateRepeater(
    value: unknown,
    field: RepeaterFieldDef,
    path: string,
    errors: string[],
    partial: boolean,
  ): void {
    if (!Array.isArray(value)) {
      errors.push(`${path}: must be an array`);
      return;
    }

    const { subFields, minItems, maxItems } = field.options;

    if (minItems !== undefined && value.length < minItems) {
      errors.push(`${path}: must have at least ${minItems} item(s)`);
    }
    if (maxItems !== undefined && value.length > maxItems) {
      errors.push(`${path}: must have at most ${maxItems} item(s)`);
    }

    value.forEach((item, i) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        errors.push(`${path}[${i}]: must be an object`);
        return;
      }
      this.validateFields(
        item as Record<string, unknown>,
        subFields as FieldDef[],
        `${path}[${i}]`,
        errors,
        partial,
      );
    });
  }

  private validateGroup(
    value: unknown,
    field: GroupFieldDef,
    path: string,
    errors: string[],
    partial: boolean,
  ): void {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      errors.push(`${path}: must be an object`);
      return;
    }
    this.validateFields(
      value as Record<string, unknown>,
      field.options.subFields as FieldDef[],
      path,
      errors,
      partial,
    );
  }

  private validateFlexible(
    value: unknown,
    field: FlexibleFieldDef,
    path: string,
    errors: string[],
    partial: boolean,
  ): void {
    if (!Array.isArray(value)) {
      errors.push(`${path}: must be an array`);
      return;
    }

    const { layouts, minItems, maxItems } = field.options;
    const layoutMap = new Map(layouts.map((l) => [l.name, l]));
    errors.push(...sectionKeyErrors(value, path));

    if (minItems !== undefined && value.length < minItems) {
      errors.push(`${path}: must have at least ${minItems} block(s)`);
    }
    if (maxItems !== undefined && value.length > maxItems) {
      errors.push(`${path}: must have at most ${maxItems} block(s)`);
    }

    value.forEach((item, i) => {
      const blockPath = `${path}[${i}]`;

      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        errors.push(`${blockPath}: must be an object`);
        return;
      }

      const block = item as Record<string, unknown>;
      const layoutName = block['_layout'];

      if (typeof layoutName !== 'string' || !layoutName) {
        errors.push(`${blockPath}._layout: required — must be one of: ${layouts.map((l) => l.name).join(', ')}`);
        return;
      }

      const layout = layoutMap.get(layoutName);
      if (!layout) {
        errors.push(
          `${blockPath}._layout: "${layoutName}" is not a defined layout (${layouts.map((l) => l.name).join(', ')})`,
        );
        return;
      }

      this.validateFields(
        block,
        layout.fields as FieldDef[],
        blockPath,
        errors,
        partial,
      );
    });
  }
}
