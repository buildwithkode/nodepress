# KodeCMS + Next.js starter

A minimal blog on Next.js 15 (App Router) reading a KodeCMS content type, with **draft mode**
and **live preview** in the KodeCMS entry editor, plus **pages built from sections** at `/<slug>`.

```bash
cp .env.example .env.local   # set KODECMS_URL, KODECMS_TYPE, KODECMS_ADMIN_URL
npm install
npm run dev                  # http://localhost:3002
```

- `/` — the page `home` from `KODECMS_PAGES_TYPE` when there is one, otherwise the latest posts
- `/posts` — latest posts, 10 per page, paged with `?cursor=` (`meta.nextCursor`)
- `/[slug]` — any published page from `KODECMS_PAGES_TYPE` (default `page`), drawn section by section
- `/posts/[slug]` — one post; richtext sanitized on the server (`lib/sanitize.ts`), cover image via
  `cms.imageUrl()`, relations inlined with `KODECMS_POPULATE` (default `author`)
- Published reads are cached for 60 s (`lib/cms.ts`); drafts never are.

## Pages from sections

Apply the **Website** starter template in KodeCMS (Content Types → Start from a template). It
creates a `page` type whose `sections` flexible field has the layouts `hero`, `text`, `image_text`,
`cta` and `faq`, a Home and an About page, and the URL pattern `/{slug}`.

`app/[slug]/page.tsx` loads the page and `components/Sections.tsx` draws each section by its layout
(`SECTIONS`). A page an editor creates or duplicates appears at its slug once published, with no code
change. To add a section type: add the layout to the page type in KodeCMS, then a component in
`SECTIONS`. Sections with no component are skipped (in development the page names them).

## Draft mode and live preview

1. In KodeCMS, open **SEO → Settings** and set **Website address** to `http://localhost:3002`.
   Live preview then loads `http://localhost:3002/api/draft?token=…&slug=…&locale=…&type=…`.

2. Set `KODECMS_ADMIN_URL` to the admin's origin (e.g. `http://localhost:5173`).
3. Open an entry and click **Live** in the editor toolbar.

`/api/draft` checks the 1-hour preview token with `GET /api/{type}/{slug}/preview?token=`, turns on
Next.js draft mode and keeps the token in an HttpOnly cookie, then shows the draft. In draft mode
the post renders through `components/LivePost.tsx`, which uses `@kodecms/client/preview`:

- `onPreviewUpdate()` — re-renders with the editor's unsaved values as you type (only messages from
  `KODECMS_ADMIN_URL` are accepted; HTML is sanitized in the browser by `lib/sanitize-dom.ts`)
- `enableClickToEdit()` — elements with `data-np-field="title"` etc. get an outline on hover; a click
  focuses that field in the editor.

`/api/disable-draft` leaves draft mode. In production the editor frames your site from another
site, so the preview cookies are `SameSite=None; Secure` — serve the site over HTTPS, and don't
send `X-Frame-Options: DENY` or a `frame-ancestors` CSP that excludes the admin.

## `@kodecms/client`

`package.json` uses the npm package (`"@kodecms/client": "^1.7.0"`). To try changes from a KodeCMS
checkout instead, point it at `"file:/path/to/nodepress/client"` and run `npm run build` in `client/` first.
