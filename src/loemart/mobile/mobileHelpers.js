/**
 * src/loemart/mobile/mobileHelpers.js
 * Shared helpers for the Loemart mobile storefront (brand orange #ff6000).
 * Backend: GET /api/products, GET /api/products/:idOrSlug
 */

/* ───────────── constants ───────────── */
export const API = `${import.meta.env.VITE_API_BASE_URL || ""}/api`;
export const DEFAULT_LIMIT = 30;

export const CART_KEY = "mm_cart";
export const WISH_KEY = "loemart-wishlist";
export const RECENT_KEY = "lm-recently-viewed";
export const SEARCH_HISTORY_KEY = "lm-search-history";

export const TRENDING_SEARCHES = [
  "iPhone 15 Pro",
  "Samsung Galaxy S24",
  "HP Laptop",
  "Nike Sneakers",
  "PlayStation 5",
  "MacBook Air M2",
  "Smart TV 55 inch",
  "Power Bank 20000mAh",
  "Wireless Earbuds",
  "Generator",
];

const PLACEHOLDER = "/placeholder.png";
const DEBUG = false;
const log = (...a) => DEBUG && console.log("[mobileHelpers]", ...a);

// remembered after the first successful product request
let productsEndpoint = null;

/* ───────────── small utilities ───────────── */
const isOn = (v) => v === true || v === 1 || v === "1" || v === "true";
const firstDefined = (...vals) => vals.find((v) => v !== undefined && v !== null);
const firstText = (...vals) =>
  vals.find((v) => typeof v === "string" && v.trim()) || null;

const readJson = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
};

export function normalize(str = "") {
  return String(str ?? "").replace(/\s+/g, " ").trim();
}

export function haptic(ms = 10) {
  try {
    window?.navigator?.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
}

/* ───────────── numbers & prices ───────────── */
export function parseNum(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val == null || val === "") return 0;
  const n = parseFloat(String(val).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

export function formatPrice(amount, decimals = false) {
  const digits = decimals ? 2 : 0;
  return `₦${parseNum(amount).toLocaleString("en-NG", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function calcDiscountPct(price, oldPrice) {
  const p = parseNum(price);
  const old = parseNum(oldPrice);
  return old > p && old > 0 ? Math.round(((old - p) / old) * 100) : 0;
}

/* ───────────── images ───────────── */
const imgUrl = (img) =>
  typeof img === "string"
    ? img
    : img?.url || img?.image_url || img?.src || img?.path || null;

function parseImages(input) {
  if (typeof input !== "string") return input;
  try {
    return JSON.parse(input);
  } catch {
    return input.startsWith("http") || input.startsWith("/") ? [input] : [];
  }
}

export function primaryImg(input, product = null) {
  const list = parseImages(input);

  if (Array.isArray(list) && list.length) {
    const main = list.find((i) => i?.is_primary === true) || list[0];
    return imgUrl(main) || PLACEHOLDER;
  }
  return (
    product?.image_url || product?.image || product?.primary_image || PLACEHOLDER
  );
}

export function allImages(input) {
  const list = parseImages(input);
  return Array.isArray(list) ? list.map(imgUrl).filter(Boolean) : [];
}

/* ───────────── routing ───────────── */
export function getProductPath(item) {
  const target = item?.slug || item?.id || item?.product_id;
  return target ? `/shop/${target}` : "/shop";
}

/* ───────────── shuffling ───────────── */
export function mixProducts(items) {
  if (!Array.isArray(items)) return [];
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Round-robin across categories so similar items are not adjacent. */
export function mixProductsByCategory(items) {
  if (!Array.isArray(items) || items.length <= 2) return mixProducts(items);

  const groups = new Map();
  for (const item of items) {
    const key = normalize(item.category || item.category_name) || "__none__";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  if (groups.size <= 1) return mixProducts(items);

  const queues = [...groups.values()]
    .map(mixProducts)
    .sort((a, b) => a.length - b.length);

  const out = [];
  while (queues.some((q) => q.length)) {
    for (const q of queues) if (q.length) out.push(q.shift());
  }
  return out;
}

/* ───────────── search history & recently viewed ───────────── */
export const getSearchHistory = () => readJson(SEARCH_HISTORY_KEY, []);

export function addToSearchHistory(term) {
  const clean = normalize(term);
  if (!clean) return;
  const rest = getSearchHistory().filter(
    (s) => s.toLowerCase() !== clean.toLowerCase()
  );
  writeJson(SEARCH_HISTORY_KEY, [clean, ...rest].slice(0, 10));
}

export function clearSearchHistory() {
  try {
    localStorage.removeItem(SEARCH_HISTORY_KEY);
  } catch {
    /* ignore */
  }
}

export const getRecentlyViewed = () => readJson(RECENT_KEY, []);

export function addToRecentlyViewed(product) {
  const rawId = product?.id ?? product?.product_id;
  if (rawId == null) return;
  const id = String(rawId);

  const entry = {
    id,
    name: product.name || product.title || "Product",
    price: parseNum(product.price ?? product.selling_price),
    image: primaryImg(product.images || product.image_url, product),
    slug: product.slug || id,
    viewedAt: Date.now(),
  };
  const rest = getRecentlyViewed().filter((p) => String(p.id) !== id);
  writeJson(RECENT_KEY, [entry, ...rest].slice(0, 12));
}

/* ───────────── wishlist ───────────── */
export const getWishlist = () => readJson(WISH_KEY, []);

/** Returns true when the product is now wishlisted. */
export function toggleWishlistStorage(productId) {
  if (productId == null || productId === "") return false;
  const id = String(productId);
  try {
    const list = getWishlist();
    const added = !list.includes(id);
    writeJson(WISH_KEY, added ? [...list, id] : list.filter((x) => x !== id));
    window.dispatchEvent(new Event("wishlist-updated"));
    return added;
  } catch {
    return false;
  }
}

/* ───────────── campaigns ───────────── */
export function isCampaignProduct(p) {
  if (!p || typeof p !== "object") return false;
  if (isOn(p.is_campaign)) return true;
  if (
    p.campaign_id || p.campaignId ||
    p.campaign_slug || p.campaignSlug ||
    p.campaign_tag || p.campaignTag ||
    p.campaign_name || p.campaignName ||
    p.campaign_title || p.campaignTitle
  ) {
    return true;
  }
  if (typeof p.campaign === "string") return Boolean(p.campaign.trim());
  return Boolean(p.campaign && typeof p.campaign === "object");
}

export function getCampaignTag(src) {
  if (!src || typeof src !== "object") return null;

  const direct = firstText(
    src.campaign_name, src.campaignName,
    src.campaign_title, src.campaignTitle,
    src.campaign_tag, src.campaignTag,
    src.title, src.name,
    typeof src.campaign === "string" ? src.campaign : null
  );
  if (direct) return normalize(direct);

  if (src.campaign && typeof src.campaign === "object") {
    const nested = firstText(
      src.campaign.name, src.campaign.title, src.campaign.tag, src.campaign.slug
    );
    if (nested) return normalize(nested);
  }
  return isCampaignProduct(src) ? "Special Campaign" : null;
}

export function getCampaignKey(src) {
  if (!src || typeof src !== "object") return "";
  const key = firstDefined(
    src.campaign_slug, src.campaignSlug, src.slug,
    src.campaign_id, src.campaignId, src.id,
    getCampaignTag(src)
  );
  return String(key ?? "").trim();
}

export function getCampaignBanner(campaign, fallback = PLACEHOLDER) {
  if (!campaign) return fallback;
  const raw =
    campaign.banner_url || campaign.bannerUrl ||
    campaign.image_url || campaign.imageUrl ||
    campaign.banner || campaign.image ||
    campaign.cover_url || campaign.coverUrl;
  if (!raw) return fallback;
  if (typeof raw === "string" && (raw.startsWith("http") || raw.startsWith("/"))) {
    return raw;
  }
  return primaryImg(raw) || fallback;
}

export function normalizeCampaign(raw) {
  if (!raw || typeof raw !== "object") return null;

  const title = normalize(
    raw.title || raw.name || raw.campaign_name || raw.campaignName ||
      raw.campaign_title || "Campaign"
  );
  const key = getCampaignKey(raw) || title;

  // treat a campaign as live unless it says otherwise
  const hasFlag =
    raw.is_active !== undefined || raw.active !== undefined || raw.status !== undefined;
  const isActive = hasFlag
    ? isOn(raw.is_active) || raw.active === true ||
      raw.status === "active" || raw.status === "live"
    : true;

  return {
    id: raw.id || raw.campaign_id || key,
    key: String(key),
    title,
    subtitle: normalize(
      raw.subtitle || raw.description || raw.tagline || raw.summary || ""
    ),
    slug: raw.slug || raw.campaign_slug || key,
    banner: getCampaignBanner(raw),
    isActive,
    startsAt: raw.starts_at || raw.start_at || raw.startsAt || null,
    endsAt: raw.ends_at || raw.end_at || raw.endsAt || null,
    raw,
  };
}

export function filterActiveCampaigns(input) {
  const list = extractList(input, ["campaigns"]);
  return list.map(normalizeCampaign).filter((c) => c && c.isActive);
}

/* ───────────── homepage sections ───────────── */
export function partitionAdminProductSections(products = []) {
  const all = (Array.isArray(products) ? products : []).filter((p) => {
    if (!p) return false;
    if (isOn(p.is_hidden)) return false;
    return String(p.status || "").toLowerCase() !== "hidden";
  });

  const flagged = (...keys) => all.filter((p) => keys.some((k) => isOn(p[k])));

  return {
    all,
    trending: flagged("is_trending", "trending"),
    featured: flagged("is_featured", "featured"),
    sponsored: flagged("is_sponsored", "sponsored"),
    campaign: all.filter(isCampaignProduct),
    flash: all.filter((p) => {
      const price = parseNum(firstDefined(p.price, p.selling_price, p.sale_price));
      const old = parseNum(
        firstDefined(p.old_price, p.original_price, p.regular_price, p.compare_at_price)
      );
      return calcDiscountPct(price, old) > 0;
    }),
  };
}

/* ───────────── countdown to midnight (WAT, UTC+1) ───────────── */
export function getMidnightWATTimeLeft(now = new Date()) {
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const watMs = now.getTime() + HOUR;           // shift UTC → WAT
  const totalMs = DAY - (((watMs % DAY) + DAY) % DAY);

  const pad = (n) => String(n).padStart(2, "0");
  return {
    hours: pad(Math.floor(totalMs / HOUR)),
    minutes: pad(Math.floor((totalMs % HOUR) / 60_000)),
    seconds: pad(Math.floor((totalMs % 60_000) / 1000)),
    totalMs,
  };
}

/* ───────────── response extraction ───────────── */
const LIST_KEYS = ["products", "items", "rows", "results", "data"];

/** Finds the array in any common envelope shape. */
export function extractList(data, extraKeys = []) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];

  const keys = [...extraKeys, ...LIST_KEYS];
  for (const k of keys) if (Array.isArray(data[k])) return data[k];

  const inner = data.data;
  if (inner && typeof inner === "object") {
    for (const k of keys) if (Array.isArray(inner[k])) return inner[k];
  }
  return [];
}

export const extractProductsArray = (data) => extractList(data);

export function extractPagination(data) {
  if (!data || typeof data !== "object") return null;

  const meta =
    data.data?.pagination || data.pagination || data.data?.meta || data.meta || {};
  const pick = (...vals) => firstDefined(...vals) ?? null;
  const num = (v) => (v == null ? null : Number(v));

  const total = pick(
    meta.total, meta.totalCount, meta.total_count, meta.count,
    data.total, data.totalCount, data.total_count, data.count, data.data?.total
  );
  const totalPages = pick(
    meta.totalPages, meta.total_pages, meta.pages,
    data.totalPages, data.total_pages
  );
  const flag = pick(meta.hasMore, meta.has_more, data.hasMore, data.has_more);

  return {
    total: num(total),
    totalPages: num(totalPages),
    hasMore: typeof flag === "boolean" ? flag : null,
  };
}

/* ───────────── network ───────────── */
export async function fetchJson(path, options = {}) {
  const url = path.startsWith("http")
    ? path
    : `${API}${path.startsWith("/") ? path : `/${path}`}`;

  const res = await fetch(url, {
    cache: "no-store",
    ...options,
    headers: { Accept: "application/json", ...(options.headers || {}) },
  });

  if (!res.ok) {
    const err = new Error(`Request failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/** Decides whether another page exists, using the best signal available. */
function resolveHasMore({ count, page, limit, pag }) {
  if (count === 0) return false;
  if (typeof pag?.hasMore === "boolean") return pag.hasMore;
  if (pag?.total > 0) return page * limit < pag.total;
  if (pag?.totalPages > 0) return page < pag.totalPages;
  return count >= limit; // a full page usually means there is more
}

export async function fetchProductsPage(
  page = 1,
  limit = DEFAULT_LIMIT,
  sort = "newest",
  seed = ""
) {
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = Math.max(1, parseInt(limit, 10) || DEFAULT_LIMIT);

  const qs = new URLSearchParams({
    page: safePage,
    limit: safeLimit,
    per_page: safeLimit,
  });
  if (sort && sort !== "default") qs.set("sort", sort);
  if (seed) qs.set("seed", seed);

  const bases = productsEndpoint
    ? [productsEndpoint]
    : ["/products", "/market/products", "/marketplace/products"];

  const empty = {
    products: [],
    hasMore: false,
    nextPage: safePage + 1,
    total: null,
    page: safePage,
    limit: safeLimit,
    endpointUsed: null,
  };

  for (const base of bases) {
    const endpoint = `${base}?${qs}`;
    try {
      log("fetchProductsPage →", endpoint);
      const data = await fetchJson(endpoint);
      const products = extractProductsArray(data);
      const pag = extractPagination(data);
      productsEndpoint = base;

      return {
        products,
        hasMore: resolveHasMore({
          count: products.length,
          page: safePage,
          limit: safeLimit,
          pag,
        }),
        nextPage: safePage + 1,
        total: pag?.total ?? null,
        page: safePage,
        limit: safeLimit,
        endpointUsed: endpoint,
      };
    } catch (err) {
      log("fetchProductsPage failed on", endpoint, err?.message);
      // a cached endpoint that now fails should not lock us out
      if (productsEndpoint === base) productsEndpoint = null;
    }
  }
  return empty;
}

export async function fetchCategories() {
  const endpoints = [
    "/categories",
    "/products/categories",
    "/market/categories",
    "/marketplace/categories",
  ];

  for (const endpoint of endpoints) {
    try {
      const data = await fetchJson(endpoint);
      const list = extractList(data, ["categories"]);
      const names = list
        .map((c) =>
          typeof c === "string"
            ? c
            : c?.name || c?.category || c?.title || c?.label || c?.category_name || ""
        )
        .map((s) => String(s).trim())
        .filter(Boolean);
      if (names.length) return names;
    } catch (err) {
      log("fetchCategories failed on", endpoint, err?.message);
    }
  }
  return [];
}

export async function fetchCampaigns(query = "") {
  const q = query ? (query.startsWith("?") ? query : `?${query}`) : "";

  for (const endpoint of [`/campaigns${q}`, `/admin/campaigns${q}`]) {
    try {
      const list = filterActiveCampaigns(await fetchJson(endpoint));
      if (list.length) return list;
    } catch (err) {
      log("fetchCampaigns failed on", endpoint, err?.message);
    }
  }
  return [];
}
