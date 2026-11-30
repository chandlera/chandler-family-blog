# Chandler Family Blog - Project Guide

## Overview

This is a static site generator for a family blog. Posts are written in a
**Directus CMS**; this project pulls them at build time and emits a fast,
static website built with **11ty (Eleventy)** and **Tailwind CSS**.

Think of it as a bridge between Directus and a published website. You write
in the CMS, Netlify builds, and the site appears. No database runs on the
public site, no client-side JavaScript fetches content, and the published
pages are plain HTML and CSS.

## Architecture

### The Big Picture

```
Directus CMS (source of truth)
         ↓  GET /items/posts  (Bearer token)
11ty build (src/_data/posts.mjs normalizes posts)
         ↓
Liquid templates (index + one page per post)
         ↓
Static site (public/)
         ↓
Netlify
```

### Key Components

#### 1. Data Layer (`src/_data/posts.mjs`)

The whole CMS integration lives in one file. It:

1. Reads `DIRECTUS_URL`, `DIRECTUS_CHANDLER_FAMILY_TOKEN`, and `DIRECTUS_SITE_ID` from the environment.
2. Calls `GET {DIRECTUS_URL}/items/posts` with `Authorization: Bearer <token>`.
3. Filters by `site_id = chandler-family` server-side, then keeps only posts whose `status` equals `published` — compared **case-insensitively**, because Directus select values are exact strings and the CMS stores `published`, not `Published`.
4. Pages through results 100 at a time, so a growing blog doesn't silently lose posts at the API's page limit.
5. Normalizes the Directus shape into the lowercase fields the templates expect.
6. Returns an array, which Eleventy exposes to templates as `posts`.

Post bodies are included in the list response (`Content`), so there is no
second call per post. That matters: the old Notion integration made one
block-children call per post and had to reassemble blocks into markdown.

**Directus response shape (one post):**

```json
{
  "id": "f705dd6d-...",
  "site_id": "chandler-family",
  "status": "Published",
  "Title": "First Post",
  "Slug": null,
  "Content": "<p>some content here</p>",
  "Excerpt": null,
  "Featured_Image": null,
  "Gallery": []
}
```

**Field mapping:**

| Directus | Template field | Notes |
|---|---|---|
| `Title` | `title` | |
| `Slug` | `slug` | Falls back to `slugify(Title)` when null |
| `status` | `status` | Drives the badge color |
| `Excerpt` | `excerpt` | `null` when empty, so Liquid skips the block |
| `Content` | `content` | Raw HTML — do **not** run it through Markdown; in-body `/assets/` links are rewritten to absolute Directus URLs |
| `Featured_Image` | `image` | Full URL passed through; a bare ID becomes `{DIRECTUS_URL}/assets/{id}` |
| `Gallery` | `gallery` | Same URL normalization, array of strings |
| `date_created` | `created` | Used for ordering |

**Caching:** via `@11ty/eleventy-fetch`, stored in `.cache/`. The default
duration is `"0s"`, so every run reflects the CMS. Set
`DIRECTUS_CACHE_DURATION` (for example `"1h"`) to reuse a response instead.
A missing token throws a clear error rather than silently publishing an
empty site.

#### 2. Templates (`src/`)

- `index.md` — loops `posts` into a card grid. Shows title, status badge, and excerpt.
- `post.md` — paginates `posts` one at a time (`size: 1`) and generates `/posts/{slug}/` for each.
- `about.md` — static page.
- `_templates/default.liquid` — shared layout, nav, footer.

Two Liquid gotchas are baked into these templates:

- **Empty strings are truthy in Liquid.** The data layer returns `null` for
  missing images and excerpts so `{% if post.image %}` actually works.
- **`Content` is already HTML.** Liquid prints it raw; passing it through
  markdown-it would mangle or double-wrap it.

#### 3. Styles (`src/styles/`)

- `tailwind.css` — Tailwind entry point plus custom `.image` helpers.
- `tailwind.config.js` — `content: ["public/**/*.html"]`.

The CSS compiles **after** Eleventy (`eleventy && postcss ...`). That order
is deliberate: the status badge builds its class dynamically
(`bg-{{ status | statusBadgeColor }}-600`), so Tailwind can only see
`bg-blue-600` in the generated HTML. Compile the CSS first and those classes
get purged, leaving white-on-white badge text.

### Build Pipeline

```
npm run build
    ↓
Load .env (Directus URL, token, site)
    ↓
Eleventy runs src/_data/posts.mjs
    ↓
GET /items/posts (filtered, sorted, paginated)
    ↓
Normalize → `posts` array
    ↓
Render Liquid templates → public/*.html
    ↓
PostCSS + Tailwind → src/_tmp/style.css → public/css/style.css
    ↓
Deploy public/ to Netlify
```

## Technologies & Why

- **11ty 3** — fast, zero client-side JS, data files make API pulling trivial.
- **Directus** — a headless CMS with a REST API. Posts, images, and metadata live there; the site stays static.
- **Tailwind CSS 3** — utility classes with purge for a tiny stylesheet.
- **Liquid** — simple templating, no extra runtime.
- **`@11ty/eleventy-fetch`** — the maintained successor to `@11ty/eleventy-cache-assets`, which 11ty archived.

## History: Notion → Directus (November 2026)

The blog originally read from a Notion database. That integration had four
problems that pushed the move:

1. **Expiring images.** Notion `file` URLs are signed S3 links valid for about an hour. Block data was cached for a day, so images were already dead when the HTML was built.
2. **Inconsistent caching.** The database query passed `dryRun: true`, which skips both cache reads *and* writes, while block children were cached for a day. The post list updated; the bodies didn't.
3. **Lossy rich text.** The mapper kept only `rich_text[0]`, dropping every span after the first — including bold, links, and trailing sentences.
4. **No pagination.** Both the query and block-children calls cap at 100, with no handling for more.

The Directus version fixes all four: bodies come inline as HTML, one filter
call returns the whole list, images resolve to stable asset URLs, and the
loop pages until exhausted.

### Lessons Learned

- **Isolate the API in one module.** Swapping Notion for Directus touched one data file plus two templates. Everything else — build, styles, deploy — stayed put.
- **Read the library, not the docs.** `dryRun` looked like "fetch without saving"; the source showed it disables the cache entirely. Ten seconds in `node_modules` explained a year of inconsistent builds.
- **Signed URLs and caches don't mix.** If a provider hands you expiring media links, either download the media or don't cache the link.
- **Liquid truthiness is not JavaScript truthiness.** `""` is truthy, so guard on `null`, not empty strings.
- **Tailwind sees only literal classes.** Dynamically assembled class names must exist in a scanned file (here, the generated HTML) or be safelisted.
- **Assume every list endpoint paginates.** A for-loop over pages is cheap insurance against a post silently vanishing at item 101.
- **Select values are exact strings.** A server-side `status = Published` filter matches nothing when the CMS stores `published`. Filter case-insensitively in code, then normalize the label for display.

## Common Tasks

### Publishing a post

1. In Directus, create an item in `posts`.
2. Set `site_id = chandler-family` and `status = Published`.
3. Fill `Title` and `Content` (HTML). `Slug`, `Excerpt`, and `Featured_Image` are optional; the slug falls back to the title.
4. Rebuild the site (push, or run `npm run build`).

Netlify builds on git pushes, not on CMS edits. To publish without a code
change, point a Directus Flow at a Netlify build hook.

### Adding a field

1. Add it to the `fields` query in `src/_data/posts.mjs`.
2. Add it to `normalizePost`.
3. Use it in a template.

### Debugging the CMS pull

```bash
# Check env vars are present (prints names only)
node -e 'require("dotenv").config({quiet:true}); console.log(!!process.env.DIRECTUS_CHANDLER_FAMILY_TOKEN)'

# Run just the data layer
node -e 'import("./src/_data/posts.mjs").then(m => m.default()).then(p => console.log(p.length, p[0]))'
```

Common causes of an empty list: no posts with the right `site_id` and
`status`; the token's role lacks read permission; or the site ID doesn't
match the CMS value exactly.

### Images 403 in the browser

The static token proves the *build* may read files, but the browser has no
token. File fields must either be publicly readable in Directus or return
absolute public URLs. If `Featured_Image` is a bare ID and the file is
private, the image will fail for visitors.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Build throws "DIRECTUS_CHANDLER_FAMILY_TOKEN is not set" | Missing env var locally or in Netlify |
| Build throws "Failed to fetch posts from Directus ... 403" | Token invalid, expired, or role lacks access |
| Site builds but shows no posts | Filter mismatch — `site_id` must match exactly and `status` is compared case-insensitively; check the CMS values |
| Post page 404s | `slug` changed; permalinks are generated from it |
| Badge text invisible | CSS compiled before HTML (Tailwind purged the class) |
| Styles not updating | Re-run `npm start`; Tailwind needs to recompile |

## Deployment

Netlify runs `npm run build` and publishes `public/`. Content changes can
also trigger a build without a git push via a Netlify build hook — see
[docs/directus-build-hook.md](docs/directus-build-hook.md). Required
environment variables in the Netlify UI:

```
DIRECTUS_URL=https://directus.chandler-family.org
DIRECTUS_CHANDLER_FAMILY_TOKEN=<static token>
DIRECTUS_SITE_ID=chandler-family
```

## Potential Improvements

1. **Build hook from Directus** — publish without a commit; runbook in [docs/directus-build-hook.md](docs/directus-build-hook.md).
2. **Image optimization** — Directus can transform assets (`?width=...&format=webp`); use that instead of shipping originals.
3. **RSS feed** — Eleventy can generate one from `posts`.
4. **Gallery rendering** — `gallery` is normalized but not displayed yet.
5. **Draft previews** — allow a `Draft` status behind a non-production flag.

---

**Last Updated:** November 2026
**CMS:** Directus (`directus.chandler-family.org`)
**Framework:** 11ty 3.1.8
**Styling:** Tailwind CSS 3.4.19
