// ════════════════════════════════════════════════════════════
// FILE: services/marketNewsletter.js
// ════════════════════════════════════════════════════════════
//
// Pinterest / Jumia style marketplace newsletter via Resend.
//
// What this version fixes for Gmail inbox previews:
//  1. Gmail Promotions annotations (Organization + DiscountOffer + PromotionCard)
//  2. Gmail-safe <img> tags: real width attr, height:auto, NO object-fit,
//     NO fixed height, absolute https URLs only
//  3. Filters out placeholder / duplicate / svg / relative URLs from carousel
//  4. Prefers products WITH real images so you always send 4-8 unique images
//  5. Discount % + savings display (compare-at price -> % OFF badge)
//  6. Preheader + text version + List-Unsubscribe (Promotions tab signals)
//
// Gmail will ONLY show the swipeable row if:
//  - Email lands in Promotions tab on Gmail mobile app (not Primary/Spam/Desktop)
//  - HTML contains 2+ large unique public https images near the top
//  - Those URLs return 200 image/* to GoogleImageProxy (no auth, no signed expiry)
//  - Use sendGmailPreviewDiagnostic() to isolate DB vs deliverability
//
// Exports:
//   sendMarketNewsletter({ weekly })
//   sendWeeklyMarketNewsletter()
//   send4DayMarketNewsletter()
//   sendTestMarketNewsletter(email)
//   sendGmailPreviewDiagnostic(email)   <- Unsplash test, no DB
//   validatePromoImages(items)          <- HEAD-check image URLs
//   buildMarketNewsletterHtml()
//   fetchMarketTopProducts()
//   fetchMarketCategorySections()
//   ensureMarketNewsletterSchema()
// ════════════════════════════════════════════════════════════

import { Resend } from "resend";
import {
  pool,
  FULL_PRODUCT_SELECT,
  PUBLIC_CONDITIONS,
} from "../routes/market/helpers.js";

/* ─── Configuration ───────────────────────────────────────── */
const toInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const FROM_ADDRESS = process.env.EMAIL_FROM || "Loemart <no-reply@loemart.com>";
const BRAND = process.env.EMAIL_BRAND || "Loemart";
const SUPPORT = process.env.EMAIL_SUPPORT || "support@loemart.com";
const FRONTEND_URL = (process.env.FRONTEND_URL || "https://loemart.com").replace(/\/$/, "");
const PLACEHOLDER = `${FRONTEND_URL}/placeholder.png`;
const LOGO_URL = process.env.EMAIL_LOGO_URL || `${FRONTEND_URL}/logo.png`;

// Gmail allows max 10 PromotionCards. 6-8 is the sweet spot.
const PROMO_IMAGE_COUNT = Math.min(toInt(process.env.MARKET_NL_PROMO_IMAGES, 8) || 8, 10);

const COMPARE_PRICE_FIELDS = (
  process.env.MARKET_COMPARE_PRICE_FIELD ||
  "compare_at_price,original_price,regular_price,old_price,list_price,was_price,mrp"
).split(",").map((s) => s.trim()).filter(Boolean);

const DISCOUNT_PERCENT_FIELDS = ["discount_percent", "discount_percentage"];

const CFG = Object.freeze({
  BATCH_SIZE: toInt(process.env.MARKET_NL_BATCH_SIZE, 50) || 50,
  BATCH_DELAY_MS: toInt(process.env.MARKET_NL_BATCH_DELAY_MS, 1200),
  SEND_GAP_MS: toInt(process.env.MARKET_NL_SEND_GAP_MS, 600),
  MAX_RETRIES: 2,
  RETRY_DELAY_MS: 800,
  DRY_RUN: process.env.MARKET_NL_DRY_RUN === "true" || process.env.NODE_ENV !== "production",
  UNSUBSCRIBE_URL: `${FRONTEND_URL}/settings/notifications`,
  USERS_TABLE: "public.users",
  LOGS_TABLE: "public.market_newsletter_logs",
});

/* ─── Schema ──────────────────────────────────────────────── */
export async function ensureMarketNewsletterSchema() {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS public.market_newsletter_logs (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id UUID NOT NULL,
       week_key STRING NOT NULL,
       status STRING NOT NULL,
       error_message STRING NULL,
       sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       UNIQUE (user_id, week_key)
     )`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_market_newsletter_logs_sent_at
       ON public.market_newsletter_logs (sent_at DESC)`
  );
}

/* ─── Resend Client (Lazy Singleton) ──────────────────────── */
let resendClient = null;
function getClient() {
  if (resendClient) return resendClient;
  if (!process.env.RESEND_API_KEY) {
    console.warn("[market-newsletter] ⚠️ RESEND_API_KEY is not set");
    return null;
  }
  resendClient = new Resend(process.env.RESEND_API_KEY);
  return resendClient;
}

/* ─── Utils ───────────────────────────────────────────────── */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const priceFormatter = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
});
const formatPrice = (n) => {
  const amount = Number(n);
  return Number.isFinite(amount) ? priceFormatter.format(amount) : "";
};

const escHtml = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const getFirstName = (name) => String(name ?? "").trim().split(/\s+/)[0];

function positiveMoney(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const amount = Number(value);
    if (Number.isFinite(amount) && amount > 0) return amount;
  }
  return null;
}

function positiveInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

const roundMoney = (n) => Math.round(n * 100) / 100;
const productUrl = (p) => `${FRONTEND_URL}/shop/${encodeURIComponent(p.slug || p.id)}`;

function getWeekKey(now = new Date()) {
  const jan1 = new Date(now.getFullYear(), 0, 1);
  const week = Math.ceil(((now - jan1) / 86_400_000 + jan1.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${String(week).padStart(2, "0")}`;
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  if (typeof value === "object") return [value];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      if (value.startsWith("{") && value.endsWith("}")) {
        return value.slice(1, -1).split(",")
          .map((s) => s.replace(/^"|"$/g, "").trim())
          .filter(Boolean);
      }
      return [value];
    }
  }
  return [];
}

function extractImage(p) {
  const imagesArr = toArray(p.images);
  const first = imagesArr[0];
  const variant = toArray(p.variants)[0];

  const src =
    p.image_url ||
    p.main_image ||
    p.thumbnail_url ||
    (typeof first === "string" ? first : first?.url || first?.src || first?.image_url) ||
    variant?.image_url ||
    variant?.image ||
    variant?.url;

  if (!src) return PLACEHOLDER;
  const s = String(src).trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("//")) return `https:${s}`;
  if (s.startsWith("data:") || s.startsWith("cid:")) return PLACEHOLDER;
  return `${FRONTEND_URL}/${s.replace(/^\/+/, "")}`;
}

// Gmail proxy can only fetch public https raster images.
function isCarouselEligible(url) {
  if (!url || typeof url !== "string") return false;
  if (!/^https:\/\//i.test(url)) return false;
  if (url === PLACEHOLDER) return false;
  if (/\.svg(\?|$)/i.test(url)) return false;
  if (/^(data|cid):/i.test(url)) return false;
  return true;
}

function isSignedUrl(url) {
  return /X-Amz-Signature|X-Amz-Expires|Signature=|Expires=|seal=|token=/i.test(url);
}

function normalizeProduct(p) {
  const price = positiveMoney(p.price) ?? 0;
  const comparePrice = positiveMoney(...COMPARE_PRICE_FIELDS.map((f) => p[f]));
  const storedPercent = positiveInt(
    DISCOUNT_PERCENT_FIELDS.map((f) => p[f]).find((v) => v !== undefined && v !== null)
  );

  const hasPriceDrop = comparePrice !== null && price > 0 && comparePrice > price;
  const discountAmount = hasPriceDrop ? roundMoney(comparePrice - price) : 0;
  const derivedPercent = hasPriceDrop ? Math.round((discountAmount / comparePrice) * 100) : 0;

  const discountPercent =
    derivedPercent >= 1
      ? Math.min(derivedPercent, 99)
      : storedPercent >= 1 && storedPercent <= 99
        ? storedPercent
        : 0;

  const image = extractImage(p);

  return {
    id: p.id,
    title: String(p.name || p.title || "Untitled Product"),
    price,
    originalPrice: hasPriceDrop && derivedPercent >= 1 ? comparePrice : null,
    discountAmount: hasPriceDrop && derivedPercent >= 1 ? discountAmount : 0,
    discountPercent,
    hasDiscount: discountPercent >= 1,
    slug: String(p.slug || p.id),
    category: String(p.category || "Featured").trim() || "Featured",
    image,
    hasRealImage: image !== PLACEHOLDER && /^https:\/\//i.test(image),
    isPriority: Boolean(p.is_sponsored || p.is_featured),
  };
}

const collectProducts = (products = [], sections = []) => [
  ...(Array.isArray(products) ? products : []),
  ...(Array.isArray(sections) ? sections : []).flatMap((s) => s?.products ?? []),
];

const maxDiscountPercent = (products, sections) =>
  collectProducts(products, sections).reduce(
    (m, p) => Math.max(m, Number(p?.discountPercent) || 0),
    0
  );

/* ─── Gmail Promo Carousel ────────────────────────────────── */
function getPromoImages(products = [], sections = [], max = PROMO_IMAGE_COUNT) {
  const all = collectProducts(products, sections);
  const seen = new Set();
  const unsigned = [];
  const signed = [];

  for (const p of all) {
    const img = p?.image;
    if (!isCarouselEligible(img)) continue;
    if (seen.has(img)) continue;
    seen.add(img);
    const entry = { image: img, title: p.title };
    if (isSignedUrl(img)) signed.push(entry);
    else unsigned.push(entry);
  }

  // Prefer stable public URLs. Signed R2 URLs expire and Gmail often drops them.
  return [...unsigned, ...signed].slice(0, max);
}

function buildGmailAnnotationsScript(promoItems, topDiscount) {
  if (!promoItems.length) return "";
  const now = new Date();
  const ends = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

  const list = [];

  if (/^https:\/\//i.test(LOGO_URL)) {
    list.push({
      "@context": "http://schema.org/",
      "@type": "Organization",
      logo: LOGO_URL,
    });
  }

  list.push({
    "@context": "http://schema.org/",
    "@type": "DiscountOffer",
    description:
      topDiscount > 0
        ? `Up to ${topDiscount}% off top market picks`
        : `Fresh market picks on ${BRAND}`,
    availabilityStarts: now.toISOString(),
    availabilityEnds: ends.toISOString(),
  });

  for (const item of promoItems) {
    list.push({
      "@context": "http://schema.org/",
      "@type": "PromotionCard",
      image: item.image,
    });
  }

  const json = JSON.stringify(list).replace(/<\//g, "<\\/");
  return `<script type="application/ld+json">${json}</script>`;
}

function buildPreheader(products, topDiscount) {
  const names = (products || []).slice(0, 3).map((p) => p.title).filter(Boolean).join(" • ");
  const deal = topDiscount > 0 ? `Up to ${topDiscount}% off: ` : `Fresh picks: `;
  return `${deal}${names} — Shop on ${BRAND}`.slice(0, 140);
}

// HEAD-check URLs the way Gmail proxy would. Use to debug "no preview".
export async function validatePromoImages(promoItems = []) {
  const results = [];
  for (const item of promoItems) {
    const url = typeof item === "string" ? item : item?.image;
    if (!url) continue;
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(url, {
        method: "HEAD",
        headers: { "User-Agent": "GoogleImageProxy" },
        redirect: "follow",
        signal: controller.signal,
      });
      clearTimeout(t);
      const ct = res.headers.get("content-type") || "";
      results.push({
        url,
        ok: res.ok && ct.toLowerCase().startsWith("image/"),
        status: res.status,
        contentType: ct,
        signed: isSignedUrl(url),
      });
    } catch (e) {
      results.push({ url, ok: false, error: e?.message || "fetch failed", signed: isSignedUrl(url) });
    }
  }
  return results;
}

/* ─── Database: Products (synced with getproducts.js) ─────── */
const BASE_CONDITIONS = [
  "p.deleted_at IS NULL",
  "p.status != 'deleted'",
  ...(Array.isArray(PUBLIC_CONDITIONS) ? PUBLIC_CONDITIONS : []),
];
const BASE_WHERE = BASE_CONDITIONS.join(" AND ");
const PRODUCT_SELECT_SQL = FULL_PRODUCT_SELECT || `SELECT p.* FROM market.products p`;

export async function fetchMarketTopProducts(limit = 7) {
  const { rows } = await pool.query(
    `${PRODUCT_SELECT_SQL}
     WHERE ${BASE_WHERE}
     ORDER BY p.is_sponsored DESC NULLS LAST,
              p.is_featured  DESC NULLS LAST,
              p.is_trending  DESC NULLS LAST,
              p.sold_count   DESC NULLS LAST,
              p.view_count   DESC NULLS LAST,
              p.created_at   DESC
     LIMIT $1`,
    [Math.max(limit * 5, 40)]
  );

  const products = rows.map(normalizeProduct);

  // Critical for carousel: never fill email with placeholders if real images exist
  const withImg = products.filter((p) => p.hasRealImage);
  const poolProducts = withImg.length >= limit ? withImg : products;

  const priority = poolProducts.filter((p) => p.isPriority);
  const discounted = poolProducts.filter((p) => !p.isPriority && p.hasDiscount);
  const others = poolProducts.filter((p) => !p.isPriority && !p.hasDiscount);

  return [...priority, ...shuffle(discounted), ...shuffle(others)].slice(0, limit);
}

export async function fetchMarketCategorySections(perCategory = 4, maxCategories = 2) {
  const { rows } = await pool.query(
    `SELECT TRIM(p.category) AS category
     FROM market.products p
     WHERE ${BASE_WHERE}
       AND p.category IS NOT NULL
       AND TRIM(p.category) != ''
     GROUP BY TRIM(p.category)
     ORDER BY SUM(COALESCE(p.sold_count, 0)) DESC, COUNT(*) DESC
     LIMIT $1`,
    [maxCategories]
  );

  const sections = await Promise.all(
    rows.map(async ({ category }) => {
      const result = await pool.query(
        `${PRODUCT_SELECT_SQL}
         WHERE ${BASE_WHERE}
           AND LOWER(TRIM(p.category)) = LOWER($1)
         ORDER BY p.is_featured DESC NULLS LAST,
                  p.sold_count  DESC NULLS LAST,
                  p.created_at  DESC
         LIMIT $2`,
        [category, perCategory * 3]
      );
      const normalized = result.rows.map(normalizeProduct);
      const withImg = normalized.filter((p) => p.hasRealImage);
      const picked = (withImg.length >= perCategory ? withImg : normalized).slice(0, perCategory);
      return { category, products: picked };
    })
  );

  return sections.filter((s) => s.products.length);
}

/* ─── Subscribers ─────────────────────────────────────────── */
const ELIGIBLE_USER = `
  u.newsletter_opted_in = TRUE
  AND u.email_verified = TRUE
  AND u.status NOT IN ('banned', 'deleted', 'flagged')`;

async function fetch4DaySubscribers(limit) {
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name
     FROM ${CFG.USERS_TABLE} u
     WHERE ${ELIGIBLE_USER}
       AND NOT EXISTS (
         SELECT 1 FROM ${CFG.LOGS_TABLE} nl
         WHERE nl.user_id = u.id
           AND nl.status = 'sent'
           AND nl.sent_at >= NOW() - INTERVAL '4 days'
       )
     ORDER BY RANDOM()
     LIMIT $1`,
    [limit]
  );
  return rows;
}

async function fetchWeeklySubscribers(weekKey) {
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name
     FROM ${CFG.USERS_TABLE} u
     WHERE ${ELIGIBLE_USER}
       AND NOT EXISTS (
         SELECT 1 FROM ${CFG.LOGS_TABLE} nl
         WHERE nl.user_id = u.id AND nl.week_key = $1 AND nl.status = 'sent'
       )
     ORDER BY u.created_at DESC`,
    [weekKey]
  );
  return rows;
}

async function logSend(userId, weekKey, status, errorMsg = null) {
  try {
    await pool.query(
      `INSERT INTO ${CFG.LOGS_TABLE}
         (user_id, week_key, status, error_message, sent_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (user_id, week_key)
       DO UPDATE SET status = EXCLUDED.status,
                     error_message = EXCLUDED.error_message,
                     sent_at = NOW()`,
      [userId, weekKey, status, errorMsg]
    );
  } catch (err) {
    console.warn(`[market-newsletter] log write failed:`, err.message);
  }
}

/* ─── Template (Gmail-extractor safe) ─────────────────────── */
// NO object-fit, NO fixed pixel height, explicit width attr + height:auto.
// This is what lets Gmail pull the Jumia-style inline previews.
function pinBody(p, { width, radius, titleSize, priceSize }) {
  const wasSize = Math.max(11, priceSize - 3);

  const currentPrice =
    p.price > 0
      ? `<span style="font-size:${priceSize}px;font-weight:900;color:#111827;">${formatPrice(p.price)}</span>`
      : `<span style="font-size:${priceSize}px;font-weight:900;color:#6b7280;">See price</span>`;

  const originalPrice = p.originalPrice
    ? `<span style="margin-left:6px;font-size:${wasSize}px;font-weight:600;color:#9ca3af;text-decoration:line-through;">${formatPrice(p.originalPrice)}</span>`
    : "";

  const discountBadge = p.hasDiscount
    ? `<span style="display:inline-block;margin-left:6px;padding:3px 8px;background:#dcfce7;border-radius:999px;color:#15803d;font-size:10px;font-weight:800;white-space:nowrap;">${p.discountPercent}% OFF</span>`
    : "";

  const savings =
    p.discountAmount > 0
      ? `<div style="margin:3px 0 4px;font-size:11px;font-weight:700;color:#15803d;">You save ${formatPrice(p.discountAmount)}</div>`
      : "";

  return `
    <a href="${productUrl(p)}" style="text-decoration:none;display:block;">
      <img src="${escHtml(p.image)}" alt="${escHtml(p.title)}" width="${width}" border="0"
           style="display:block;width:100%;max-width:${width}px;height:auto;border-radius:${radius}px;background:#f3f4f6;" />
      <div style="padding:8px 4px 0;">
        <div style="margin:0 0 4px;font-size:${titleSize}px;font-weight:700;color:#111827;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(p.title)}</div>
        <div style="margin:0 0 3px;line-height:1.5;">${currentPrice}${originalPrice}${discountBadge}</div>
        ${savings}
        <span style="font-size:11px;color:#6b7280;">${escHtml(p.category)}</span>
      </div>
    </a>`;
}

const pinCard = (p) =>
  `<td width="50%" style="padding:6px;vertical-align:top;">${
    p ? pinBody(p, { width: 260, radius: 14, titleSize: 13, priceSize: 14 }) : ""
  }</td>`;

function pinGrid(products) {
  let out = "";
  for (let i = 0; i < products.length; i += 2) {
    out += `<tr>${pinCard(products[i])}${pinCard(products[i + 1])}</tr>`;
  }
  return `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;">${out}</table>`;
}

function categoryBlock({ category, products }) {
  const url = `${FRONTEND_URL}/browse?category=${encodeURIComponent(category)}`;
  return `
  <tr><td style="padding:22px 20px 4px;">
    <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="font-size:17px;font-weight:900;color:#111827;">Trending in ${escHtml(category)}</td>
      <td align="right"><a href="${url}" style="font-size:12px;font-weight:700;color:#16a34a;text-decoration:none;">See all →</a></td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:4px 14px 0;">${pinGrid(products)}</td></tr>`;
}

export function buildMarketNewsletterHtml(subscriber = {}, products = [], sections = []) {
  const firstName = escHtml(getFirstName(subscriber.name) || "there");
  const brand = escHtml(BRAND);
  const [hero, ...rest] = Array.isArray(products) ? products : [];
  const browseUrl = `${FRONTEND_URL}/browse`;
  const linkStyle = "color:#6b7280;text-decoration:underline;";

  const topDiscount = maxDiscountPercent(products, sections);
  const promoItems = getPromoImages(products, sections);
  const annotations = buildGmailAnnotationsScript(promoItems, topDiscount);
  const preheader = buildPreheader(products, topDiscount);

  const logoImg = /^https:\/\//i.test(LOGO_URL)
    ? `<img src="${escHtml(LOGO_URL)}" width="28" height="28" alt="${brand}" style="vertical-align:middle;border-radius:6px;margin-right:8px;" />`
    : "";

  const intro =
    topDiscount > 0
      ? `Discover trending products and top deals from ${brand} — with savings of up to <strong style="color:#15803d;">${topDiscount}% off</strong> right now.`
      : `Discover trending products and top deals from ${brand}.`;

  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="x-apple-disable-message-reformatting" />
<title>${firstName}, check out today's top picks on ${brand}</title>
${annotations}
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escHtml(preheader)}&#847;&zwnj;&nbsp;&#8199;&shy;&#847;&zwnj;&nbsp;&#8199;&shy;</div>
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;padding:20px 0;">
<tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;">
  <tr><td style="padding:16px 20px;border-bottom:1px solid #f0f0f0;font-size:20px;font-weight:900;color:#16a34a;">${logoImg}${brand}</td></tr>
  <tr><td style="padding:24px 20px 6px;">
    <h1 style="margin:0;font-size:26px;font-weight:900;color:#111827;line-height:1.2;">${firstName}, here are fresh picks for you ✨</h1>
    <p style="margin:8px 0 0;font-size:14px;color:#6b7280;line-height:1.5;">${intro}</p>
  </td></tr>
  ${hero ? `<tr><td style="padding:16px 20px 4px;">${pinBody(hero, { width: 560, radius: 16, titleSize: 16, priceSize: 18 })}</td></tr>` : ""}
  <tr><td align="center" style="padding:18px 20px 6px;">
    <a href="${browseUrl}" style="display:inline-block;background:#111827;color:#ffffff;font-size:14px;font-weight:800;padding:13px 36px;border-radius:999px;text-decoration:none;">Explore All Deals</a>
  </td></tr>
  ${rest.length ? `
  <tr><td style="padding:10px 20px 0;font-size:17px;font-weight:900;color:#111827;">More to explore</td></tr>
  <tr><td style="padding:4px 14px 0;">${pinGrid(rest.slice(0, 6))}</td></tr>` : ""}
  ${sections.map(categoryBlock).join("")}
  <tr><td style="padding:24px 20px;background:#fafafa;border-top:1px solid #f0f0f0;text-align:center;font-size:11px;color:#9ca3af;line-height:1.6;">
    <p style="margin:0 0 8px;">You are receiving this because you subscribed to ${brand} notifications.</p>
    <p style="margin:0;">
      <a href="${CFG.UNSUBSCRIBE_URL}" style="${linkStyle}">Unsubscribe</a> &nbsp;•&nbsp;
      <a href="${FRONTEND_URL}/privacy" style="${linkStyle}">Privacy Policy</a> &nbsp;•&nbsp;
      <a href="${browseUrl}" style="${linkStyle}">Marketplace</a>
    </p>
    <p style="margin:8px 0 0;">© ${new Date().getFullYear()} ${brand}. All rights reserved.</p>
  </td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

function buildMarketNewsletterText(subscriber = {}, products = [], topDiscount = 0) {
  const first = getFirstName(subscriber.name) || "there";
  const lines = (products || []).slice(0, 8).map(
    (p) => `- ${p.title} — ${formatPrice(p.price)}${p.hasDiscount ? ` (${p.discountPercent}% OFF)` : ""} ${productUrl(p)}`
  );
  return `${first}, fresh picks on ${BRAND}${topDiscount > 0 ? ` — up to ${topDiscount}% off` : ""}\n\n${lines.join("\n")}\n\nShop all: ${FRONTEND_URL}/browse\nUnsubscribe: ${CFG.UNSUBSCRIBE_URL}`;
}

/* ─── Sending ─────────────────────────────────────────────── */
const buildSubject = (name, topDiscount = 0) => {
  const first = getFirstName(name) || "Hey";
  const offer = topDiscount > 0 ? ` — up to ${topDiscount}% off` : "";
  return `${first}, fresh market deals just dropped on ${BRAND}${offer} ✨`;
};

async function sendEmail(resend, { to, subject, html, text, campaign }) {
  let lastError;
  for (let attempt = 1; attempt <= CFG.MAX_RETRIES + 1; attempt++) {
    try {
      const { data, error } = await resend.emails.send({
        from: FROM_ADDRESS,
        to: [to],
        replyTo: SUPPORT,
        subject,
        html,
        ...(text ? { text } : {}),
        headers: {
          "List-Unsubscribe": `<${CFG.UNSUBSCRIBE_URL}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          Precedence: "bulk",
        },
        tags: [
          { name: "type", value: "market-newsletter" },
          ...(campaign ? [{ name: "campaign", value: campaign }] : []),
        ],
      });
      if (error) throw new Error(error.message);
      return { ok: true, id: data?.id };
    } catch (err) {
      lastError = err?.message || "Unknown error";
      if (attempt <= CFG.MAX_RETRIES) await sleep(CFG.RETRY_DELAY_MS * attempt);
    }
  }
  return { ok: false, error: lastError || "Unknown error" };
}

const loadSections = () =>
  fetchMarketCategorySections().catch((err) => {
    console.warn("[market-newsletter] category sections skipped:", err.message);
    return [];
  });

export async function sendMarketNewsletter({ weekly = false } = {}) {
  const startedAt = Date.now();
  const weekKey = weekly ? getWeekKey() : `DEAL-${startedAt}`;
  const campaign = weekly ? "weekly" : "4day";
  const summary = (extra) => ({
    total: 0,
    sent: 0,
    failed: 0,
    ...extra,
    duration_seconds: ((Date.now() - startedAt) / 1000).toFixed(1),
  });

  try {
    const resend = getClient();
    if (!CFG.DRY_RUN && !resend) return summary({ error: "RESEND_API_KEY not configured" });

    const subscribers = weekly
      ? await fetchWeeklySubscribers(weekKey)
      : await fetch4DaySubscribers(CFG.BATCH_SIZE);

    if (!subscribers.length) return summary({ message: "No subscribers due for dispatch" });

    const total = subscribers.length;
    const products = await fetchMarketTopProducts(7);
    if (products.length < 3) return summary({ total, error: "Not enough active products in DB" });

    const sections = await loadSections();
    const topDiscount = maxDiscountPercent(products, sections);
    const promoItems = getPromoImages(products, sections);
    const discountedCount = collectProducts(products, sections).filter((p) => p.hasDiscount).length;

    if (promoItems.length < 2) {
      console.warn(
        `[market-newsletter] ⚠️ Only ${promoItems.length} carousel-eligible images. ` +
          `Gmail preview needs 2+ unique public https images. Check product image_urls.`
      );
    }

    if (CFG.DRY_RUN) {
      console.log(`[market-newsletter] Dry run. Would send to ${total}. promoImages=${promoItems.length}`);
      return summary({
        total,
        dryRun: true,
        topDiscount,
        discountedCount,
        promoImages: promoItems.length,
        promoSample: promoItems.slice(0, 3).map((x) => x.image),
      });
    }

    let sent = 0;
    let failed = 0;

    for (const [index, subscriber] of subscribers.entries()) {
      const result = await sendEmail(resend, {
        to: subscriber.email,
        subject: buildSubject(subscriber.name, topDiscount),
        html: buildMarketNewsletterHtml(subscriber, products, sections),
        text: buildMarketNewsletterText(subscriber, products, topDiscount),
        campaign,
      });

      if (result.ok) sent++;
      else {
        failed++;
        console.error(`[market-newsletter] Failed user=${subscriber.id}:`, result.error);
      }

      await logSend(subscriber.id, weekKey, result.ok ? "sent" : "failed", result.error ?? null);

      const isBatchEnd = (index + 1) % CFG.BATCH_SIZE === 0;
      await sleep(isBatchEnd ? CFG.BATCH_DELAY_MS : CFG.SEND_GAP_MS);
    }

    const result = summary({ total, sent, failed, topDiscount, discountedCount, promoImages: promoItems.length });
    console.log("[market-newsletter] Batch complete:", result);
    return result;
  } catch (err) {
    console.error("[market-newsletter] dispatch error:", err);
    return summary({ error: err?.message || "Dispatch failed" });
  }
}

export const sendWeeklyMarketNewsletter = () => sendMarketNewsletter({ weekly: true });
export const send4DayMarketNewsletter = () => sendMarketNewsletter({ weekly: false });

export async function sendTestMarketNewsletter(targetEmail = "adeloyejoshua2020@gmail.com") {
  const products = await fetchMarketTopProducts(7);
  if (!products.length) return { success: false, error: "No active products in DB" };

  const subscriber = { name: "Adeloye", email: targetEmail };
  const sections = await loadSections();
  const topDiscount = maxDiscountPercent(products, sections);
  const promoItems = getPromoImages(products, sections);
  const html = buildMarketNewsletterHtml(subscriber, products, sections);

  const resend = getClient();
  if (!resend) return { success: false, error: "RESEND_API_KEY is not configured" };

  const result = await sendEmail(resend, {
    to: targetEmail,
    subject: `${buildSubject(subscriber.name, topDiscount)} [TEST]`,
    html,
    text: buildMarketNewsletterText(subscriber, products, topDiscount),
    campaign: "test",
  });

  return result.ok
    ? {
        success: true,
        targetEmail,
        productsCount: products.length,
        promoImages: promoItems.length,
        promoSample: promoItems.slice(0, 3).map((x) => x.image),
        topDiscount,
        discountedCount: collectProducts(products, sections).filter((p) => p.hasDiscount).length,
        resendId: result.id,
      }
    : { success: false, error: result.error };
}

/* ─── 1-minute isolation test (bypasses your DB) ─────────────
   If THIS shows previews but your newsletter doesn't,
   your product image URLs are the blocker.
   If THIS also shows nothing, it's tab/deliverability.       */
export async function sendGmailPreviewDiagnostic(targetEmail) {
  const resend = getClient();
  if (!resend) return { success: false, error: "RESEND_API_KEY is not configured" };

  const imgs = [
    "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600&q=80",
    "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&q=80",
    "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=600&q=80",
    "https://images.unsplash.com/photo-1560343090-f0409e92791a?w=600&q=80",
  ];
  const promoItems = imgs.map((image, i) => ({ image, title: `Diagnostic ${i + 1}` }));
  const annotations = buildGmailAnnotationsScript(promoItems, 40);

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8" />${annotations}</head>
<body style="margin:0;background:#f4f4f5;font-family:Arial,sans-serif;">
<table width="600" align="center" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;">
<tr><td style="padding:20px;font-size:22px;font-weight:900;color:#16a34a;">${escHtml(BRAND)}</td></tr>
<tr><td style="padding:0 20px;"><h2 style="margin:0 0 6px;">Fresh deals up to 40% off</h2><p style="color:#6b7280;">Headphones, watches, sneakers and more.</p></td></tr>
<tr><td style="padding:10px 14px;">
<table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="50%" style="padding:6px;"><a href="${FRONTEND_URL}/browse"><img src="${imgs[0]}" alt="Headphones deal" width="260" border="0" style="display:block;width:100%;max-width:260px;height:auto;border-radius:12px;" /></a></td>
<td width="50%" style="padding:6px;"><a href="${FRONTEND_URL}/browse"><img src="${imgs[1]}" alt="Watch deal" width="260" border="0" style="display:block;width:100%;max-width:260px;height:auto;border-radius:12px;" /></a></td>
</tr><tr>
<td width="50%" style="padding:6px;"><a href="${FRONTEND_URL}/browse"><img src="${imgs[2]}" alt="Sneakers deal" width="260" border="0" style="display:block;width:100%;max-width:260px;height:auto;border-radius:12px;" /></a></td>
<td width="50%" style="padding:6px;"><a href="${FRONTEND_URL}/browse"><img src="${imgs[3]}" alt="Bag deal" width="260" border="0" style="display:block;width:100%;max-width:260px;height:auto;border-radius:12px;" /></a></td>
</tr></table>
</td></tr>
<tr><td align="center" style="padding:20px;"><a href="${FRONTEND_URL}/browse" style="background:#111827;color:#fff;padding:12px 32px;border-radius:999px;text-decoration:none;font-weight:800;">Shop deals</a></td></tr>
<tr><td style="padding:16px;text-align:center;font-size:11px;color:#9ca3af;"><a href="${CFG.UNSUBSCRIBE_URL}" style="color:#9ca3af;">Unsubscribe</a></td></tr>
</table></body></html>`;

  const { data, error } = await resend.emails.send({
    from: FROM_ADDRESS,
    to: [targetEmail],
    subject: "Gadget rush is LIVE — up to 40% off headphones & watches",
    html,
    text: `Fresh deals up to 40% off. Shop: ${FRONTEND_URL}/browse Unsubscribe: ${CFG.UNSUBSCRIBE_URL}`,
    headers: {
      "List-Unsubscribe": `<${CFG.UNSUBSCRIBE_URL}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      Precedence: "bulk",
    },
  });

  if (error) return { success: false, error: error.message };
  return { success: true, resendId: data?.id };
}