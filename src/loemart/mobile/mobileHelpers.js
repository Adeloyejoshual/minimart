/**
 * src/loemart/mobile/mobileHelpers.js
 */

export const API = `${import.meta.env.VITE_API_BASE_URL || ""}/api`;
export const DEFAULT_LIMIT = 30;

export const CART_KEY = "mm_cart";
export const WISH_KEY = "loemart-wishlist";
export const RECENT_KEY = "lm-recently-viewed";
export const SEARCH_HISTORY_KEY = "lm-search-history";

let verifiedProductEndpoint = null;

export function parseNum(val) {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const parsed = parseFloat(String(val).replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatPrice(amount, includeDecimals = false) {
  const num = parseNum(amount);
  return `₦${num.toLocaleString("en-NG", {
    minimumFractionDigits: includeDecimals ? 2 : 0,
    maximumFractionDigits: includeDecimals ? 2 : 0,
  })}`;
}

export function calcDiscountPct(price, oldPrice) {
  const p = parseNum(price);
  const op = parseNum(oldPrice);
  if (!op || op <= p) return 0;
  return Math.round(((op - p) / op) * 100);
}

export function primaryImg(imagesInput, productFallback = null) {
  let images = imagesInput;
  if (typeof images === "string") {
    try {
      images = JSON.parse(images);
    } catch {
      if (images.startsWith("http") || images.startsWith("/")) return images;
      images = [];
    }
  }

  if (!Array.isArray(images) || images.length === 0) {
    if (productFallback) {
      if (productFallback.image_url) return productFallback.image_url;
      if (productFallback.image) return productFallback.image;
      if (productFallback.primary_image) return productFallback.primary_image;
    }
    return "/placeholder.png";
  }

  const primary = images.find((img) => img?.is_primary === true) || images[0];
  if (!primary) return "/placeholder.png";
  if (typeof primary === "string") return primary;

  return (
    primary.url ||
    primary.image_url ||
    primary.src ||
    primary.path ||
    "/placeholder.png"
  );
}

export function getProductPath(item) {
  if (!item) return "/shop";
  const target = item.slug || item.id || item.product_id;
  return target ? `/shop/${target}` : "/shop";
}

export function normalize(str = "") {
  return String(str || "").replace(/\s+/g, " ").trim();
}

export function partitionAdminProductSections(products = []) {
  const list = Array.isArray(products) ? products : [];
  const visible = list.filter((p) => {
    if (!p) return false;
    if (p.is_hidden === true || p.is_hidden === 1 || p.is_hidden === "true")
      return false;
    if (p.status && String(p.status).toLowerCase() === "hidden") return false;
    return true;
  });

  return {
    all: visible,
    trending: visible.filter((p) => p.is_trending),
    featured: visible.filter((p) => p.is_featured),
    sponsored: visible.filter((p) => p.is_sponsored),
    campaign: visible.filter((p) => Boolean(p.is_campaign || p.campaign_id || p.campaign_slug)),
    flash: visible.filter((p) => {
      const price = parseNum(p.price ?? p.selling_price ?? p.sale_price);
      const oldPrice = parseNum(p.old_price ?? p.original_price ?? p.regular_price);
      return calcDiscountPct(price, oldPrice) > 0;
    }),
  };
}

export function getMidnightWATTimeLeft(now = new Date()) {
  const WAT_OFFSET_MS = 60 * 60 * 1000;
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60 * 1000;
  const watNow = new Date(utcMs + WAT_OFFSET_MS);

  const midnight = new Date(watNow);
  midnight.setHours(23, 59, 59, 999);

  let diff = midnight.getTime() - watNow.getTime();
  if (diff < 0) diff = 0;

  return {
    hours: String(Math.floor(diff / (1000 * 60 * 60))).padStart(2, "0"),
    minutes: String(Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))).padStart(2, "0"),
    seconds: String(Math.floor((diff % (1000 * 60)) / 1000)).padStart(2, "0"),
  };
}

export function extractProductsArray(data) {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (data.data && Array.isArray(data.data.products)) return data.data.products;
  if (Array.isArray(data.products)) return data.products;
  if (data.data && Array.isArray(data.data.items)) return data.data.items;
  if (data.data && Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.items)) return data.items;
  return [];
}

export function extractPagination(data) {
  if (!data || typeof data !== "object") return null;
  const p = data?.data?.pagination || data?.pagination || null;
  return {
    total: p?.total ?? data?.total ?? null,
    hasMore: p?.hasMore ?? data?.hasMore ?? null,
    totalPages: p?.totalPages ?? data?.totalPages ?? null,
  };
}

export async function fetchJson(path, options) {
  const url = path.startsWith("http")
    ? path
    : `${API}${path.startsWith("/") ? path : `/${path}`}`;

  const res = await fetch(url, {
    cache: "no-store",
    headers: { Accept: "application/json", ...(options?.headers || {}) },
    ...options,
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchProductsPage(page = 1, limit = DEFAULT_LIMIT, sort = "newest", seed = "") {
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = Math.max(1, parseInt(limit, 10) || DEFAULT_LIMIT);

  let q = `?page=${safePage}&limit=${safeLimit}&per_page=${safeLimit}`;
  if (sort && sort !== "default") q += `&sort=${encodeURIComponent(sort)}`;
  if (seed) q += `&seed=${encodeURIComponent(seed)}`;

  const endpoints = verifiedProductEndpoint
    ? [`${verifiedProductEndpoint}${q}`]
    : [`/products${q}`, `/market/products${q}`];

  for (const endpoint of endpoints) {
    try {
      const data = await fetchJson(endpoint);
      const items = extractProductsArray(data);
      const pag = extractPagination(data);

      if (!verifiedProductEndpoint) {
        verifiedProductEndpoint = endpoint.split("?")[0];
      }

      let hasMore = false;
      const total = pag?.total ?? null;

      if (items.length === 0) {
        hasMore = false;
      } else if (typeof pag?.hasMore === "boolean") {
        hasMore = pag.hasMore;
      } else if (total != null && total > 0) {
        hasMore = safePage * safeLimit < total;
      } else {
        hasMore = items.length >= safeLimit;
      }

      return {
        products: items,
        hasMore,
        total,
        page: safePage,
        limit: safeLimit,
      };
    } catch {
      // try next endpoint if any
    }
  }

  return { products: [], hasMore: false, total: null, page: safePage, limit: safeLimit };
}

export async function fetchCategories() {
  try {
    const data = await fetchJson("/products/categories");
    const raw = data?.data || data?.categories || data || [];
    return Array.isArray(raw)
      ? raw.map((c) => (typeof c === "string" ? c : c.category || c.name || "")).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export async function fetchCampaigns() {
  try {
    const data = await fetchJson("/campaigns");
    return Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}