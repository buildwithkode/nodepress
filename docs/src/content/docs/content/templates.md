---
title: Starter templates
description: Create a ready-made blog, agency, website or docs content model in one step, with optional sample entries.
sidebar:
  order: 10
---

Starter templates create a set of related content types for a common kind of site, so you don't start from an empty schema. They can add a few sample entries too, to give you something to fetch from your site straight away.

## Applying a template

1. Open **Content Types** and click **Start from a template**. (Admins only.)
2. Pick **Blog**, **Agency**, **Website** or **Documentation**.
3. Leave **Add sample content** on to create sample entries, or turn it off for empty content types.
4. Click **Create content types**.

![The Start from a template dialog with the Blog, Agency and Docs templates and the sample content switch](../../../assets/screenshots/templates-dialog.png)

A template only creates new content types. If any of its content type names already exists, nothing is created and you get an error naming them, so a template is never applied halfway over your own content.

Once applied, the content types are ordinary ones: rename fields, add fields or delete types as you like.

## Blog

Posts with authors and categories, cover images and a featured flag.

| Content type | Fields |
|---|---|
| `author` (Author) | `name` (required), `bio`, `avatar` (image), `posts` (reverse relation: the author's posts) |
| `category` (Category) | `name` (required), `description`, `posts` (reverse relation: the category's posts) |
| `post` (Post) | `title` (required), `excerpt`, `body` (rich text), `cover` (image), `author` (relation, one), `categories` (relation, many), `published_on` (date), `featured` (boolean, indexed) |

Sample content: one author, the categories "News" and "Guides", and two posts linked to them.

## Agency

Services, case studies, team, testimonials and flexible landing pages.

| Content type | Fields |
|---|---|
| `service` (Service) | `title` (required), `summary`, `body` (rich text), `projects` (reverse relation: case studies using the service) |
| `team_member` (Team member) | `name` (required), `role`, `photo` (image), `bio` |
| `project` (Case study) | `title` (required), `client`, `summary`, `body` (rich text), `cover` (image), `services` (relation, many) |
| `testimonial` (Testimonial) | `quote` (required), `person`, `company` |
| `page` (Page) | `title` (required), `sections`: a [flexible field](/content-modeling/nested-fields/#flexible) with the layouts `hero` (heading, subheading, button, image), `text` (heading, body), `image_text` (heading, body, image, image description, image side), `cta` (heading, text, button) and `faq` (heading, questions with answers). Buttons are [Link fields](/content-modeling/fields/#link). URL pattern `/{slug}` |

Sample content: two services, a team member, a case study, a testimonial and a home page built from sections.

## Website

Pages built from sections, each at its own address: the same `page` type as the Agency template, on its own.

| Content type | Fields |
|---|---|
| `page` (Page) | `title` (required), `sections`: a [flexible field](/content-modeling/nested-fields/#flexible) with the layouts `hero` (heading, subheading, button, image), `text` (heading, body), `image_text` (heading, body, image, image description, image side), `cta` (heading, text, button) and `faq` (heading, questions with answers). Buttons are [Link fields](/content-modeling/fields/#link). URL pattern `/{slug}` |

Sample content: a Home page and an About page.

The type's URL pattern is `/{slug}`, so the editor's **Page URL** and ↗ open `<Website address>/<slug>`. The [Next.js starter](https://github.com/buildwithkode/nodepress/tree/main/starters/nextjs) draws every published page at `/<slug>` (`home` at `/`) by looking each section up by its layout, so a page you create or **Duplicate** shows on the site as soon as you publish it — no code change. To add a section type, add a layout to the page type and a component in the starter's `components/Sections.tsx`.

If your site has fixed pages of its own besides these (`/blog`, `/contact`), list their slugs under [Reserved slugs](/content/seo/#reserved-slugs) so nobody creates a page that can't show.

Agency and Website both create `page`, so only one of them can be applied to a site.

## Documentation

Docs pages grouped into ordered sections.

| Content type | Fields |
|---|---|
| `doc_section` (Docs section) | `title` (required), `order` (number, indexed), `pages` (reverse relation: the section's pages) |
| `doc_page` (Docs page) | `title` (required), `body` (rich text), `section` (relation, one), `order` (number, indexed) |

Sample content: a "Getting started" section with two pages.

## Sample content

Sample entries are created as **published**, in the `en` locale, with their relations linked. Read them from your site right away:

```bash
GET /api/post?populate=author,categories
```

Edit or delete them like any other entries. See [Relations](/content-modeling/relations/) for `?populate=` and the reverse relations.

## API

Admins can list and apply templates through the API:

```bash
GET /api/templates
POST /api/templates/blog/apply
```

The apply body is `{ "sampleContent": false }` to skip the sample entries (they're created by default). The response says what was created:

```json
{
  "template": "blog",
  "contentTypes": [
    { "id": 4, "name": "author" },
    { "id": 5, "name": "category" },
    { "id": 6, "name": "post" }
  ],
  "entries": 5
}
```

The template IDs are `blog`, `agency`, `website` and `docs`.
