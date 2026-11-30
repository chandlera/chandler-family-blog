const REQUIRED_SITE_ID = "chandler-family";
const PUBLISHED_STATUS = "published";

const unwrapItem = (data) => {
  const candidates = [data?.read_post, data?.item, data?.data, data];

  for (const candidate of candidates) {
    const value = Array.isArray(candidate) ? candidate[0] : candidate;
    if (value && typeof value === "object" && ("status" in value || "site_id" in value)) {
      return value;
    }
  }

  return null;
};

module.exports = async function (data) {
  const item = unwrapItem(data);

  // A deleted post can no longer be read; let the build run so the site drops it.
  if (!item) {
    return { allow: true, reason: "post not found" };
  }

  const siteId = String(item.site_id || "").trim().toLowerCase();
  if (siteId !== REQUIRED_SITE_ID) {
    throw new Error(
      `Blocked Netlify build: site_id is "${siteId || "empty"}", not "${REQUIRED_SITE_ID}"`
    );
  }

  const rawStatus = item.status;
  const statusText = typeof rawStatus === "string" ? rawStatus : rawStatus?.name || "";
  const status = String(statusText).trim().toLowerCase();

  if (status !== PUBLISHED_STATUS) {
    throw new Error(
      `Blocked Netlify build: post status is "${status || "empty"}", not "${PUBLISHED_STATUS}"`
    );
  }

  return { allow: true, site_id: siteId, status };
};
