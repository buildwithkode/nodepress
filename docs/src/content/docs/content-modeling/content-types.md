---
title: Content types
description: Create content types, choose their API endpoints, set where their pages live, and export or import schemas.
sidebar:
  order: 1
---

A content type is the template for one kind of content. It has a name, a list of [fields](/content-modeling/fields/) and a few settings. Create them under **Content Types → New Content Type** (admins only).

![The content type editor with name, API endpoints, fields and the JSON schema preview](../../../assets/screenshots/content-type-editor.png)

## Names and URLs

You can type any name. NodePress stores it in `snake_case` and uses hyphens in URLs:

| You type | Stored as | API URL |
|---|---|---|
| `Blog` | `blog` | `/api/blog` |
| `Team Members` | `team_members` | `/api/team-members` |
| `FAQ-items` | `faq_items` | `/api/faq-items` |

The underscore form (`/api/team_members`) works too, and API key scopes and permissions accept either. The editor shows the endpoint as you type. A content type can also have a **display name**, the label the admin shows; the stored name doesn't change.

Names that would clash with NodePress's own routes are refused: `ai`, `api-keys`, `audit-log`, `auth`, `brand`, `choice-lists`, `components`, `content-types`, `entries`, `forms`, `graphql`, `health`, `import`, `jobs`, `locales`, `media`, `metrics`, `permissions`, `plugins`, `redirects`, `releases`, `roles`, `search`, `server-settings`, `submit`, `templates`, `uploads`, `users` and `webhooks`.

## API endpoints

Under **API Endpoints**, choose which public operations the content type offers:

| Operation | Endpoint | Who can call it |
|---|---|---|
| `list` | `GET /api/blog` | anyone (published entries) |
| `read` | `GET /api/blog/:slug` | anyone (published entries) |
| `create` | `POST /api/blog` | API key with write access, or a signed-in user |
| `update` | `PUT /api/blog/:slug` | API key with write access, or a signed-in user |
| `delete` | `DELETE /api/blog/:slug` | API key with write access, or a signed-in user |

All five are on by default. Turn them all off to make the content type **private**: it disappears from `/api/:type`, GraphQL, the OpenAPI docs and the sitemap for every caller, while editors keep working on it in the admin. Use this for internal content such as settings or notes.

## Preview URL (older installs)

Content types used to have their own **Preview URL**. [Live preview](/content/live-preview/) now builds its address from the site-wide **Website address** on the SEO page, so the field is gone from the editor. A value saved earlier stays in the database and still comes in and goes out with schema exports, but the editor doesn't use it. Without a [URL pattern](/content/seo/#page-addresses-url-patterns), a saved Preview URL whose path holds `{slug}` (and no `{token}`) still gives the page address.

## Pages on your website

The **Pages on your website** section sets where the content type's entries live on your site, for sitemaps, canonical links, redirects and the SEO audit:

- **URL pattern**, such as `/blog/{slug}` or `{localePrefix}/blog/{slug}`;
- **Include in sitemap.xml**, off for types that aren't pages of their own, such as testimonials;
- **Structured data (JSON-LD)**, a template filled in for each page.

See [SEO](/content/seo/#page-addresses-url-patterns).

## Single entry (Header, Footer)

Turn on **Single entry** for a content type that holds one page only, such as a site's header, footer, announcement bar or contact details. The type then:

- is listed by name under **Site layout** in the sidebar, and opens straight into its page (or a new page, if it has none yet);
- isn't listed on the **Pages** screen;
- refuses a second page, from the admin, the API or an import. Translations of the page are fine.

A type that already has more than one page can't be switched to single entry; delete the extra pages first. Your website reads the page like any other, for example `GET /api/footer/footer`.

## Changing a content type

You can rename a content type, and add, remove, reorder or retype fields at any time. Every change saves a schema version.

Entries store their values as JSON, so a schema change doesn't move data by itself. When a change affects fields that already hold data, the editor shows what will happen and offers to rename, convert or delete the stored values with it. See [Schema changes](/content-modeling/schema-changes/).

## Order on the Content Types page

Drag a row by the handle in its **Sr. No.** column to move it up or down, or send every content type id in the new order to `PUT /api/content-types/order`. New content types go last. The Entries page and `GET /api/content-types` use the same order. It isn't part of schema or site exports.

The page lists every content type at once. Search results come in pages and can't be dragged, so clear the search box to reorder.

## Other actions

| Action | What it does |
|---|---|
| **Duplicate** | Copies the schema to a new content type. |
| **Export JSON** | Downloads the schema and the components and option lists it uses. |
| **Import JSON** | On the New Content Type page: creates or updates content types from an export, after a dry run. Components and option lists are imported first. |
| **Start from a template** | Creates a ready-made blog, agency, website or docs setup, optionally with sample entries. |
| **Delete** | Deletes the content type **and all its entries**. |

To keep schemas in git and copy them between sites, use the CLI: `npx create-nodepress-app schema:pull` saves them to `nodepress.schema.json`, and `schema:push` applies the file to another site.

## Defining one through the API

Admins can create content types with `POST /api/content-types`:

```json
{
  "name": "blog",
  "displayName": "Blog Posts",
  "schema": [
    { "name": "title", "type": "text", "required": true },
    { "name": "cover", "type": "image" },
    { "name": "body", "type": "richtext" }
  ],
  "allowedMethods": ["list", "read"],
  "urlPattern": "/blog/{slug}",
  "inSitemap": true,
  "singleEntry": false,
  "jsonLd": null
}
```

`allowedMethods` left out, or `null`, enables all five operations. `[]` makes the content type private.
