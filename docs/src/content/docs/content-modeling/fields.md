---
title: Fields
description: The 15 field types, the options every field shares, and the value each one stores.
sidebar:
  order: 2
---

A content type's schema is a list of fields. Each field has a **name**, a **type** and optional settings. This page covers the simple types. [Repeaters, groups and flexible fields](/content-modeling/nested-fields/) hold other fields and have their own page.

## Field types

| Type | Admin input | Stored value |
|---|---|---|
| `text` | single-line input | `"My first post"` |
| `textarea` | multi-line input | `"A short summary…"` |
| `richtext` | WYSIWYG editor | `"<p>Hello <strong>world</strong></p>"` |
| `number` | number input | `42` or `9.99` |
| `boolean` | switch | `true` |
| `select` | dropdown | `"news"`, or `["news", "guides"]` when multiple |
| `image` | media picker | `{ "url": "https://…/photo.jpg", "alt": "A photo" }`, or a list of them when multiple |
| `color` | color picker | `"#ff6b35"` |
| `link` | link dialog: URL, link text, new tab, and a search of your pages | `{ "url": "/contact", "title": "Book a call", "target": "_blank" }` |
| `date` | date picker | `"2026-12-25"` |
| `datetime` | date and time picker | `"2026-12-25T10:30:00.000Z"` |
| `json` | JSON editor | any JSON value |
| `relation` | entry picker | an entry's ID, or a list of them ([Relations](/content-modeling/relations/)) |
| `repeater` | list of rows | `[{ … }, { … }]` ([Nested fields](/content-modeling/nested-fields/)) |
| `group` | fixed set of sub-fields | `{ … }` ([Nested fields](/content-modeling/nested-fields/)) |
| `flexible` | list of blocks, each with its own layout | `[{ "_layout": "hero", … }]` ([Nested fields](/content-modeling/nested-fields/)) |

## Options every field has

```json
{
  "name": "title",
  "label": "Title",
  "type": "text",
  "required": true,
  "description": "Shown on the page and in search results.",
  "indexed": true
}
```

| Option | What it does |
|---|---|
| `name` | The field's key in entry data. Normalized to `snake_case`: "Cover Image" becomes `cover_image`. Must be unique within its level. |
| `label` | What editors see. The admin keeps whatever you typed as the label. |
| `required` | The entry can't be saved without a value. |
| `description` | Help text under the input. |
| `indexed` | Adds a database index so filters on this field stay fast. See [Indexed fields](#indexed-fields). |
| `showInList` | Makes the field a column in the admin's pages list. See [List columns](#list-columns). |
| `condition` | Shows the field only when another field matches. See [Conditional fields](/content-modeling/conditional-fields/). |
| `readRoles` / `writeRoles` | Restricts who can read or change the field, for example `["admin", "editor"]`. Others don't see it in API responses, and their writes to it are refused. |

## Type-specific options

Options go in an `options` object.

### Text, textarea, rich text

```json
{ "name": "headline", "type": "text",
  "options": { "minLength": 10, "maxLength": 80, "pattern": "^[A-Z]" } }
```

`pattern` is a regular expression without delimiters. It's checked by the server as well as the admin. Rich text is sanitized on save: scripts, event handlers and unsafe URLs are removed.

### Number

```json
{ "name": "price", "type": "number", "options": { "min": 0, "max": 10000, "integer": false } }
```

`integer: true` refuses decimals.

### Boolean

```json
{ "name": "featured", "type": "boolean", "options": { "defaultValue": false } }
```

### Select

```json
{ "name": "category", "type": "select",
  "options": { "choices": ["news", "guides", "releases"], "multiple": false } }
```

Entries store the value. With `multiple: true` they store a list of values. Instead of typing choices on every field, point several fields at one shared list with `"choiceList": "category"`. See [Option lists](/content-modeling/choice-lists/).

### Image

Stores the URL of a file from the media library, or any external URL, plus alt text:

```json
"cover": { "url": "https://cms.example.com/uploads/1730000000000-3f2a9c1e.webp", "alt": "Our office" }
```

Entries created before alt text existed may hold a plain URL string, so read both forms. To get resized versions, use the media transform endpoint, or the JavaScript client's `imageUrl()` helper.

#### Multiple images

Tick **Multiple images** on an image field for a list of images instead of one, such as a gallery or a carousel's slides. In the page editor, **Add images** opens the media library, where several can be ticked or uploaded at once. The images show as a grid: drag to reorder, and each has its own alt text.

```json
{ "name": "photos", "type": "image", "options": { "multiple": true, "minItems": 1, "maxItems": 12 } }
```

```json
"photos": [
  { "url": "https://cms.example.com/uploads/beach.webp", "alt": "The beach at dawn" },
  { "url": "https://cms.example.com/uploads/pool.webp", "alt": "The pool" }
]
```

Like repeater rows, each image in the list is given a stable `_id` when it's saved, handy as a React `key`.

`minItems` and `maxItems` are optional, and only allowed with `multiple`. Min 3 and max 5 takes 3, 4 or 5 images; min 3 and max 3, exactly three. A minimum makes the field mandatory: an empty field counts as too few. Once the maximum is reached, **Add images** is turned off; the API refuses a list that's too short or too long. **Required** with no minimum means at least one image. The OpenAPI document describes the field as an array of `NodePressImage`, GraphQL as `[Image!]`, and generated TypeScript as `Array<{ url: string; alt?: string }>`. SEO and JSON-LD use the first image.

An image field can be switched to multiple later, but entries keep their single image until they're saved again: read both forms, or move the data with a script.

### Date and datetime

```json
{ "name": "event_date", "type": "date", "options": { "min": "2026-01-01", "max": "2026-12-31" } }
```

`date` stores `YYYY-MM-DD`. `datetime` stores an ISO 8601 timestamp in UTC.

### Link

```json
{ "name": "cta", "type": "link", "label": "Button link" }
```

The same value as ACF's Link field: `url`, plus `title` (the link text) and `target: "_blank"` when it opens in a new tab; both are left out when empty. The URL may be a web address, a path on the site (`/contact`, `#faq`) or a `mailto:`, `tel:` or `sms:` link; `javascript:`, `data:` and other schemes are refused. Picking a page in the dialog fills in its address on your website (its own Page URL, or the type's URL pattern) and, when the text is empty, its title. If the page's slug changes later, the automatic redirect keeps the old address working.

On a page, render it as you would any link:

```tsx
{data.cta && (
  <a href={data.cta.url} {...(data.cta.target === '_blank' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
    {data.cta.title || data.cta.url}
  </a>
)}
```

A text field holding a URL can be changed to a link without losing it: change its type and convert the data when saving the content type.

### Color, JSON

`color` stores a hex value. `json` stores any JSON value as-is, for data that doesn't fit a schema.

## Indexed fields

Tick **Indexed** on a field (or send `"indexed": true`) to give it a database index. Filters on it, such as `?where[category][eq]=news` or `gt`/`lt` ranges, then stay fast with hundreds of thousands of entries instead of scanning every one.

```json
{ "name": "category", "type": "select", "indexed": true,
  "options": { "choices": ["news", "guides"] } }
```

```text
GET /api/blog?where[category][eq]=news
```

- Available on top-level `text`, `textarea`, `number`, `boolean`, `select`, `date`, `datetime`, `color` and `relation` fields.
- The index is built in the background when you save, so writes are never blocked. Unticking the box drops it.
- Each index adds a little work to every save, so index only the fields you filter on.

## List columns

Tick **Show in list** on the fields you want as columns when you open a content type under **Pages** (or send `"showInList": true`). The columns follow the fields' order. With no field ticked, the list shows the first three fields.

- Top-level fields only, including a component placed as a group.
- A group shows its first text, select, number or date field, and the column is named after that field: a Card group holding an image and categories shows a **Categories** column.
- Select fields show their choices' labels rather than their stored values.

The setting only changes the admin list, not saved content or API responses for entries.

## Field keys must be unique

Two fields at the same level can't share a key. The content type editor marks a duplicate key and won't save until you rename one. Keys are compared after normalization, so `Title` and `title` clash.

## Field width

Each field has a **Width** setting in the content type and component editors: **Full** (the default), **2/3**, **1/2** or **1/3**. It works at every level, including inside groups, repeaters and flexible layouts, and a component's fields keep their widths wherever the component is used.

The entry form puts fields side by side until a row is full, and stacks them on small screens. Width only changes the admin form, not saved content or API responses for entries. In a schema, it's the field's `width` key: `"two_thirds"`, `"half"` or `"third"`, or left out for full.
