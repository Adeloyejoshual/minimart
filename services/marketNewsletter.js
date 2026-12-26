// FILE: services/marketNewsletter.js
// Loemart Market — Automated Shopping Newsletter
// Resend + PostgreSQL/CockroachDB + Cloudflare R2
//
// Features:
// - Automatic seller-controlled discount calculations
// - Gmail Promotions product carousel annotations
// - WebP-to-JPEG image transformation through configured image endpoint
// - Product deduplication and category diversity
// - Featured and discounted product weighting
// - Four-day and weekly campaigns
// - Subscriber eligibility and send tracking
// - Retry handling and batch delivery
// - Responsive HTML and plain-text emails
// - Secure unsubscribe URL support through configurable endpoint

import { randomUUID } from "node:crypto";
import { Resend } from "resend";
import { eligibleSql, unsubscribeUrl, unsubscribeHeaders } from "./emailPreferences.js";

import {
  pool,
  FULL_PRODUCT_SELECT,
  PUBLIC_CONDITIONS,
} from "../routes/market/helpers.js";

/* ============================================================
   CONFIGURATION
============================================================ */

function boundedInt(value, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  const n = Number(value);

  return Number.isInteger(n) && n >= min ? Math.min(n, max) : fallback;
}

function envBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  return ["true", "1", "yes"].includes(String(value).toLowerCase());
}

const FRONTEND_URL = (
  process.env.FRONTEND_URL || "https://loemart.com"
).replace(/\/+$/, "");

const BRAND = process.env.EMAIL_BRAND || "Loemart";

const FROM_ADDRESS =
  process.env.EMAIL_FROM || "Loemart <no-reply@loemart.com>";

const SUPPORT = process.env.EMAIL_SUPPORT || "support@loemart.com";

const LOGO_URL = String(process.env.EMAIL_LOGO_URL || "").trim();

const IMAGE_BASE_URL = (
  process.env.MARKET_NL_IMAGE_BASE_URL || FRONTEND_URL
).replace(/\/+$/, "");

// Optional image transformation template.
// Must return a real JPEG/PNG response.
// Example:
// https://loemart.com/cdn-cgi/image/format=jpeg,width=600,height=600,fit=cover/{url}
const IMAGE_TRANSFORM_TEMPLATE = String(
  process.env.MARKET_NL_IMAGE_TRANSFORM_TEMPLATE || ""
).trim();

const UNSUBSCRIBE_URL = (
  process.env.MARKET_NL_UNSUBSCRIBE_URL ||
  `${FRONTEND_URL}/unsubscribe`
).trim();

const USERS_TABLE = "public.users";
const LOGS_TABLE = "public.market_newsletter_logs";

const COMPARE_PRICE_FIELDS = String(
  process.env.MARKET_COMPARE_PRICE_FIELD ||
    "compare_at_price,original_price,regular_price,old_price,list_price,was_price,mrp"
)
  .split(",")
  .map((field) => field.trim())
  .filter(Boolean);

const DISCOUNT_PERCENT_FIELDS = ["discount_percent", "discount_percentage"];

// Minimum number of products required to build or send a newsletter.
// Shared with the admin route so preview and dispatch behave the same.
export const MIN_NEWSLETTER_PRODUCTS = 3;

const CFG = Object.freeze({
  BATCH_SIZE: boundedInt(process.env.MARKET_NL_BATCH_SIZE, 50, 1, 1000),
  BATCH_DELAY_MS: boundedInt(process.env.MARKET_NL_BATCH_DELAY_MS, 1200),
  SEND_GAP_MS: boundedInt(process.env.MARKET_NL_SEND_GAP_MS, 600),

  MAX_RETRIES: 2,
  RETRY_DELAY_MS: 1000,

  MAIN_PRODUCTS: 7,
  CATEGORY_PRODUCTS: 4,
  MAX_CATEGORIES: 2,

  PROMO_IMAGES: boundedInt(process.env.MARKET_NL_PROMO_IMAGES, 8, 0, 10),

  DRY_RUN:
    envBoolean(process.env.MARKET_NL_DRY_RUN) ||
    process.env.NODE_ENV !== "production",
});

/* ============================================================
   GENERAL UTILITIES
============================================================ */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const priceFormatter = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function formatPrice(value) {
  return Number.isFinite(value) ? priceFormatter.format(value) : "See price";
}

function escHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cleanText(value, max = 250) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function getFirstName(name) {
  return cleanText(name, 100).split(" ")[0] || "";
}

function isEmail(value) {
  return (
    typeof value === "string" &&
    /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value.trim())
  );
}

function positiveNumber(value) {
  if (
    value === null ||
    value === undefined ||
    typeof value === "boolean" ||
    value === ""
  ) {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) && number > 0 ? number : null;
}

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function positiveMoney(value) {
  const number = positiveNumber(value);

  if (number === null) return null;

  const rounded = roundMoney(number);

  return rounded > 0 ? rounded : null;
}

function firstMoney(values) {
  for (const value of values) {
    const amount = positiveMoney(value);

    if (amount !== null) return amount;
  }

  return null;
}

function firstStoredPercent(values) {
  for (const value of values) {
    const number = positiveNumber(value);

    if (number !== null && number < 100) {
      return Math.floor(number);
    }
  }

  return 0;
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

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);

      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [value];
    }
  }

  return typeof value === "object" ? [value] : [];
}

function webUrl(value, base = FRONTEND_URL) {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  try {
    const url = new URL(value.trim(), `${base.replace(/\/+$/, "")}/`);

    if (!["http:", "https:"].includes(url.protocol)) {
      return null;
    }

    url.username = "";
    url.password = "";
    url.hash = "";

    return url.href;
  } catch {
    return null;
  }
}

function productUrl(product) {
  const id = product.slug || product.id;

  return id
    ? `${FRONTEND_URL}/shop/${encodeURIComponent(id)}`
    : `${FRONTEND_URL}/browse`;
}

/**
 * ISO-8601 week key (e.g. "2026-W50").
 * The ISO year is used, so dates near New Year get the correct
 * year/week pair and week 53 only appears in years that have it.
 */
function getWeekKey(now = new Date()) {
  const d = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  );

  // Shift to the Thursday of the current ISO week.
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);

  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);

  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/* ============================================================
   PRODUCT IMAGE HANDLING
============================================================ */

function isAllowedImageUrl(value) {
  if (!value) return false;

  try {
    const url = new URL(value);

    if (url.protocol !== "https:") return false;

    return !/\.(svg|ico)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function isGmailImageUrl(value) {
  if (!value) return false;

  try {
    const url = new URL(value);

    if (url.protocol !== "https:") return false;

    return /\.(jpg|jpeg|png)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

/**
 * Converts an image URL into a Gmail-compatible URL.
 *
 * Existing JPEG and PNG images are used directly.
 * WebP images require an explicitly configured transformation
 * endpoint that actually returns JPEG or PNG.
 *
 * Never simply rename a WebP URL to .jpg.
 */
function getGmailImageUrl(sourceUrl) {
  if (!isAllowedImageUrl(sourceUrl)) return null;

  if (isGmailImageUrl(sourceUrl)) {
    return sourceUrl;
  }

  if (!IMAGE_TRANSFORM_TEMPLATE) {
    return null;
  }

  try {
    const transformed = IMAGE_TRANSFORM_TEMPLATE.replace("{url}", sourceUrl);

    const result = webUrl(transformed);

    if (!result || !result.startsWith("https://")) {
      return null;
    }

    return result;
  } catch {
    return null;
  }
}

function extractImage(product) {
  const images = toArray(product.images);
  const variants = toArray(product.variants);

  const candidates = [
    ...images
      .filter((image) => image?.is_primary)
      .map((image) => image?.url || image?.image_url),

    product.image,
    product.image_url,
    product.main_image,

    ...images.map((image) =>
      typeof image === "string" ? image : image?.url || image?.image_url
    ),

    ...variants.map((variant) => variant?.image_url || variant?.image),
  ];

  const unique = [
    ...new Set(
      candidates.map((value) => webUrl(value, IMAGE_BASE_URL)).filter(Boolean)
    ),
  ];

  return unique[0] || null;
}

/* ============================================================
   PRODUCT DISCOUNTS
============================================================ */

/**
 * The seller's original/compare-at price takes priority.
 *
 * If an original price exists:
 * discount = original price - selling price
 *
 * If only a seller-stored percentage exists:
 * use that percentage without inventing an original price.
 *
 * Admin intervention is not required.
 */
function calculateDiscount(product, price) {
  const comparePrice = firstMoney([
    product.originalPrice,
    ...COMPARE_PRICE_FIELDS.map((field) => product[field]),
  ]);

  if (price !== null && comparePrice !== null && comparePrice > price) {
    const discountAmount = roundMoney(comparePrice - price);

    const discountPercent = Math.min(
      99,
      Math.floor((discountAmount / comparePrice) * 100)
    );

    return {
      originalPrice: comparePrice,
      discountAmount,
      discountPercent,
      hasDiscount: discountPercent > 0,
    };
  }

  const storedPercent = firstStoredPercent([
    product.discountPercent,
    ...DISCOUNT_PERCENT_FIELDS.map((field) => product[field]),
  ]);

  return {
    originalPrice: null,
    discountAmount: 0,
    discountPercent: storedPercent,
    hasDiscount: storedPercent > 0,
  };
}

/**
 * Idempotent: products that were already normalized are returned
 * untouched, so running normalization twice (fetch -> prepareContent)
 * can never lose or alter data.
 */
function normalizeProduct(product = {}) {
  if (product.__normalized) return product;

  const price = positiveMoney(product.price);

  const discount = calculateDiscount(product, price);

  const image = extractImage(product);

  return {
    __normalized: true,

    id: product.id ?? null,

    slug: cleanText(product.slug || product.id || "", 300),

    title: cleanText(product.name || product.title || "Untitled Product", 300),

    category: cleanText(product.category || "Featured", 100),

    price,

    originalPrice: discount.originalPrice,
    discountAmount: discount.discountAmount,
    discountPercent: discount.discountPercent,
    hasDiscount: discount.hasDiscount,

    image,

    // Gmail image is separate from the website image.
    gmailImage: getGmailImageUrl(image),

    isPriority: Boolean(
      product.isPriority || product.is_sponsored || product.is_featured
    ),
  };
}

/* ============================================================
   PRODUCT VARIETY AND DEDUPLICATION
============================================================ */

const COLOR_WORDS = new Set([
  "black", "white", "red", "green", "blue",
  "yellow", "pink", "beige", "brown", "grey",
  "gray", "cream", "gold", "golden", "silver",
  "maroon", "wine", "orange", "purple", "navy",
  "tan", "nude", "multi", "multicolor",
]);

const FILLER_WORDS = new Set([
  "quality", "premium", "luxury", "new",
  "original", "authentic", "brand", "best",
  "hot", "sale", "mini", "with", "and",
  "for", "the", "tone", "hardware",
]);

function titleKey(title) {
  const words = cleanText(title, 300)
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((word) => word && !COLOR_WORDS.has(word) && !FILLER_WORDS.has(word));

  return words.slice(0, 3).sort().join(" ");
}

function dedupeSimilarProducts(products) {
  const seen = new Set();
  const unique = [];
  const duplicates = [];

  for (const product of products) {
    const key = titleKey(product.title) || String(product.id);

    if (seen.has(key)) {
      duplicates.push(product);
    } else {
      seen.add(key);
      unique.push(product);
    }
  }

  return { unique, duplicates };
}

function productWeight(product) {
  let weight = 1;

  if (product.isPriority) weight *= 15;

  if (product.hasDiscount) {
    weight *= 2 + Math.min(product.discountPercent, 60) / 20;
  }

  return weight;
}

function weightedSample(items, limit, weightFn) {
  const remaining = [...items];
  const picked = [];

  while (remaining.length && picked.length < limit) {
    const weights = remaining.map(weightFn);

    const total = weights.reduce((sum, weight) => sum + weight, 0);

    if (total <= 0) {
      picked.push(
        remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0]
      );

      continue;
    }

    let roll = Math.random() * total;
    let selected = 0;

    for (let i = 0; i < remaining.length; i++) {
      roll -= weights[i];

      if (roll <= 0) {
        selected = i;
        break;
      }
    }

    picked.push(remaining.splice(selected, 1)[0]);
  }

  return picked;
}

function pickDiverseProducts(rawRows, limit) {
  const normalized = rawRows.map(normalizeProduct);

  const { unique, duplicates } = dedupeSimilarProducts(normalized);

  const base = unique.length >= limit ? unique : [...unique, ...duplicates];

  const withImages = base.filter((product) => product.image);
  const withoutImages = base.filter((product) => !product.image);

  const picked = weightedSample(
    withImages,
    Math.min(limit, withImages.length),
    productWeight
  );

  if (picked.length < limit) {
    const selectedIds = new Set(picked.map((product) => String(product.id)));

    const remaining = withoutImages.filter(
      (product) => !selectedIds.has(String(product.id))
    );

    picked.push(
      ...weightedSample(remaining, limit - picked.length, productWeight)
    );
  }

  if (picked.length < limit) {
    const remaining = base.filter((product) => !picked.includes(product));

    picked.push(...shuffle(remaining).slice(0, limit - picked.length));
  }

  return picked.slice(0, limit);
}

/* ============================================================
   DATABASE PRODUCT QUERIES
============================================================ */

const BASE_CONDITIONS = [
  ...new Set([
    "p.deleted_at IS NULL",
    "p.status != 'deleted'",
    ...PUBLIC_CONDITIONS,
  ]),
];

const BASE_WHERE = BASE_CONDITIONS.join(" AND ");

export async function fetchMarketTopProducts(limit = CFG.MAIN_PRODUCTS) {
  const safeLimit = boundedInt(limit, CFG.MAIN_PRODUCTS, 1, 100);

  const { rows } = await pool.query(
    `${FULL_PRODUCT_SELECT}
     WHERE ${BASE_WHERE}
     ORDER BY
       p.is_sponsored DESC NULLS LAST,
       p.is_featured DESC NULLS LAST,
       p.is_trending DESC NULLS LAST,
       p.sold_count DESC NULLS LAST,
       p.created_at DESC
     LIMIT $1`,
    [Math.max(safeLimit * 10, 60)]
  );

  return pickDiverseProducts(rows, safeLimit);
}

export async function fetchMarketCategorySections(
  perCategory = CFG.CATEGORY_PRODUCTS,
  maxCategories = CFG.MAX_CATEGORIES
) {
  const safePerCategory = boundedInt(perCategory, CFG.CATEGORY_PRODUCTS, 1, 20);

  const safeMaxCategories = boundedInt(maxCategories, CFG.MAX_CATEGORIES, 1, 10);

  const { rows: categoryRows } = await pool.query(
    `SELECT
       TRIM(p.category) AS category,
       COUNT(*) AS product_count
     FROM market.products p
     WHERE ${BASE_WHERE}
       AND p.category IS NOT NULL
       AND TRIM(p.category) != ''
       AND p.category !~*
         '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     GROUP BY TRIM(p.category)
     HAVING COUNT(*) >= $1
     ORDER BY
       SUM(COALESCE(p.sold_count, 0)) DESC,
       COUNT(*) DESC
     LIMIT 6`,
    [safePerCategory]
  );

  if (!categoryRows.length) return [];

  const selectedCategories = shuffle(categoryRows).slice(0, safeMaxCategories);

  const sections = await Promise.all(
    selectedCategories.map(async ({ category }) => {
      const { rows } = await pool.query(
        `${FULL_PRODUCT_SELECT}
         WHERE ${BASE_WHERE}
           AND LOWER(TRIM(p.category)) = LOWER($1)
         ORDER BY
           p.is_featured DESC NULLS LAST,
           p.sold_count DESC NULLS LAST,
           p.created_at DESC
         LIMIT $2`,
        [category, safePerCategory * 4]
      );

      return {
        category,
        products: pickDiverseProducts(rows, safePerCategory),
      };
    })
  );

  return sections.filter((section) => section.products.length >= 2);
}

async function loadSections() {
  try {
    return await fetchMarketCategorySections();
  } catch (error) {
    console.warn(
      "[market-newsletter] Category sections skipped:",
      error?.message
    );

    return [];
  }
}

/* ============================================================
   NEWSLETTER CONTENT
============================================================ */

function prepareContent(products = [], sections = []) {
  const main = (Array.isArray(products) ? products : [])
    .filter(Boolean)
    .slice(0, CFG.MAIN_PRODUCTS)
    .map(normalizeProduct);

  const groups = (Array.isArray(sections) ? sections : [])
    .filter((section) => Array.isArray(section?.products))
    .map((section) => ({
      category: cleanText(section.category || "Featured", 100),
      products: section.products.filter(Boolean).map(normalizeProduct),
    }))
    .filter((section) => section.products.length > 0)
    .slice(0, CFG.MAX_CATEGORIES);

  const all = [...main, ...groups.flatMap((section) => section.products)];

  // Gmail needs unique image URLs.
  const promoItems = [];
  const seenImages = new Set();

  for (const product of all) {
    if (promoItems.length >= CFG.PROMO_IMAGES) break;

    if (!product.gmailImage) continue;

    if (seenImages.has(product.gmailImage)) continue;

    seenImages.add(product.gmailImage);
    promoItems.push(product);
  }

  return {
    products: main,
    sections: groups,
    all,
    promoItems,

    topDiscount: all.reduce(
      (maximum, product) => Math.max(maximum, product.discountPercent),
      0
    ),
  };
}

/* ============================================================
   GMAIL PROMOTIONS ANNOTATIONS
============================================================ */

function safeJsonForHtml(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildGmailAnnotationsScript(content) {
  const annotations = [];

  const logo = webUrl(LOGO_URL);

  if (logo?.startsWith("https://")) {
    annotations.push({
      "@context": "http://schema.org/",
      "@type": "Organization",
      name: BRAND,
      logo,
    });
  }

  // Percentage discount annotation.
  if (content.topDiscount > 0) {
    annotations.push({
      "@context": "http://schema.org/",
      "@type": "DiscountOffer",
      description: `Up to ${content.topDiscount}% off`,
      merchantHomepageUrl: FRONTEND_URL,
    });
  }

  // Product carousel.
  // Gmail requires at least two unique compatible images.
  const products = content.promoItems
    .filter(
      (product) =>
        product.gmailImage &&
        product.id &&
        isAllowedImageUrl(product.gmailImage)
    )
    .slice(0, 10);

  if (products.length >= 2) {
    const everyProductHasPrice = products.every(
      (product) => product.price !== null
    );

    products.forEach((product, index) => {
      const card = {
        "@context": "http://schema.org/",
        "@type": "PromotionCard",
        image: product.gmailImage,
        url: productUrl(product),
        position: index + 1,
      };

      // Gmail carousel price properties must be consistent.
      if (everyProductHasPrice) {
        const originalPrice = product.originalPrice || product.price;

        card.price = originalPrice;
        card.priceCurrency = "NGN";

        if (
          product.originalPrice &&
          product.discountAmount > 0 &&
          product.discountAmount <= originalPrice
        ) {
          card.discountValue = product.discountAmount;
        }
      }

      // Add a headline to every card, not just some cards.
      card.headline = product.title.slice(0, 50);

      annotations.push(card);
    });
  }

  if (!annotations.length) return "";

  return `
    <script type="application/ld+json">
      ${safeJsonForHtml(annotations)}
    </script>
  `;
}

/* ============================================================
   SUBJECT AND PREHEADER
============================================================ */

function buildPreheader(content) {
  const names = content.products
    .slice(0, 3)
    .map((product) => product.title)
    .join(" • ");

  const offer =
    content.topDiscount > 0
      ? `Up to ${content.topDiscount}% off: `
      : "Fresh picks: ";

  return cleanText(`${offer}${names}`, 160);
}

function buildSubject(name, topDiscount = 0) {
  const firstName = getFirstName(name) || "Hey";

  return topDiscount > 0
    ? `${firstName}, fresh market deals just dropped — up to ${topDiscount}% off`
    : `${firstName}, fresh market deals just dropped on ${BRAND}`;
}

/* ============================================================
   HTML PRODUCT CARDS
============================================================ */

function pinBody(
  product,
  { width = 260, radius = 14, titleSize = 13, priceSize = 15 } = {}
) {
  if (!product) return "";

  const originalPrice =
    product.originalPrice !== null
      ? `
        <span style="
          margin-left:6px;
          font-size:12px;
          color:#9ca3af;
          text-decoration:line-through;
        ">
          ${formatPrice(product.originalPrice)}
        </span>
      `
      : "";

  const discountBadge =
    product.discountPercent > 0
      ? `
        <span style="
          display:inline-block;
          margin-left:6px;
          padding:3px 7px;
          background:#dcfce7;
          border-radius:999px;
          color:#15803d;
          font-size:10px;
          font-weight:800;
          white-space:nowrap;
        ">
          ${product.discountPercent}% OFF
        </span>
      `
      : "";

  const savings =
    product.discountAmount > 0
      ? `
        <div style="
          margin-top:3px;
          font-size:11px;
          font-weight:700;
          color:#15803d;
        ">
          You save ${formatPrice(product.discountAmount)}
        </div>
      `
      : "";

  const image = product.image || `${FRONTEND_URL}/placeholder.png`;

  return `
    <a
      href="${escHtml(productUrl(product))}"
      style="display:block;text-decoration:none;color:#111827;"
    >
      <img
        src="${escHtml(image)}"
        alt="${escHtml(product.title)}"
        width="${width}"
        border="0"
        style="
          display:block;
          width:100%;
          max-width:${width}px;
          height:auto;
          border-radius:${radius}px;
          background:#f3f4f6;
        "
      />

      <div style="padding:8px 4px 0;">
        <div style="
          margin-bottom:4px;
          font-size:${titleSize}px;
          font-weight:700;
          color:#111827;
          line-height:1.35;
        ">
          ${escHtml(product.title)}
        </div>

        <div style="line-height:1.5;">
          <span style="
            font-size:${priceSize}px;
            font-weight:900;
            color:#111827;
          ">
            ${formatPrice(product.price)}
          </span>

          ${originalPrice}
          ${discountBadge}
        </div>

        ${savings}

        <div style="
          margin-top:4px;
          font-size:11px;
          color:#6b7280;
        ">
          ${escHtml(product.category)}
        </div>
      </div>
    </a>
  `;
}

function pinCard(product) {
  return `
    <td
      width="50%"
      valign="top"
      style="width:50%;padding:6px;"
    >
      ${pinBody(product, {
        width: 260,
        radius: 14,
        titleSize: 13,
        priceSize: 14,
      })}
    </td>
  `;
}

function pinGrid(products = []) {
  let rows = "";

  for (let index = 0; index < products.length; index += 2) {
    rows += `
      <tr>
        ${pinCard(products[index])}
        ${
          products[index + 1]
            ? pinCard(products[index + 1])
            : "<td width='50%'></td>"
        }
      </tr>
    `;
  }

  return `
    <table
      role="presentation"
      width="100%"
      cellpadding="0"
      cellspacing="0"
      border="0"
      style="table-layout:fixed;"
    >
      ${rows}
    </table>
  `;
}

/* ============================================================
   CATEGORY SECTION
============================================================ */

function categoryBlock(section) {
  const url = `${FRONTEND_URL}/browse?category=${encodeURIComponent(
    section.category
  )}`;

  return `
    <tr>
      <td style="padding:22px 20px 4px;">
        <table
          role="presentation"
          width="100%"
          cellpadding="0"
          cellspacing="0"
          border="0"
        >
          <tr>
            <td style="
              font-size:17px;
              font-weight:900;
              color:#111827;
            ">
              Trending in ${escHtml(section.category)}
            </td>

            <td align="right">
              <a
                href="${escHtml(url)}"
                style="
                  font-size:12px;
                  font-weight:700;
                  color:#FF5C00;
                  text-decoration:none;
                "
              >
                See all →
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <tr>
      <td style="padding:4px 14px 0;">
        ${pinGrid(section.products)}
      </td>
    </tr>
  `;
}

/* ============================================================
   COMPLETE HTML EMAIL
============================================================ */

function renderNewsletterHtml(subscriber, content) {
  const firstName = escHtml(getFirstName(subscriber?.name) || "there");

  const brand = escHtml(BRAND);

  const browseUrl = `${FRONTEND_URL}/browse`;

  const [hero, ...rest] = content.products;

  const intro =
    content.topDiscount > 0
      ? `
        Discover trending products and deals from ${brand}.
        Enjoy savings of up to
        <strong style="color:#15803d;">
          ${content.topDiscount}% off
        </strong>
        on selected products.
      `
      : `
        Discover trending products and great deals from ${brand}.
        Find something you love today.
      `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />

  <meta
    name="viewport"
    content="width=device-width, initial-scale=1.0"
  />

  <meta
    name="x-apple-disable-message-reformatting"
  />

  <title>
    ${firstName}, fresh market deals on ${brand}
  </title>

  ${buildGmailAnnotationsScript(content)}
</head>

<body style="
  margin:0;
  padding:0;
  background:#f4f4f5;
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;
">

  <div style="
    display:none!important;
    font-size:1px;
    line-height:1px;
    max-height:0;
    max-width:0;
    opacity:0;
    overflow:hidden;
    mso-hide:all;
  ">
    ${escHtml(buildPreheader(content))}
  </div>

  <table
    role="presentation"
    width="100%"
    cellpadding="0"
    cellspacing="0"
    border="0"
    style="background:#f4f4f5;padding:20px 0;"
  >
    <tr>
      <td align="center">

        <table
          role="presentation"
          width="600"
          cellpadding="0"
          cellspacing="0"
          border="0"
          style="
            width:100%;
            max-width:600px;
            background:#ffffff;
            border-radius:16px;
            overflow:hidden;
          "
        >

          <!-- BRAND HEADER -->
          <tr>
            <td style="
              padding:18px 20px;
              border-bottom:1px solid #f0f0f0;
            ">
              ${
                LOGO_URL
                  ? `
                    <img
                      src="${escHtml(webUrl(LOGO_URL) || "")}"
                      alt="${brand}"
                      width="130"
                      style="display:block;max-width:130px;height:auto;"
                    />
                  `
                  : `
                    <div style="
                      font-size:24px;
                      font-weight:900;
                      color:#FF5C00;
                    ">
                      ${brand}
                    </div>
                  `
              }
              <div style="
                margin-top:4px;
                font-size:11px;
                color:#6b7280;
              ">
                Nigeria's Neighbourhood Marketplace
              </div>
            </td>
          </tr>

          <!-- INTRODUCTION -->
          <tr>
            <td style="padding:24px 20px 6px;">
              <h1 style="
                margin:0;
                font-size:26px;
                font-weight:900;
                color:#141210;
                line-height:1.2;
              ">
                ${firstName}, fresh picks for you!
              </h1>

              <p style="
                margin:10px 0 0;
                font-size:14px;
                color:#6b7280;
                line-height:1.6;
              ">
                ${intro}
              </p>
            </td>
          </tr>

          <!-- HERO PRODUCT -->
          ${
            hero
              ? `
                <tr>
                  <td style="padding:16px 20px 4px;">
                    ${pinBody(hero, {
                      width: 560,
                      radius: 16,
                      titleSize: 16,
                      priceSize: 19,
                    })}
                  </td>
                </tr>
              `
              : ""
          }

          <!-- MAIN CTA -->
          <tr>
            <td align="center" style="padding:20px;">
              <a
                href="${escHtml(browseUrl)}"
                style="
                  display:inline-block;
                  background:#FF5C00;
                  color:#ffffff;
                  font-size:14px;
                  font-weight:800;
                  padding:14px 36px;
                  border-radius:999px;
                  text-decoration:none;
                "
              >
                Explore Loemart Market
              </a>
            </td>
          </tr>

          <!-- MORE PRODUCTS -->
          ${
            rest.length
              ? `
                <tr>
                  <td style="
                    padding:10px 20px 0;
                    font-size:18px;
                    font-weight:900;
                    color:#141210;
                  ">
                    More to explore
                  </td>
                </tr>

                <tr>
                  <td style="padding:4px 14px 0;">
                    ${pinGrid(rest.slice(0, 6))}
                  </td>
                </tr>
              `
              : ""
          }

          <!-- CATEGORY SECTIONS -->
          ${content.sections.map(categoryBlock).join("")}

          <!-- FOOTER -->
          <tr>
            <td style="
              padding:24px 20px;
              background:#fafafa;
              border-top:1px solid #f0f0f0;
              text-align:center;
              font-size:11px;
              color:#9ca3af;
              line-height:1.8;
            ">
              <p style="margin:0 0 8px;">
                You are receiving this because you subscribed
                to ${brand} notifications.
              </p>

              <p style="margin:0;">
                <a
                  href="${escHtml(subscriber?.unsubscribe_url || UNSUBSCRIBE_URL)}"
                  style="color:#6b7280;text-decoration:underline;"
                >
                  Unsubscribe
                </a>

                &nbsp;•&nbsp;

                <a
                  href="${escHtml(`${FRONTEND_URL}/privacy`)}"
                  style="color:#6b7280;text-decoration:underline;"
                >
                  Privacy Policy
                </a>

                &nbsp;•&nbsp;

                <a
                  href="${escHtml(browseUrl)}"
                  style="color:#6b7280;text-decoration:underline;"
                >
                  Marketplace
                </a>
              </p>

              <p style="margin:8px 0 0;">
                © ${new Date().getFullYear()} ${brand}.
                All rights reserved.
              </p>

              <p style="margin:8px 0 0;">
                ${escHtml(SUPPORT)}
              </p>
            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>

</body>
</html>`;
}

/**
 * Public HTML builder used by the admin preview endpoint.
 *
 * @param {Object} subscriber  e.g. { name: "there" }
 * @param {Array}  products    Main products (raw or already normalized)
 * @param {Array}  sections    Category sections [{ category, products }]
 * @returns {string} Complete newsletter HTML
 */
export function buildMarketNewsletterHtml(
  subscriber = {},
  products = [],
  sections = []
) {
  const content = prepareContent(products, sections);

  return renderNewsletterHtml(subscriber, content);
}

/* ============================================================
   PLAIN TEXT EMAIL
============================================================ */

function renderNewsletterText(subscriber, content) {
  const firstName = getFirstName(subscriber?.name) || "there";

  const lines = content.products.map((product) => {
    let line = `- ${product.title} — ${formatPrice(product.price)}`;

    if (product.discountPercent > 0) {
      line += ` (${product.discountPercent}% OFF)`;
    }

    if (product.originalPrice !== null) {
      line += ` | Was ${formatPrice(product.originalPrice)}`;
    }

    line += `\n  ${productUrl(product)}`;

    return line;
  });

  const categoryLines = content.sections.map((section) => {
    const products = section.products.map(
      (product) =>
        `- ${product.title}: ${formatPrice(product.price)}\n  ${productUrl(product)}`
    );

    return `\n${section.category}\n${products.join("\n")}`;
  });

  return `
${firstName}, fresh picks on ${BRAND}!

Discover trending products and deals from ${BRAND}.

${lines.join("\n")}

${categoryLines.join("\n")}

Explore all products:
${FRONTEND_URL}/browse

Unsubscribe:
${subscriber?.unsubscribe_url || UNSUBSCRIBE_URL}

${SUPPORT}
  `.trim();
}

/* ============================================================
   NEWSLETTER DATABASE SCHEMA
============================================================ */

export async function ensureMarketNewsletterSchema() {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ${LOGS_TABLE} (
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
     ON ${LOGS_TABLE} (sent_at DESC)`
  );
}

/* ============================================================
   SUBSCRIBER ELIGIBILITY
============================================================ */

const ELIGIBLE_USER = `
  u.newsletter_opted_in = TRUE
  AND u.email_verified = TRUE
  AND u.status NOT IN ('banned', 'deleted', 'flagged')
  AND u.email IS NOT NULL
  AND TRIM(u.email) != ''
  AND ${eligibleSql("u", "market_newsletter")}
`;

async function fetch4DaySubscribers(limit) {
  const { rows } = await pool.query(
    `SELECT
       u.id,
       u.email,
       u.name
     FROM ${USERS_TABLE} u
     WHERE ${ELIGIBLE_USER}
       AND NOT EXISTS (
         SELECT 1
         FROM ${LOGS_TABLE} nl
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
    `SELECT
       u.id,
       u.email,
       u.name
     FROM ${USERS_TABLE} u
     WHERE ${ELIGIBLE_USER}
       AND NOT EXISTS (
         SELECT 1
         FROM ${LOGS_TABLE} nl
         WHERE nl.user_id = u.id
           AND nl.week_key = $1
           AND nl.status = 'sent'
       )
     ORDER BY u.created_at DESC`,
    [weekKey]
  );

  return rows;
}

/* ============================================================
   SEND LOGGING
============================================================ */

async function logSend(userId, weekKey, status, errorMessage = null) {
  try {
    await pool.query(
      `INSERT INTO ${LOGS_TABLE}
        (user_id, week_key, status, error_message, sent_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (user_id, week_key)
       DO UPDATE SET
         status = EXCLUDED.status,
         error_message = EXCLUDED.error_message,
         sent_at = NOW()`,
      [
        userId,
        weekKey,
        status,
        errorMessage ? String(errorMessage).slice(0, 2000) : null,
      ]
    );
  } catch (error) {
    console.warn("[market-newsletter] Log failed:", error?.message);
  }
}

/* ============================================================
   RESEND CLIENT
============================================================ */

let resendClient = null;

function getClient() {
  if (resendClient) return resendClient;

  if (!process.env.RESEND_API_KEY) {
    return null;
  }

  resendClient = new Resend(process.env.RESEND_API_KEY);

  return resendClient;
}

/* ============================================================
   EMAIL DELIVERY AND RETRIES
============================================================ */

async function sendEmail(resend, { to, subject, html, text, headers }) {
  if (!isEmail(to)) {
    return {
      ok: false,
      error: "Invalid recipient email",
    };
  }

  const payload = {
    from: FROM_ADDRESS,
    to: [to.trim()],
    replyTo: SUPPORT,
    subject,
    html,
    text,

    headers: headers ?? {
      "List-Unsubscribe": `<${UNSUBSCRIBE_URL}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      Precedence: "bulk",
    },
  };

  let lastError;

  for (let attempt = 0; attempt <= CFG.MAX_RETRIES; attempt++) {
    try {
      const { data, error } = await resend.emails.send(payload);

      if (error) {
        throw new Error(error.message);
      }

      return {
        ok: true,
        id: data?.id,
      };
    } catch (error) {
      lastError = error?.message || "Send failed";

      console.warn(
        `[market-newsletter] Attempt ${attempt + 1} failed:`,
        lastError
      );

      if (attempt < CFG.MAX_RETRIES) {
        await sleep(CFG.RETRY_DELAY_MS * 2 ** attempt);
      }
    }
  }

  return {
    ok: false,
    error: lastError,
  };
}

/* ============================================================
   NEWSLETTER DISPATCH
============================================================ */

export async function sendMarketNewsletter({ weekly = false } = {}) {
  const startedAt = Date.now();

  const weekKey = weekly
    ? getWeekKey()
    : `DEAL-${startedAt}-${randomUUID().slice(0, 8)}`;

  const summary = (extra = {}) => ({
    total: 0,
    sent: 0,
    failed: 0,
    ...extra,

    duration_seconds: ((Date.now() - startedAt) / 1000).toFixed(1),
  });

  const resend = CFG.DRY_RUN ? null : getClient();

  if (!CFG.DRY_RUN && !resend) {
    return summary({
      error: "RESEND_API_KEY not configured",
    });
  }

  await ensureMarketNewsletterSchema();

  const subscribers = weekly
    ? await fetchWeeklySubscribers(weekKey)
    : await fetch4DaySubscribers(CFG.BATCH_SIZE);

  const total = subscribers.length;

  if (!total) {
    return summary({
      message: "No subscribers due for dispatch",
    });
  }

  const products = await fetchMarketTopProducts();

  if (products.length < MIN_NEWSLETTER_PRODUCTS) {
    return summary({
      error: "Not enough active products",
    });
  }

  const sections = await loadSections();

  const content = prepareContent(products, sections);

  const gmailCards = content.promoItems.length;

  if (CFG.DRY_RUN) {
    const result = summary({
      total,
      dryRun: true,
      categories: sections.map((section) => section.category),
      products: content.products.map((product) => product.title),
      gmailCompatibleImages: gmailCards,
      imageTransformationConfigured: Boolean(IMAGE_TRANSFORM_TEMPLATE),
      topDiscount: content.topDiscount,
    });

    console.log("[market-newsletter] Dry run:", result);

    return result;
  }

  let sent = 0;
  let failed = 0;

  for (const [index, subscriber] of subscribers.entries()) {
    subscriber.unsubscribe_url = unsubscribeUrl(subscriber.id, "market_newsletter");

    const result = await sendEmail(resend, {
      to: subscriber.email,

      subject: buildSubject(subscriber.name, content.topDiscount),

      html: renderNewsletterHtml(subscriber, content),

      text: renderNewsletterText(subscriber, content),

      headers: unsubscribeHeaders(subscriber.id, "market_newsletter"),
    });

    if (result.ok) {
      sent++;
    } else {
      failed++;
    }

    await logSend(
      subscriber.id,
      weekKey,
      result.ok ? "sent" : "failed",
      result.error ?? null
    );

    if (index + 1 < subscribers.length) {
      const isBatchEnd = (index + 1) % CFG.BATCH_SIZE === 0;

      await sleep(isBatchEnd ? CFG.BATCH_DELAY_MS : CFG.SEND_GAP_MS);
    }
  }

  const result = summary({
    total,
    sent,
    failed,
    categories: sections.map((section) => section.category),
    gmailCompatibleImages: gmailCards,
    topDiscount: content.topDiscount,
  });

  console.log("[market-newsletter] Dispatch complete:", result);

  return result;
}

/* ============================================================
   PUBLIC DISPATCH FUNCTIONS
============================================================ */

export const sendWeeklyMarketNewsletter = () =>
  sendMarketNewsletter({ weekly: true });

export const send4DayMarketNewsletter = () =>
  sendMarketNewsletter({ weekly: false });

/* ============================================================
   TEST NEWSLETTER
============================================================ */

// No default address: a missing email is rejected by the isEmail check.
export async function sendTestMarketNewsletter(targetEmail) {
  const resend = getClient();

  if (!resend) {
    return {
      success: false,
      error: "RESEND_API_KEY is not configured",
    };
  }

  if (!isEmail(targetEmail)) {
    return {
      success: false,
      error: "Invalid test email address",
    };
  }

  const products = await fetchMarketTopProducts();

  if (products.length < MIN_NEWSLETTER_PRODUCTS) {
    return {
      success: false,
      error: "Not enough active products",
    };
  }

  const sections = await loadSections();

  const content = prepareContent(products, sections);

  const subscriber = {
    name: "Test User",
    email: targetEmail,
  };

  const result = await sendEmail(resend, {
    to: targetEmail,

    subject: `${buildSubject(subscriber.name, content.topDiscount)} [TEST]`,

    html: renderNewsletterHtml(subscriber, content),

    text: renderNewsletterText(subscriber, content),
  });

  if (!result.ok) {
    return {
      success: false,
      error: result.error,
    };
  }

  return {
    success: true,
    targetEmail,
    categories: sections.map((section) => section.category),
    productsPicked: content.products.map((product) => product.title),
    topDiscount: content.topDiscount,
    gmailCompatibleImages: content.promoItems.length,
    imageTransformationConfigured: Boolean(IMAGE_TRANSFORM_TEMPLATE),
    resendId: result.id,
  };
}
