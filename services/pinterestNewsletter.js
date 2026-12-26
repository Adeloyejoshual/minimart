// ════════════════════════════════════════════════════════════
// FILE: services/pinterestNewsletter.js
// ════════════════════════════════════════════════════════════
//
// Pinterest-style newsletter, powered by Resend.
// Products use FULL_PRODUCT_SELECT and PUBLIC_CONDITIONS
// synced with routes/market/getproducts.js.
//
// Exports:
//   sendPinterestNewsletter({ weekly })   main dispatch
//   sendWeeklyNewsletter()                cron alias
//   send4DayDealNewsletter()              cron alias
//   sendTestPinterestNewsletter(email)    test to one inbox
//   buildPinterestEmailHtml()             template only (preview)
// ════════════════════════════════════════════════════════════

import { Resend } from "resend";
import { eligibleSql, unsubscribeUrl, unsubscribeHeaders } from "./emailPreferences.js";
import {
  pool,
  FULL_PRODUCT_SELECT,
  PUBLIC_CONDITIONS,
} from "../routes/market/helpers.js";

/* ─── Config ─────────────────────────────────────────────── */
const toInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

const FROM_ADDRESS = process.env.EMAIL_FROM || "Loemart <no-reply@loemart.com>";
const BRAND = process.env.EMAIL_BRAND || "Loemart";
const SUPPORT = process.env.EMAIL_SUPPORT || "support@loemart.com";
const FRONTEND_URL = (process.env.FRONTEND_URL || "https://loemart.com").replace(/\/$/, "");
const PLACEHOLDER = `${FRONTEND_URL}/placeholder.png`;

const CFG = Object.freeze({
  BATCH_SIZE: toInt(process.env.NL_BATCH_SIZE, 50) || 50,
  BATCH_DELAY_MS: toInt(process.env.NL_BATCH_DELAY_MS, 1200),
  SEND_GAP_MS: toInt(process.env.NL_SEND_GAP_MS, 600),
  MAX_RETRIES: 2,
  RETRY_DELAY_MS: 800,
  DRY_RUN: process.env.NL_DRY_RUN === "true" || process.env.NODE_ENV !== "production",
  UNSUBSCRIBE_URL: `${FRONTEND_URL}/unsubscribe`,
  USERS_TABLE: "public.users",
  LOGS_TABLE: "public.newsletter_logs",
});

/* ─── Resend client (lazy singleton) ─────────────────────── */
let resendClient = null;

function getClient() {
  if (resendClient) return resendClient;
  if (!process.env.RESEND_API_KEY) {
    console.warn("[pinterest-newsletter] RESEND_API_KEY not set");
    return null;
  }
  resendClient = new Resend(process.env.RESEND_API_KEY);
  return resendClient;
}

/* ─── Helpers ────────────────────────────────────────────── */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const priceFormatter = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
});
const formatPrice = (n) => priceFormatter.format(Number(n ?? 0));

const escHtml = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const getFirstName = (name) => String(name ?? "").trim().split(/\s+/)[0];

const productUrl = (p) =>
  `${FRONTEND_URL}/products/${encodeURIComponent(p.slug || p.id)}`;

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

/** Accepts arrays, JSON-encoded arrays, or PostgreSQL text arrays. */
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
        return value
          .slice(1, -1)
          .split(",")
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
  if (/^https?:\/\//i.test(src)) return src;
  return `${FRONTEND_URL}/${String(src).replace(/^\/+/, "")}`;
}

function normalizeProduct(p) {
  return {
    id: p.id,
    title: p.name || p.title || "Untitled product",
    price: Number(p.price || 0),
    slug: p.slug || String(p.id),
    category: (p.category || "Featured").trim(),
    image: extractImage(p),
    isPriority: Boolean(p.is_sponsored || p.is_featured),
  };
}

/* ─── Database: Product Queries (Synced with getproducts.js) ─ */
const BASE_CONDITIONS = [
  "p.deleted_at IS NULL",
  "p.status != 'deleted'",
  ...(Array.isArray(PUBLIC_CONDITIONS) ? PUBLIC_CONDITIONS : []),
];
const BASE_WHERE = BASE_CONDITIONS.join(" AND ");

// Fallback in case FULL_PRODUCT_SELECT is overridden or undefined
const PRODUCT_QUERY_BASE =
  FULL_PRODUCT_SELECT ||
  `SELECT p.id, p.name, p.price, p.slug, p.category,
          p.image_url, p.main_image, p.thumbnail_url, p.images, p.variants,
          p.is_featured, p.is_sponsored, p.is_trending, p.sold_count, p.view_count,
          p.created_at
   FROM market.products p`;

/** Fetch sponsored, featured, trending, and top-selling products */
async function fetchTopProducts(limit = 7) {
  const { rows } = await pool.query(
    `${PRODUCT_QUERY_BASE}
     WHERE ${BASE_WHERE}
     ORDER BY p.is_sponsored DESC NULLS LAST,
              p.is_featured  DESC NULLS LAST,
              p.is_trending  DESC NULLS LAST,
              p.sold_count   DESC NULLS LAST,
              p.view_count   DESC NULLS LAST,
              p.created_at   DESC
     LIMIT $1`,
    [Math.max(limit * 3, 30)]
  );

  const products = rows.map(normalizeProduct);
  const priority = products.filter((p) => p.isPriority);
  const others = products.filter((p) => !p.isPriority);
  return [...priority, ...shuffle(others)].slice(0, limit);
}

/** Fetch top-selling categories and their leading products */
async function fetchCategorySections(perCategory = 4, maxCategories = 2) {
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
        `${PRODUCT_QUERY_BASE}
         WHERE ${BASE_WHERE}
           AND LOWER(TRIM(p.category)) = LOWER($1)
         ORDER BY p.is_featured DESC NULLS LAST,
                  p.sold_count  DESC NULLS LAST,
                  p.created_at  DESC
         LIMIT $2`,
        [category, perCategory]
      );
      return { category, products: result.rows.map(normalizeProduct) };
    })
  );

  return sections.filter((s) => s.products.length);
}

/* ─── Database: subscribers and logs ─────────────────────── */
const ELIGIBLE_USER = `
  u.newsletter_opted_in = TRUE
  AND u.email_verified = TRUE
  AND u.status NOT IN ('banned', 'deleted', 'flagged')`;

/** Opted-in users with no send in the last 4 days */
async function fetchSubscribers(limit) {
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name
     FROM ${CFG.USERS_TABLE} u
     WHERE ${ELIGIBLE_USER}
       AND ${eligibleSql("u", "deals")}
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

/** Opted-in users not yet sent this week's digest */
async function fetchWeeklySubscribers(weekKey) {
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name
     FROM ${CFG.USERS_TABLE} u
     WHERE ${ELIGIBLE_USER}
       AND ${eligibleSql("u", "weekly_digest")}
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
    console.warn(`[pinterest-newsletter] log write failed user=${userId}:`, err.message);
  }
}

/* ─── Template (tables + inline styles only) ─────────────── */
function pinBody(p, { height, radius, titleSize, priceSize }) {
  return `
    <a href="${productUrl(p)}" style="text-decoration:none;display:block;">
      <img src="${escHtml(p.image)}" alt="${escHtml(p.title)}" width="100%" height="${height}"
           style="display:block;width:100%;height:${height}px;object-fit:cover;border-radius:${radius}px;background:#f3f4f6;" />
      <div style="padding:8px 4px 0;">
        <p style="margin:0 0 4px;font-size:${titleSize}px;font-weight:700;color:#111827;line-height:1.35;">${escHtml(p.title)}</p>
        <span style="font-size:${priceSize}px;font-weight:900;color:#111827;">${formatPrice(p.price)}</span>
        <span style="font-size:11px;color:#6b7280;"> &nbsp;•&nbsp; ${escHtml(p.category)}</span>
      </div>
    </a>`;
}

const pinCard = (p) =>
  `<td width="50%" style="padding:6px;vertical-align:top;">${
    p ? pinBody(p, { height: 220, radius: 14, titleSize: 13, priceSize: 14 }) : ""
  }</td>`;

function pinGrid(products) {
  let rows = "";
  for (let i = 0; i < products.length; i += 2) {
    rows += `<tr>${pinCard(products[i])}${pinCard(products[i + 1])}</tr>`;
  }
  return `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;">${rows}</table>`;
}

function categoryBlock({ category, products }) {
  const url = `${FRONTEND_URL}/browse?category=${encodeURIComponent(category)}`;
  return `
  <tr><td style="padding:22px 20px 4px;">
    <table width="100%"><tr>
      <td style="font-size:17px;font-weight:900;color:#111827;">Trending in ${escHtml(category)}</td>
      <td align="right"><a href="${url}" style="font-size:12px;font-weight:700;color:#16a34a;text-decoration:none;">See all →</a></td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:4px 14px 0;">${pinGrid(products)}</td></tr>`;
}

export function buildPinterestEmailHtml(subscriber, products, sections = []) {
  const firstName = escHtml(getFirstName(subscriber.name) || "there");
  const brand = escHtml(BRAND);
  const [hero, ...rest] = products;
  const browseUrl = `${FRONTEND_URL}/browse`;
  const linkStyle = "color:#6b7280;text-decoration:underline;";

  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>${firstName}, it's your moment on ${brand}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f5;padding:20px 0;">
<tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;">

  <tr><td style="padding:16px 20px;border-bottom:1px solid #f0f0f0;font-size:22px;font-weight:900;color:#16a34a;">${brand}</td></tr>

  <tr><td style="padding:24px 20px 6px;">
    <h1 style="margin:0;font-size:26px;font-weight:900;color:#111827;line-height:1.2;">${firstName}, it's your moment ✨</h1>
    <p style="margin:8px 0 0;font-size:14px;color:#6b7280;line-height:1.5;">Fresh ideas and deals from ${brand}.</p>
  </td></tr>

  ${hero ? `<tr><td style="padding:16px 20px 4px;">${pinBody(hero, { height: 320, radius: 16, titleSize: 16, priceSize: 18 })}</td></tr>` : ""}

  <tr><td align="center" style="padding:18px 20px 6px;">
    <a href="${browseUrl}" style="display:inline-block;background:#111827;color:#ffffff;font-size:14px;font-weight:800;padding:13px 36px;border-radius:999px;text-decoration:none;">Explore deals</a>
  </td></tr>

  ${rest.length ? `
  <tr><td style="padding:10px 20px 0;font-size:17px;font-weight:900;color:#111827;">More to explore</td></tr>
  <tr><td style="padding:4px 14px 0;">${pinGrid(rest.slice(0, 6))}</td></tr>` : ""}

  ${sections.map(categoryBlock).join("")}

  <tr><td style="padding:24px 20px;background:#fafafa;border-top:1px solid #f0f0f0;text-align:center;font-size:11px;color:#9ca3af;line-height:1.6;">
    <p style="margin:0 0 8px;">You're receiving this because you subscribed to ${brand} emails.</p>
    <p style="margin:0;">
      <a href="${subscriber?.unsubscribe_url || CFG.UNSUBSCRIBE_URL}" style="${linkStyle}">Unsubscribe</a> &nbsp;•&nbsp;
      <a href="${FRONTEND_URL}/privacy" style="${linkStyle}">Privacy Policy</a> &nbsp;•&nbsp;
      <a href="${browseUrl}" style="${linkStyle}">Browse</a>
    </p>
    <p style="margin:8px 0 0;">© ${new Date().getFullYear()} ${brand}. All rights reserved.</p>
  </td></tr>

</table>
</td></tr>
</table>
</body></html>`;
}

/* ─── Sending ────────────────────────────────────────────── */
const buildSubject = (name) =>
  `${getFirstName(name) || "Hey"}, it's your moment on ${BRAND} ✨`;

async function sendEmail(resend, { to, subject, html, headers }) {
  let lastError;
  for (let attempt = 1; attempt <= CFG.MAX_RETRIES + 1; attempt++) {
    try {
      const { data, error } = await resend.emails.send({
        from: FROM_ADDRESS,
        to: [to],
        replyTo: SUPPORT,
        subject,
        html,
        headers: headers ?? { "List-Unsubscribe": `<${CFG.UNSUBSCRIBE_URL}>` },
      });
      if (error) throw new Error(error.message);
      return { ok: true, id: data?.id };
    } catch (err) {
      lastError = err.message;
      if (attempt <= CFG.MAX_RETRIES) await sleep(CFG.RETRY_DELAY_MS * attempt);
    }
  }
  return { ok: false, error: lastError || "Unknown error" };
}

const loadSections = () =>
  fetchCategorySections().catch((err) => {
    console.warn("[pinterest-newsletter] category sections skipped:", err.message);
    return [];
  });

export async function sendPinterestNewsletter({ weekly = false } = {}) {
  const startedAt = Date.now();
  const weekKey = weekly ? getWeekKey() : `PIN-${startedAt}`;
  const summary = (extra) => ({
    total: 0,
    sent: 0,
    failed: 0,
    ...extra,
    duration_seconds: ((Date.now() - startedAt) / 1000).toFixed(1),
  });

  const resend = getClient();
  if (!CFG.DRY_RUN && !resend) return summary({ error: "RESEND_API_KEY not set" });

  const subscribers = weekly
    ? await fetchWeeklySubscribers(weekKey)
    : await fetchSubscribers(CFG.BATCH_SIZE);
  if (!subscribers.length) return summary();

  const total = subscribers.length;
  const products = await fetchTopProducts(7);
  if (products.length < 3) return summary({ total, error: "Not enough products" });
  const sections = await loadSections();

  if (CFG.DRY_RUN) {
    console.log(`[pinterest-newsletter] Dry run: would email ${total} users`);
    return summary({ total, dryRun: true });
  }

  let sent = 0;
  let failed = 0;
  const category = weekly ? "weekly_digest" : "deals";

  for (const [index, subscriber] of subscribers.entries()) {
    subscriber.unsubscribe_url = unsubscribeUrl(subscriber.id, category);
    const result = await sendEmail(resend, {
      to: subscriber.email,
      subject: buildSubject(subscriber.name),
      html: buildPinterestEmailHtml(subscriber, products, sections),
      headers: unsubscribeHeaders(subscriber.id, category),
    });

    if (result.ok) sent++;
    else {
      failed++;
      console.error(`[pinterest-newsletter] Failed user=${subscriber.id}:`, result.error);
    }
    await logSend(subscriber.id, weekKey, result.ok ? "sent" : "failed", result.error ?? null);

    const endOfBatch = (index + 1) % CFG.BATCH_SIZE === 0;
    await sleep(endOfBatch ? CFG.BATCH_DELAY_MS : CFG.SEND_GAP_MS);
  }

  const result = summary({ total, sent, failed });
  console.log("[pinterest-newsletter] Finished:", result);
  return result;
}

export const sendWeeklyNewsletter = () => sendPinterestNewsletter({ weekly: true });
export const send4DayDealNewsletter = () => sendPinterestNewsletter();

export async function sendTestPinterestNewsletter(targetEmail = "adeloyejoshua2020@gmail.com") {
  const products = await fetchTopProducts(7);
  if (!products.length) return { success: false, error: "No active products in DB" };

  const subscriber = { name: "Adeloye", email: targetEmail };
  const sections = await loadSections();
  const html = buildPinterestEmailHtml(subscriber, products, sections);
  const resend = getClient();

  if (!resend) {
    return { success: false, error: "RESEND_API_KEY not set" };
  }

  // Live test send to target inbox
  const result = await sendEmail(resend, {
    to: targetEmail,
    subject: `${buildSubject(subscriber.name)} [TEST]`,
    html,
  });

  return result.ok
    ? { success: true, targetEmail, productsCount: products.length, resendId: result.id }
    : { success: false, error: result.error };
}