---
title: SEO
description: Page addresses, per-entry SEO and social sharing, head data for your site, structured data (JSON-LD), sitemap.xml, robots.txt and the site audit.
sidebar:
  order: 7
---

NodePress stores the SEO data your site needs, works out every page's address on your website, and checks the whole site for SEO problems. Your site still renders the `<title>` and `<meta>` tags, because NodePress doesn't render pages, but one API call gives it everything for a page's `<head>`.

## Site settings

The **SEO** page in the admin (module access **SEO**, see [Permissions](/access-control/permissions/#modules)) holds the site-wide defaults:

| Setting | Use |
|---|---|
| **Website address** | Your public website, such as `https://www.example.com`. Page addresses, `sitemap.xml`, canonical links, `robots.txt` and [live preview](/content/live-preview/) are built on it, so changing it here changes them everywhere. Empty: the `SITE_URL` environment variable (live preview stays off until it's set here). |
| **Title template** | Added to every page title, such as `{title} \| Example`. Must contain `{title}`. |
| **Default share image** | Used when a page has no image of its own. 1200×630 works best. |
| **X (Twitter) handle** | Your site's account, such as `@example`, added to X cards. |

Set **Website address** when the website and the admin live at different addresses. Without it, NodePress uses `SITE_URL`, which is the admin's address.

## Page addresses (URL patterns)

NodePress needs to know where each entry lives on your website for sitemaps, canonical links, [slug-change redirects](/content/redirects/) and the audit. Set it per content type under **Pages on your website → URL pattern** in the content type editor:

```text
/blog/{slug}
{localePrefix}/blog/{slug}
/{locale}/docs/{slug}
https://shop.example.com/p/{slug}
```

| Placeholder | Becomes |
|---|---|
| `{slug}` | The entry's slug |
| `{locale}` | Its language code, such as `en` or `pt-BR` |
| `{localePrefix}` | Nothing for the default language, `/fr` for the others |

A pattern is a path starting with `/` (or `{localePrefix}`), or a full `http(s)` address for a page on another site. It can't contain `?` or `#`, or placeholders in the host name.

Without a pattern, NodePress uses `{localePrefix}/<type>/{slug}` (or, on older installs, the path of a saved [Preview URL](/content-modeling/content-types/#preview-url-older-installs) that contains `{slug}`), the same path as the public API, such as `/blog-posts/hello-world`.

### A page's own URL

A page can also have its own address, typed by hand: the **Page URL** field under the slug in the page editor. Enter the path from your website, such as `/` for the home page or `/about-us`. The website address goes in front of it, so if the domain changes, every page follows. Paste a full link and only its path is kept. It's stored as `seo.path` and wins over the URL pattern for the sitemap, canonical links, `/api/seo/head`, the audit and live preview. A page with its own URL keeps it when its slug changes, so no redirect is added. Empty: the URL pattern.

The page editor shows the entry's full address under the Page URL field and in its SEO preview, and `GET /api/entries/:id` returns it as `url`.

### Reserved slugs

If your website shows every page at its slug (`/{slug}`) and also has fixed pages of its own — `/blog`, `/contact` — a page with the slug `blog` would never appear: the fixed page wins. List those addresses under **Pages on your website → Reserved slugs** (separated by commas or spaces), and NodePress refuses them as slugs for that content type: creating a page with one, renaming a page to one, the public write API and CSV imports all fail with *The slug "blog" is reserved*. Entries that already have a reserved slug keep it and still save. The list is stored as `reservedSlugs` and travels with schema and site exports.

Turn off **Include in sitemap.xml** for content types that aren't pages of their own, such as testimonials or FAQ items. Their entries are then left out of the sitemap and the audit.

## SEO fields on an entry

Every entry has an **SEO & Open Graph** section in the editor, apart from the content type's own fields. It's marked **customized** when any of it is filled in, and it shows a preview of the search result with character counters for the title (aim for 30–60) and description (70–160).

| Field | Key | Use |
|---|---|---|
| **SEO Title** | `title` | The page title in search results, instead of the entry's own title |
| **Focus keyword** | `focusKeyword` | The phrase people search for to find the page (up to 100 characters). Not part of the page head; it drives the checks below and the audit |
| **Meta Description** | `description` | The snippet search engines show |
| **Share image** | `image` | The image for search and social shares |
| **Page URL** | `path` | The page's own path on your website (`/about-us`), set under the slug. See [A page's own URL](#a-pages-own-url) |
| **Canonical URL** | `canonical` | Only when this page copies another one. Empty: the page's own address |
| **Exclude from search engines** | `noIndex` | `noindex, nofollow`; also keeps the page out of the sitemap and the audit |
| **Don't follow links on this page** | `noFollow` | `index, nofollow`: the page is indexed, but search engines don't follow its links |
| **Leave out of sitemap.xml** | `noSitemap` | Keeps the page out of the sitemap, but search engines may still index it |

With a focus keyword set, the editor checks as you type whether it appears in the SEO title, the meta description, the page address (slug) and the page's text, and how many times. The checks ignore case and extra spaces and read the text in every field, including groups, repeaters and sections.

**Social sharing (Open Graph, X)** overrides what shows when the page is shared. Empty fields use the values above.

| Field | Key |
|---|---|
| Share title, description, image | `ogTitle`, `ogDescription`, `ogImage` |
| X title, description, image | `twitterTitle`, `twitterDescription`, `twitterImage` |
| X card | `twitterCard`: `summary` or `summary_large_image`; empty picks large when there's an image |

The API returns these in the entry's `seo` object, or `seo: null` when none are set. Set them through the admin API with `seo` on `POST /api/entries` or `PUT /api/entries/:id`. Each translation of an entry has its own SEO fields.

## Head data for your site

`GET /api/seo/head?type=<type>&slug=<slug>&locale=<locale>` returns everything one published page needs for its `<head>`, with all fallbacks applied. It's public, cached for 60 seconds, and `locale` defaults to the default language. Drafts, private content types and unknown slugs return 404.

```json
{
  "title": "Hello world | Example",
  "description": "How we built our first post with NodePress.",
  "url": "https://www.example.com/blog/hello-world",
  "canonical": "https://www.example.com/blog/hello-world",
  "robots": "index, follow",
  "openGraph": {
    "type": "website",
    "title": "Hello world",
    "description": "How we built our first post with NodePress.",
    "image": "https://cdn.example.com/og/hello-world.jpg",
    "url": "https://www.example.com/blog/hello-world",
    "siteName": "Example",
    "locale": "en"
  },
  "twitter": {
    "card": "summary_large_image",
    "title": "Hello world",
    "description": "How we built our first post with NodePress.",
    "image": "https://cdn.example.com/og/hello-world.jpg",
    "site": "@example"
  },
  "alternates": [
    { "hreflang": "en", "href": "https://www.example.com/blog/hello-world" },
    { "hreflang": "fr", "href": "https://www.example.com/fr/blog/hello-world" },
    { "hreflang": "x-default", "href": "https://www.example.com/blog/hello-world" }
  ],
  "jsonLd": [{ "@context": "https://schema.org", "@type": "Article", "headline": "Hello world" }]
}
```

When a value isn't set, NodePress falls back to the entry's own fields:

- **Title**: SEO title, then the first of the fields `title`, `name`, `heading`, `headline`, then the slug. The title template is applied to `title` only.
- **Description**: meta description, then the first of `description`, `excerpt`, `summary`, `meta_description`, `intro`, `subtitle`, as plain text cut to 160 characters.
- **Image**: share image, then the first of `image`, `featured_image`, `cover_image`, `hero_image`, `thumbnail`, `og_image`, then the default share image.

Only fields the public may read are used (see [Field access](/access-control/field-access/)). `alternates` lists the published translations at their own addresses, for `hreflang` links; it's empty when every language shares one address.

A Next.js page might use it like this:

```tsx
export async function generateMetadata({ params }) {
  const { slug } = await params;
  const head = await fetch(`${process.env.NODEPRESS_URL}/api/seo/head?type=blog&slug=${slug}`).then((r) => r.json());
  return {
    title: head.title,
    description: head.description,
    alternates: { canonical: head.canonical },
    robots: head.robots,
    openGraph: { ...head.openGraph, images: head.openGraph.image ? [head.openGraph.image] : [] },
    twitter: { ...head.twitter, images: head.twitter.image ? [head.twitter.image] : [] },
  };
}
// …and render head.jsonLd in <script type="application/ld+json"> tags.
```

## Structured data (JSON-LD)

Each content type can have a JSON-LD template, for Google rich results such as articles, products and events. Pick **Article**, **WebPage**, **Event** or **Product** in the content type editor to start from a template, then edit it. NodePress fills it in for each page and returns it as `jsonLd` in the head data.

```json
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "{{title}}",
  "image": "{{image}}",
  "url": "{{url}}",
  "offers": { "@type": "Offer", "price": "{{data.price}}", "priceCurrency": "EUR" }
}
```

| Placeholder | Value |
|---|---|
| `{{title}}`, `{{description}}`, `{{image}}` | The resolved values above (title without the template) |
| `{{url}}`, `{{slug}}`, `{{locale}}` | The page's address, slug and language |
| `{{createdAt}}`, `{{updatedAt}}` | ISO dates |
| `{{site.url}}`, `{{site.name}}` | The website address and the brand name |
| `{{data.<field>}}` | Any publicly readable field, with dots for nested fields (`{{data.author.name}}`) |

A string that is only one placeholder keeps the value's type, so `"{{data.price}}"` becomes the number `25`. An image field becomes its URL. Empty values are dropped with their key, so an optional field doesn't leave `""` behind. The template must be valid JSON (an object or a list of objects), at most 20,000 characters, using only these placeholders.

## Sitemap

`GET /api/sitemap.xml` returns an XML sitemap of your published content, built on the website address:

- the home page;
- one list page, such as `/blog-posts`, per content type **without** a URL pattern (patterns say nothing about list pages);
- one URL per published entry, at its address, with its last update date.

Translations at different addresses link to each other with `xhtml:link` `hreflang` alternates, plus `x-default` for the default language. When a pattern gives every language the same address, that address is listed once.

Left out are:

- entries marked **noindex** or **leave out of sitemap**;
- content types with **Include in sitemap.xml** turned off;
- entries and list pages of content types that don't offer the `read` or `list` endpoint (including [private content types](/content-modeling/content-types/#api-endpoints)).

## robots.txt

`GET /api/robots.txt` returns, with `ROBOTS_DISALLOW=/admin,/api/private` set:

```text
User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/private

Sitemap: https://www.example.com/sitemap.xml
```

The `Disallow` lines come from the `ROBOTS_DISALLOW` environment variable, a comma-separated list of paths. The `Sitemap` line uses the website address.

Search engines look for these files at the root of your site, but NodePress serves them under `/api/`. Proxy or rewrite `/sitemap.xml` and `/robots.txt` on your site to the API's `/api/sitemap.xml` and `/api/robots.txt`, or serve your own.

## Site audit

**Run audit** on the SEO page checks every published page of the content types in the sitemap (noindex pages are counted but not checked) and gives the site a score out of 100. Each page starts at 1 and loses 0.25 per error and 0.1 per warning; the score is the average.

| Problem | Level |
|---|---|
| Missing title, missing description | Error |
| Duplicate titles (same language) | Error |
| No share image, duplicate descriptions | Warning |
| Title under 30 or over 60 characters | Warning |
| Description under 70 characters, or an SEO description over 160 | Warning |
| No SEO title, no meta description (a fallback is used) | Warning |
| Focus keyword not in the title or the description | Warning |
| Same focus keyword on several pages in the same language | Warning |

Each problem opens to list its pages, linked to the editor. The audit also notes content types without a URL pattern or a JSON-LD template, and keeps the last 50 scores as a history.

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/seo/settings` | SEO view | The site settings |
| PUT | `/api/seo/settings` | SEO edit | Change them (any subset) |
| POST | `/api/seo/audit` | SEO edit | Run an audit and return it |
| GET | `/api/seo/audit` | SEO view | The latest run with its page list |
| GET | `/api/seo/audit/history` | SEO view | Scores over time |
| GET | `/api/seo/audit/:id` | SEO view | One run |

Page lists only include content types the user may read.

## Related

- When a published entry's slug changes, NodePress adds a 301 redirect from the old address so links and rankings carry over. It uses the content type's URL pattern. See [Redirects](/content/redirects/).
- Alt text for images is stored in each `image` field. See [Media](/content/media/#images-in-entries).
