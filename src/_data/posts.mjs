import EleventyFetch from "@11ty/eleventy-fetch";
import slugify from "slugify";
import "dotenv/config";

const BASE_URL = (process.env.DIRECTUS_URL || "https://directus.chandler-family.org").replace(/\/+$/, "");
const TOKEN = process.env.DIRECTUS_CHANDLER_FAMILY_TOKEN;
const SITE_ID = process.env.DIRECTUS_SITE_ID || "chandler-family";
const PAGE_SIZE = 100;
const MAX_PAGES = 50;

// Directus is the source of truth, so fetch on every run. Set DIRECTUS_CACHE_DURATION
// (e.g. "1h") to reuse a response instead.
const CACHE_DURATION = process.env.DIRECTUS_CACHE_DURATION || "0s";

if (!TOKEN) {
  throw new Error(
    "DIRECTUS_CHANDLER_FAMILY_TOKEN is not set. Add it to .env locally or to the deploy environment."
  );
}

const assetUrl = (value) => {
  if (!value) return "";
  if (typeof value === "string") {
    return /^https?:\/\//i.test(value) ? value : `${BASE_URL}/assets/${value}`;
  }
  const id = value.directus_files_id?.id || value.directus_files_id || value.id;
  return id ? `${BASE_URL}/assets/${id}` : "";
};

const fetchPage = async (page) => {
  const url = new URL(`${BASE_URL}/items/posts`);
  url.searchParams.set("limit", String(PAGE_SIZE));
  url.searchParams.set("page", String(page));
  url.searchParams.set("sort", "-date_created");
  url.searchParams.set(
    "fields",
    "id,status,Title,Slug,Content,Excerpt,Featured_Image,Gallery,date_created,date_updated,site_id"
  );
  url.searchParams.set("filter[site_id][_eq]", SITE_ID);

  return EleventyFetch(url.toString(), {
    duration: CACHE_DURATION,
    type: "json",
    fetchOptions: {
      headers: { Authorization: `Bearer ${TOKEN}` },
    },
  });
};

const absoluteAssetRefs = (html) =>
  html.replace(/(src|href)="\/assets\//g, `$1="${BASE_URL}/assets/`);

const isPublished = (post) => String(post.status || "").toLowerCase() === "published";

const formatStatus = (status) => {
  const value = String(status || "");
  return value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : "";
};

const normalizePost = (post) => ({
  id: post.id,
  title: post.Title || "",
  slug: post.Slug || slugify(post.Title || "", { lower: true, strict: true }),
  status: formatStatus(post.status),
  excerpt: post.Excerpt || null,
  content: absoluteAssetRefs(post.Content || ""),
  image: assetUrl(post.Featured_Image) || null,
  gallery: (post.Gallery || []).map(assetUrl).filter(Boolean),
  created: post.date_created,
  updated: post.date_updated,
});

export default async function () {
  try {
    const posts = [];
    const seen = new Set();

    for (let page = 1; page <= MAX_PAGES; page++) {
      const payload = await fetchPage(page);
      const batch = payload?.data;

      if (!Array.isArray(batch)) {
        throw new Error(`Unexpected response shape: ${JSON.stringify(payload).slice(0, 200)}`);
      }

      const fresh = batch.filter((post) => !seen.has(post.id));
      if (fresh.length === 0) break;

      for (const post of fresh) {
        seen.add(post.id);
        if (isPublished(post)) {
          posts.push(normalizePost(post));
        }
      }
    }

    return posts;
  } catch (error) {
    throw new Error(`Failed to fetch posts from Directus (${BASE_URL}): ${error.message}`);
  }
}
