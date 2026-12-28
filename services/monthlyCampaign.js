/**
 * services/monthlyCampaign.js
 *
 * MONTHLY ROUNDUP  —  "Your {Month} on Loemart"
 * ────────────────────────────────────────────────────────────
 * Sent once a month (cron fires 09:00 on the 1st–3rd; days 2–3 only
 * pick up users not yet logged for that month, so a crash or a
 * Resend outage never loses a run).
 *
 * Each email contains:
 *   1. A personal block — sellers see their listings / views / chats /
 *      expiring items; buyers see orders & saved items; new users get a
 *      "get started" card.  (3 light queries per user.)
 *   2. "From the Loemart team" — an admin-written headline/message/CTA
 *      for that month (public.monthly_campaign_issues). Optional.
 *   3. Best of the month — top Market products.
 *   4. Most-viewed Loemart listings.
 *   5. Community numbers for the month.
 *
 * Respects the `monthly_roundup` unsubscribe category and carries
 * per-user List-Unsubscribe headers.
 *
 * Env:
 *   MC_DRY_RUN=true            log instead of sending (default outside production)
 *   MC_BATCH_SIZE / MC_SEND_GAP_MS / MC_BATCH_DELAY_MS / MC_MAX_PER_RUN
 */

import { Resend } from "resend";
import { pool } from "../config/db.js";
import {
  eligibleSql,
  unsubscribeUrl,
  preferencesUrl,
  unsubscribeHeaders,
} from "./emailPreferences.js";

/* ─────────────────────────────────────────────────────────────
   CONFIG
───────────────────────────────────────────────────────────── */
const toInt = (v, d) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };

const FRONTEND_URL = (process.env.FRONTEND_URL || "https://loemart.com").replace(/\/$/, "");
const FROM_ADDRESS = process.env.EMAIL_FROM  || "Loemart <no-reply@loemart.com>";
const BRAND        = process.env.EMAIL_BRAND || "Loemart";
const SUPPORT      = process.env.SUPPORT_EMAIL || "support@loemart.com";
const PLACEHOLDER  = `${FRONTEND_URL}/placeholder-product.png`;

export const CATEGORY = "monthly_roundup";

const CFG = Object.freeze({
  BATCH_SIZE    : toInt(process.env.MC_BATCH_SIZE, 50) || 50,
  BATCH_DELAY_MS: toInt(process.env.MC_BATCH_DELAY_MS, 1500),
  SEND_GAP_MS   : toInt(process.env.MC_SEND_GAP_MS, 600),
  MAX_PER_RUN   : toInt(process.env.MC_MAX_PER_RUN, 5000),
  MAX_RETRIES   : 2,
  RETRY_DELAY_MS: 800,
  DRY_RUN       : process.env.MC_DRY_RUN === "true" || process.env.NODE_ENV !== "production",
  LOGS_TABLE    : "public.monthly_campaign_logs",
  ISSUES_TABLE  : "public.monthly_campaign_issues",
});

const COLOR = {
  orange: "#FF5C00", ink: "#111827", ink2: "#374151", muted: "#6b7280",
  faint: "#9ca3af", border: "#eceae6", bg: "#f6f5f2", card: "#ffffff", soft: "#fff4ee",
  green: "#15803d", greenBg: "#ecfdf5",
};

/* ─────────────────────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────────────────────── */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const firstName = (n) => String(n ?? "").trim().split(/\s+/)[0] || "";
const naira = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 });
const money = (n) => naira.format(Number(n ?? 0));
const num   = (n) => Number(n ?? 0).toLocaleString("en-NG");
const isEmail = (e) => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

let _resend = null;
function getResend() {
  if (_resend) return _resend;
  if (!process.env.RESEND_API_KEY) return null;
  _resend = new Resend(process.env.RESEND_API_KEY);
  return _resend;
}

/**
 * The month being summarised. The job runs at the start of a month and
 * talks about the one that just ended, so default = previous calendar month.
 * @returns {{ key:string, label:string, start:Date, end:Date, year:number }}
 */
export function resolveMonth(input) {
  let y, m; // m = 0-based
  if (typeof input === "string" && /^\d{4}-\d{2}$/.test(input)) {
    y = Number(input.slice(0, 4)); m = Number(input.slice(5, 7)) - 1;
  } else {
    const now = input instanceof Date ? input : new Date();
    y = now.getUTCFullYear(); m = now.getUTCMonth() - 1;
    if (m < 0) { m = 11; y -= 1; }
  }
  const start = new Date(Date.UTC(y, m, 1));
  const end   = new Date(Date.UTC(y, m + 1, 1));
  const label = start.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  return { key: `${y}-${String(m + 1).padStart(2, "0")}`, label, start, end, year: y };
}

function toArray(v) {
  if (Array.isArray(v)) return v;
  if (!v) return [];
  if (typeof v === "object") return [v];
  try { const p = JSON.parse(v); return Array.isArray(p) ? p : [p]; } catch { return [String(v)]; }
}
function imageOf(p) {
  const first = toArray(p.images)[0];
  const src = p.image_url || p.main_image || p.thumbnail_url ||
    (typeof first === "string" ? first : first?.url || first?.src || first?.image_url);
  if (!src) return PLACEHOLDER;
  return /^https?:\/\//i.test(src) ? src : `${FRONTEND_URL}/${String(src).replace(/^\/+/, "")}`;
}

/* ─────────────────────────────────────────────────────────────
   SCHEMA
───────────────────────────────────────────────────────────── */
export async function ensureMonthlyCampaignSchema() {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ${CFG.LOGS_TABLE} (
       id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id       UUID        NOT NULL,
       month_key     TEXT        NOT NULL,
       status        TEXT        NOT NULL,
       error_message TEXT        NULL,
       sent_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       UNIQUE (user_id, month_key)
     )`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_monthly_campaign_logs_sent_at
     ON ${CFG.LOGS_TABLE} (sent_at DESC)`
  );
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ${CFG.ISSUES_TABLE} (
       month_key  TEXT PRIMARY KEY,
       headline   TEXT NULL,
       message    TEXT NULL,
       cta_label  TEXT NULL,
       cta_url    TEXT NULL,
       enabled    BOOLEAN NOT NULL DEFAULT TRUE,
       updated_by TEXT NULL,
       updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );
}

/* ─────────────────────────────────────────────────────────────
   ISSUE (admin-authored note for a given month)
───────────────────────────────────────────────────────────── */
export async function getIssue(monthKey) {
  const { rows } = await pool.query(
    `SELECT month_key, headline, message, cta_label, cta_url, enabled, updated_by, updated_at
     FROM ${CFG.ISSUES_TABLE} WHERE month_key = $1`,
    [monthKey]
  );
  return rows[0] ?? null;
}

export async function saveIssue(monthKey, { headline, message, cta_label, cta_url, enabled }, updatedBy = null) {
  const clean = (s, max) => (s == null ? null : String(s).trim().slice(0, max) || null);
  const url = clean(cta_url, 500);
  if (url && !/^https?:\/\//i.test(url) && !url.startsWith("/")) {
    throw new Error("CTA URL must start with http(s):// or /");
  }
  const { rows } = await pool.query(
    `INSERT INTO ${CFG.ISSUES_TABLE}
       (month_key, headline, message, cta_label, cta_url, enabled, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, TRUE), $7, NOW())
     ON CONFLICT (month_key) DO UPDATE SET
       headline   = EXCLUDED.headline,
       message    = EXCLUDED.message,
       cta_label  = EXCLUDED.cta_label,
       cta_url    = EXCLUDED.cta_url,
       enabled    = COALESCE($6, ${CFG.ISSUES_TABLE}.enabled),
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING *`,
    [monthKey, clean(headline, 120), clean(message, 2000), clean(cta_label, 40), url,
     typeof enabled === "boolean" ? enabled : null, updatedBy]
  );
  return rows[0];
}

/* ─────────────────────────────────────────────────────────────
   BUILT-IN "FROM THE LOEMART TEAM" NOTES
   One per calendar month, so the block is never empty. An admin
   note saved for that month (headline or message) always wins.
───────────────────────────────────────────────────────────── */
export const DEFAULT_NOTES = Object.freeze({
  1: {
    headline : "New year, new hustle 🎯",
    message  : "January is the best month to list what you no longer need and start the year with extra cash. Listings posted this month get a fresh boost in search, so clear out that wardrobe, that old phone, or that spare gadget.\n\nBuyers: prices are at their friendliest right after the festive season — it's a great time to grab a bargain.",
    cta_label: "Post a listing", cta_url: "/minimart/post-ad",
  },
  2: {
    headline : "February is for gifting 💝",
    message  : "Valentine's is around the corner. Sellers — add gift-friendly items (fashion, fragrances, accessories, tech) and mention fast delivery in your description. Buyers — browse local sellers for same-day pickup so nothing arrives late.",
    cta_label: "Browse gifts", cta_url: "/browse",
  },
  3: {
    headline : "Spring-clean your listings 🧹",
    message  : "End of the first quarter is a good moment to tidy up: renew listings that are about to expire, refresh photos on the ones that aren't moving, and lower prices on anything that's been sitting for more than 30 days. Clean, accurate listings sell up to twice as fast.",
    cta_label: "Review my listings", cta_url: "/dashboard",
  },
  4: {
    headline : "Verified sellers get more messages ✅",
    message  : "Buyers trust a verified badge — verified stores on Loemart receive noticeably more chats and offers. Verification takes a few minutes and is free.\n\nAlready verified? Reply to every chat within a few hours; response time is part of your seller score.",
    cta_label: "Get verified", cta_url: "/verification",
  },
  5: {
    headline : "Spin, win, save 🎡",
    message  : "Every day you can spin the wheel for free discount coupons and airtime. Complete simple tasks to earn extra spins, and use your coupons on Loemart Market orders before they expire.",
    cta_label: "Spin & Win", cta_url: "/spin",
  },
  6: {
    headline : "Half-year check-in 📊",
    message  : "We're halfway through the year. Take a minute to look at your views, saves and chats in your dashboard and double down on what's working. Sellers with the most sales this month will appear on the Hall of Fame leaderboard.",
    cta_label: "See the leaderboard", cta_url: "/leaderboard",
  },
  7: {
    headline : "Invite friends, earn rewards 🎁",
    message  : "Know someone selling on social media or WhatsApp? Invite them to Loemart with your personal link. When they verify their account you earn bonus spins, and they get a safer place to sell with real buyers nearby.",
    cta_label: "Get my invite link", cta_url: "/invitation",
  },
  8: {
    headline : "Back-to-school season is here 🎒",
    message  : "August and September are big months for laptops, phones, books, furniture and fashion. If you have any of these, list them now while demand is high. Buyers — use the Nearby filter to find deals close to you and skip delivery fees.",
    cta_label: "Shop nearby", cta_url: "/nearby",
  },
  9: {
    headline : "Promote a listing, get seen first 🚀",
    message  : "Promoted listings sit at the top of search and category pages and get several times more views. Plans start small and run for a set number of days — perfect for anything you want gone this month.",
    cta_label: "Promote a listing", cta_url: "/dashboard",
  },
  10: {
    headline : "Stay safe while you buy and sell 🛡️",
    message  : "A quick reminder: meet in public places, inspect items before paying, and keep conversations inside Loemart chat so our team can help if something goes wrong. Never share OTPs or pay for \"delivery insurance\" outside the app.",
    cta_label: "Read our safety tips", cta_url: "/community-guidelines",
  },
  11: {
    headline : "Black Friday & Christmas prep 🛍️",
    message  : "November is the busiest shopping month of the year. Sellers — stock up, update prices and turn on promotions early. Buyers — save the items you want now so you get notified when prices drop.",
    cta_label: "See today's deals", cta_url: "/deals",
  },
  12: {
    headline : "Thank you for an amazing year 🎄",
    message  : "From all of us at Loemart: thank you for buying, selling and trusting the community this year. Watch out for festive deals all month, and if you're travelling, pause your listings from the dashboard so buyers aren't left waiting.\n\nHappy holidays!",
    cta_label: "Festive deals", cta_url: "/deals",
  },
});

/** The built-in note for a given month ({ key:"YYYY-MM" } or month number 1–12). */
export function defaultNoteFor(monthOrIndex) {
  const idx = typeof monthOrIndex === "number" ? monthOrIndex : Number(String(monthOrIndex?.key ?? monthOrIndex).slice(5, 7));
  return { ...(DEFAULT_NOTES[idx] || DEFAULT_NOTES[1]), source: "default" };
}

/**
 * What actually goes into the email for `month`:
 *   • admin note if it has a headline or message  → source "custom"
 *   • otherwise the built-in note for that month  → source "default"
 * `enabled` (the pause switch) is always taken from the DB row.
 */
export async function resolveNote(month) {
  const row = await getIssue(month.key).catch(() => null);
  const hasCustom = Boolean(row && ((row.headline && row.headline.trim()) || (row.message && row.message.trim())));
  const note = hasCustom
    ? { headline: row.headline, message: row.message, cta_label: row.cta_label, cta_url: row.cta_url, source: "custom" }
    : defaultNoteFor(month);
  return { ...note, month_key: month.key, enabled: row ? row.enabled !== false : true, updated_by: row?.updated_by ?? null };
}

/* ─────────────────────────────────────────────────────────────
   CONTENT  (platform-wide, computed once per run)
───────────────────────────────────────────────────────────── */
const safe = async (label, fn, fallback) => {
  try { return await fn(); }
  catch (err) { console.warn(`[monthly-campaign] ${label} skipped:`, err.message); return fallback; }
};

async function fetchTopMarketProducts(limit = 6) {
  const { rows } = await pool.query(
    `SELECT p.id, p.name, p.price, p.slug, p.category,
            p.image_url, p.main_image, p.thumbnail_url, p.images,
            p.sold_count, p.view_count
     FROM   market.products p
     WHERE  p.deleted_at IS NULL
       AND  p.status = 'active'
       AND  COALESCE(p.is_active, TRUE) = TRUE
     ORDER  BY p.is_featured DESC NULLS LAST,
               p.sold_count  DESC NULLS LAST,
               p.view_count  DESC NULLS LAST,
               p.created_at  DESC
     LIMIT  $1`,
    [limit]
  );
  return rows.map((p) => ({
    title: p.name || "Product", price: Number(p.price || 0),
    category: (p.category || "").trim(), image: imageOf(p),
    url: `${FRONTEND_URL}/shop/${encodeURIComponent(p.slug || p.id)}`,
  }));
}

async function fetchTopLoemartListings(month, limit = 4) {
  const { rows } = await pool.query(
    `SELECT p.id, p.title, p.slug, p.price, p.location_city, p.views,
            (SELECT pi.image_url FROM public.product_images pi
              WHERE pi.product_id = p.id
              ORDER BY pi.is_primary DESC NULLS LAST, pi.position_order ASC NULLS LAST
              LIMIT 1) AS image_url
     FROM   public.products p
     WHERE  p.status IN ('active', 'active_limited')
       AND  p.is_active = TRUE
       AND  COALESCE(p.is_deleted, FALSE) = FALSE
       AND  p.created_at >= $1
     ORDER  BY p.views DESC NULLS LAST, p.favorites_count DESC NULLS LAST
     LIMIT  $2`,
    [month.start, limit]
  );
  return rows.map((p) => ({
    title: p.title || "Listing", price: Number(p.price || 0),
    category: p.location_city || "", image: imageOf(p), views: Number(p.views || 0),
    url: `${FRONTEND_URL}/product/${encodeURIComponent(p.slug || p.id)}`,
  }));
}

async function fetchCommunityStats(month) {
  const q = (sql) => pool.query(sql, [month.start, month.end]).then((r) => Number(r.rows[0]?.n ?? 0)).catch(() => 0);
  const [newListings, newMarket, newMembers, orders, chats] = await Promise.all([
    q(`SELECT COUNT(*)::INT AS n FROM public.products WHERE created_at >= $1 AND created_at < $2`),
    q(`SELECT COUNT(*)::INT AS n FROM market.products  WHERE created_at >= $1 AND created_at < $2`),
    q(`SELECT COUNT(*)::INT AS n FROM public.users     WHERE created_at >= $1 AND created_at < $2`),
    q(`SELECT COUNT(*)::INT AS n FROM public.orders    WHERE created_at >= $1 AND created_at < $2`),
    q(`SELECT COUNT(*)::INT AS n FROM public.chat_threads WHERE created_at >= $1 AND created_at < $2`),
  ]);
  return { newListings: newListings + newMarket, newMembers, orders, chats };
}

async function fetchTrendingCategories(month, limit = 4) {
  const { rows } = await pool.query(
    `SELECT TRIM(p.category) AS category, COUNT(*)::INT AS n
     FROM   market.products p
     WHERE  p.deleted_at IS NULL AND p.status = 'active'
       AND  p.category IS NOT NULL AND TRIM(p.category) != ''
     GROUP  BY TRIM(p.category)
     ORDER  BY SUM(COALESCE(p.sold_count, 0)) DESC, n DESC
     LIMIT  $1`,
    [limit]
  );
  return rows.map((r) => r.category);
}

export async function buildMonthContent(month) {
  const [issue, topMarket, topLoemart, community, categories] = await Promise.all([
    safe("issue",       () => resolveNote(month), defaultNoteFor(month)),
    safe("top market",  () => fetchTopMarketProducts(6), []),
    safe("top loemart", () => fetchTopLoemartListings(month, 4), []),
    safe("community",   () => fetchCommunityStats(month), { newListings: 0, newMembers: 0, orders: 0, chats: 0 }),
    safe("categories",  () => fetchTrendingCategories(month, 4), []),
  ]);
  return { month, issue, topMarket, topLoemart, community, categories };
}

/* ─────────────────────────────────────────────────────────────
   PERSONAL STATS  (per user)
───────────────────────────────────────────────────────────── */
export async function fetchPersonalStats(userId, month) {
  const p = [userId, month.start, month.end];
  const one = (sql, params = p) => pool.query(sql, params).then((r) => r.rows[0] ?? {}).catch(() => ({}));

  const [seller, buyer] = await Promise.all([
    one(`SELECT
           COUNT(*) FILTER (WHERE p.status IN ('active','active_limited') AND p.is_active = TRUE)::INT AS active_listings,
           COALESCE(SUM(p.views), 0)::INT            AS total_views,
           COALESCE(SUM(p.favorites_count), 0)::INT  AS total_saves,
           COUNT(*) FILTER (WHERE p.status = 'active_limited' AND p.active_until IS NOT NULL
                              AND p.active_until <= NOW() + INTERVAL '14 days')::INT AS expiring_soon,
           (SELECT COUNT(*)::INT FROM public.chat_threads t
             WHERE t.seller_id = $1 AND t.created_at >= $2 AND t.created_at < $3) AS new_chats,
           (SELECT COUNT(*)::INT FROM public.orders o
             WHERE o.seller_id = $1 AND o.created_at >= $2 AND o.created_at < $3) AS orders_received
         FROM public.products p
         WHERE p.seller_id = $1 AND COALESCE(p.is_deleted, FALSE) = FALSE`),
    one(`SELECT
           (SELECT COUNT(*)::INT FROM public.orders o
             WHERE o.user_id = $1 AND o.created_at >= $2 AND o.created_at < $3) AS orders_placed,
           (SELECT COUNT(*)::INT FROM public.favorites f
             WHERE f.user_id = $1 AND f.created_at >= $2 AND f.created_at < $3) AS saved,
           (SELECT COUNT(*)::INT FROM public.chat_threads t
             WHERE t.buyer_id = $1 AND t.created_at >= $2 AND t.created_at < $3) AS chats_started`),
  ]);

  const s = {
    activeListings: Number(seller.active_listings || 0),
    totalViews    : Number(seller.total_views || 0),
    totalSaves    : Number(seller.total_saves || 0),
    expiringSoon  : Number(seller.expiring_soon || 0),
    newChats      : Number(seller.new_chats || 0),
    ordersReceived: Number(seller.orders_received || 0),
    ordersPlaced  : Number(buyer.orders_placed || 0),
    saved         : Number(buyer.saved || 0),
    chatsStarted  : Number(buyer.chats_started || 0),
  };
  s.kind = s.activeListings > 0 || s.ordersReceived > 0 ? "seller"
         : s.ordersPlaced > 0 || s.saved > 0 || s.chatsStarted > 0 ? "buyer"
         : "new";
  return s;
}

/* ─────────────────────────────────────────────────────────────
   TEMPLATE  (tables + inline styles — email-client safe)
───────────────────────────────────────────────────────────── */
const btn = (href, label, { solid = true } = {}) => `
  <a href="${esc(href)}" style="display:inline-block;padding:12px 22px;border-radius:10px;font-weight:800;font-size:14px;text-decoration:none;
     ${solid ? `background:${COLOR.orange};color:#ffffff;` : `background:#ffffff;color:${COLOR.orange};border:2px solid ${COLOR.orange};`}">
    ${esc(label)}
  </a>`;

const sectionTitle = (t, sub = "") => `
  <tr><td style="padding:28px 24px 10px;">
    <p style="margin:0;font-size:18px;font-weight:900;color:${COLOR.ink};letter-spacing:-0.01em;">${esc(t)}</p>
    ${sub ? `<p style="margin:4px 0 0;font-size:13px;color:${COLOR.muted};">${esc(sub)}</p>` : ""}
  </td></tr>`;

const statCell = (value, label) => `
  <td width="33%" style="padding:6px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="background:${COLOR.bg};border-radius:12px;padding:14px 8px;text-align:center;">
        <p style="margin:0;font-size:22px;font-weight:900;color:${COLOR.ink};">${esc(value)}</p>
        <p style="margin:2px 0 0;font-size:11px;color:${COLOR.muted};text-transform:uppercase;letter-spacing:.04em;">${esc(label)}</p>
      </td></tr>
    </table>
  </td>`;

const productCard = (p, { showViews = false } = {}) => `
  <td width="50%" style="padding:6px;vertical-align:top;">
    <a href="${esc(p.url)}" style="text-decoration:none;display:block;">
      <img src="${esc(p.image)}" alt="${esc(p.title)}" width="100%" height="160"
           style="display:block;width:100%;height:160px;object-fit:cover;border-radius:12px;background:#f3f4f6;" />
      <p style="margin:8px 4px 2px;font-size:13px;font-weight:700;color:${COLOR.ink};line-height:1.35;">${esc(p.title)}</p>
      <p style="margin:0 4px;font-size:14px;font-weight:900;color:${COLOR.ink};">${money(p.price)}
        <span style="font-size:11px;font-weight:400;color:${COLOR.muted};"> &nbsp;${showViews && p.views ? `${num(p.views)} views` : esc(p.category)}</span>
      </p>
    </a>
  </td>`;

function grid(items, cardFn) {
  let html = "";
  for (let i = 0; i < items.length; i += 2) {
    html += `<tr>${cardFn(items[i])}${items[i + 1] ? cardFn(items[i + 1]) : `<td width="50%"></td>`}</tr>`;
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${html}</table>`;
}

function personalBlock(user, stats, month) {
  const name = esc(firstName(user.name) || "there");
  const m = esc(month.label);

  if (stats.kind === "seller") {
    const cells = [
      statCell(num(stats.activeListings), "active listings"),
      statCell(num(stats.totalViews), "total views"),
      stats.ordersReceived ? statCell(num(stats.ordersReceived), `orders in ${m}`) : statCell(num(stats.newChats), `new chats in ${m}`),
    ];
    const warn = stats.expiringSoon
      ? `<p style="margin:12px 0 0;padding:10px 12px;border-radius:10px;background:#fffbeb;border:1px solid #fde68a;font-size:13px;color:#92400e;">
           ⏳ <strong>${num(stats.expiringSoon)} listing${stats.expiringSoon === 1 ? "" : "s"}</strong> expire in the next 14 days — renew to stay visible.
         </p>` : "";
    return `
      <tr><td style="padding:0 24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.card};border:1px solid ${COLOR.border};border-radius:16px;">
          <tr><td style="padding:20px 18px;">
            <p style="margin:0 0 2px;font-size:12px;font-weight:700;color:${COLOR.orange};text-transform:uppercase;letter-spacing:.06em;">Your store in ${m}</p>
            <p style="margin:0 0 12px;font-size:16px;font-weight:800;color:${COLOR.ink};">Nice work, ${name} 👏</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells.join("")}</tr></table>
            ${warn}
            <p style="margin:16px 0 0;">${btn(`${FRONTEND_URL}/dashboard`, "Open my dashboard")}
              &nbsp;${btn(`${FRONTEND_URL}/minimart/post-ad`, "Post a new listing", { solid: false })}</p>
          </td></tr>
        </table>
      </td></tr>`;
  }

  if (stats.kind === "buyer") {
    const cells = [
      statCell(num(stats.ordersPlaced), `orders in ${m}`),
      statCell(num(stats.saved), "items saved"),
      statCell(num(stats.chatsStarted), "sellers contacted"),
    ];
    return `
      <tr><td style="padding:0 24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.card};border:1px solid ${COLOR.border};border-radius:16px;">
          <tr><td style="padding:20px 18px;">
            <p style="margin:0 0 2px;font-size:12px;font-weight:700;color:${COLOR.orange};text-transform:uppercase;letter-spacing:.06em;">Your ${m} on ${esc(BRAND)}</p>
            <p style="margin:0 0 12px;font-size:16px;font-weight:800;color:${COLOR.ink};">Thanks for shopping with us, ${name}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells.join("")}</tr></table>
            <p style="margin:16px 0 0;">${btn(`${FRONTEND_URL}/saved`, "View saved items")}
              &nbsp;${btn(`${FRONTEND_URL}/minimart/post-ad`, "Sell something", { solid: false })}</p>
          </td></tr>
        </table>
      </td></tr>`;
  }

  /* brand-new / quiet user */
  return `
    <tr><td style="padding:0 24px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.soft};border:1px solid #ffd9c2;border-radius:16px;">
        <tr><td style="padding:20px 18px;">
          <p style="margin:0 0 6px;font-size:16px;font-weight:800;color:${COLOR.ink};">${name}, make this month count 🚀</p>
          <p style="margin:0 0 14px;font-size:13px;color:${COLOR.ink2};line-height:1.5;">
            Post your first listing in under 2 minutes, spin the wheel for a free discount, or invite a friend and earn rewards.
          </p>
          <p style="margin:0;">${btn(`${FRONTEND_URL}/minimart/post-ad`, "Post a free listing")}
            &nbsp;${btn(`${FRONTEND_URL}/spin`, "Spin & Win", { solid: false })}</p>
        </td></tr>
      </table>
    </td></tr>`;
}

function issueBlock(issue) {
  if (!issue || (!issue.headline && !issue.message)) return "";
  const cta = issue.cta_label && issue.cta_url
    ? `<p style="margin:14px 0 0;">${btn(issue.cta_url.startsWith("/") ? FRONTEND_URL + issue.cta_url : issue.cta_url, issue.cta_label)}</p>` : "";
  const paragraphs = String(issue.message ?? "").split(/\n{2,}/).map((p) =>
    `<p style="margin:0 0 10px;font-size:14px;color:${COLOR.ink2};line-height:1.6;">${esc(p).replace(/\n/g, "<br/>")}</p>`).join("");
  return `
    ${sectionTitle("From the Loemart team")}
    <tr><td style="padding:0 24px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-left:4px solid ${COLOR.orange};background:${COLOR.card};border-radius:0 12px 12px 0;">
        <tr><td style="padding:14px 18px;">
          ${issue.headline ? `<p style="margin:0 0 8px;font-size:16px;font-weight:800;color:${COLOR.ink};">${esc(issue.headline)}</p>` : ""}
          ${paragraphs}
          ${cta}
        </td></tr>
      </table>
    </td></tr>`;
}

function communityBlock(c, categories) {
  const cells = [];
  if (c.newListings) cells.push(statCell(num(c.newListings), "new listings"));
  if (c.newMembers)  cells.push(statCell(num(c.newMembers),  "new members"));
  if (c.orders)      cells.push(statCell(num(c.orders),      "orders placed"));
  if (!cells.length && c.chats) cells.push(statCell(num(c.chats), "conversations"));
  if (!cells.length && !categories.length) return "";
  const chips = categories.map((cat) =>
    `<span style="display:inline-block;margin:0 6px 6px 0;padding:6px 12px;border-radius:999px;background:${COLOR.bg};font-size:12px;font-weight:700;color:${COLOR.ink2};">${esc(cat)}</span>`).join("");
  return `
    ${sectionTitle("The community this month")}
    <tr><td style="padding:0 18px;">
      ${cells.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells.slice(0, 3).join("")}</tr></table>` : ""}
      ${chips ? `<p style="margin:10px 6px 0;font-size:12px;color:${COLOR.muted};">Trending categories</p><p style="margin:6px 6px 0;">${chips}</p>` : ""}
    </td></tr>`;
}

export function buildSubject(user, stats, month) {
  const fn = firstName(user?.name);
  const who = fn ? `${fn}, ` : "";
  if (stats?.kind === "seller") return `${who}your store's ${month.label} in numbers 📈`;
  if (stats?.kind === "buyer")  return `${who}your ${month.label} roundup on ${BRAND} 🛍️`;
  return `${who}here's what you missed on ${BRAND} in ${month.label} ✨`;
}

export function buildMonthlyHtml(user, stats, content) {
  const { month, issue, topMarket, topLoemart, community, categories } = content;
  const unsub = unsubscribeUrl(user.id, CATEGORY);
  const prefs = preferencesUrl(user.id);
  const preheader = `Your ${month.label} on ${BRAND}: your numbers, the best finds, and what's new.`;

  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="light" /><title>${esc(month.label)} roundup — ${esc(BRAND)}</title>
</head>
<body style="margin:0;padding:0;background:${COLOR.bg};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:${COLOR.ink};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.bg};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:${COLOR.card};border-radius:20px;overflow:hidden;border:1px solid ${COLOR.border};">

  <!-- HEADER -->
  <tr><td style="background:linear-gradient(135deg,#1A0A00 0%,#3D1A00 100%);background-color:#2D1200;padding:30px 24px;">
    <p style="margin:0 0 10px;font-size:20px;font-weight:900;color:#fff;letter-spacing:-0.02em;">Loe<span style="color:${COLOR.orange};">mart</span></p>
    <p style="margin:0;font-size:12px;font-weight:700;color:#ffb48a;text-transform:uppercase;letter-spacing:.1em;">Monthly roundup</p>
    <p style="margin:6px 0 0;font-size:26px;font-weight:900;color:#fff;line-height:1.2;">${esc(month.label)} ${month.year}</p>
  </td></tr>

  <tr><td style="height:20px;"></td></tr>

  ${personalBlock(user, stats, month)}

  ${issueBlock(issue)}

  ${topMarket.length ? `
  ${sectionTitle(`Best of ${month.label}`, "The most-loved products on Loemart Market")}
  <tr><td style="padding:0 18px;">${grid(topMarket, productCard)}</td></tr>
  <tr><td align="center" style="padding:10px 24px 0;">${btn(`${FRONTEND_URL}/browse`, "Browse all products", { solid: false })}</td></tr>` : ""}

  ${topLoemart.length ? `
  ${sectionTitle("Most viewed listings", `Fresh listings posted in ${month.label} that got the most attention`)}
  <tr><td style="padding:0 18px;">${grid(topLoemart, (p) => productCard(p, { showViews: true }))}</td></tr>
  <tr><td align="center" style="padding:10px 24px 0;">${btn(`${FRONTEND_URL}/trending`, "See what's trending", { solid: false })}</td></tr>` : ""}

  ${communityBlock(community, categories)}

  <!-- REFERRAL NUDGE -->
  <tr><td style="padding:28px 24px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.greenBg};border-radius:14px;">
      <tr><td style="padding:16px 18px;">
        <p style="margin:0 0 4px;font-size:14px;font-weight:800;color:${COLOR.green};">🎁 Know someone who'd love ${esc(BRAND)}?</p>
        <p style="margin:0;font-size:13px;color:${COLOR.ink2};line-height:1.5;">Invite friends and earn bonus spins when they verify. <a href="${FRONTEND_URL}/invitation" style="color:${COLOR.green};font-weight:700;">Get your invite link →</a></p>
      </td></tr>
    </table>
  </td></tr>

  <!-- FOOTER -->
  <tr><td style="padding:24px;background:#fafafa;border-top:1px solid ${COLOR.border};text-align:center;font-size:11px;color:${COLOR.faint};line-height:1.7;">
    <p style="margin:0 0 6px;">You're getting the ${esc(BRAND)} monthly roundup because you have an account with us. It comes once a month.</p>
    <p style="margin:0;">
      <a href="${esc(unsub)}" style="color:${COLOR.muted};text-decoration:underline;">Unsubscribe from the monthly roundup</a>
      &nbsp;•&nbsp; <a href="${esc(prefs)}" style="color:${COLOR.muted};text-decoration:underline;">Email preferences</a>
      &nbsp;•&nbsp; <a href="${FRONTEND_URL}/privacy" style="color:${COLOR.muted};text-decoration:underline;">Privacy</a>
    </p>
    <p style="margin:8px 0 0;">© ${new Date().getFullYear()} ${esc(BRAND)} · ${esc(SUPPORT)}</p>
  </td></tr>

</table>
</td></tr></table>
</body></html>`;
}

export function buildMonthlyText(user, stats, content) {
  const { month, issue, topMarket, community } = content;
  const L = [];
  L.push(`${BRAND} — ${month.label} ${month.year} roundup`, "");
  const fn = firstName(user.name) || "there";
  if (stats.kind === "seller") {
    L.push(`Hi ${fn}, your store in ${month.label}:`,
      `  Active listings : ${num(stats.activeListings)}`,
      `  Total views     : ${num(stats.totalViews)}`,
      `  New chats       : ${num(stats.newChats)}`,
      ...(stats.ordersReceived ? [`  Orders received : ${num(stats.ordersReceived)}`] : []),
      ...(stats.expiringSoon ? [`  ⏳ ${num(stats.expiringSoon)} listing(s) expire within 14 days — renew at ${FRONTEND_URL}/dashboard`] : []));
  } else if (stats.kind === "buyer") {
    L.push(`Hi ${fn}, your ${month.label}:`,
      `  Orders placed     : ${num(stats.ordersPlaced)}`,
      `  Items saved       : ${num(stats.saved)}`,
      `  Sellers contacted : ${num(stats.chatsStarted)}`);
  } else {
    L.push(`Hi ${fn}, make this month count — post a free listing: ${FRONTEND_URL}/minimart/post-ad`);
  }
  if (issue && (issue.headline || issue.message)) {
    L.push("", "FROM THE LOEMART TEAM", issue.headline ?? "", issue.message ?? "");
    if (issue.cta_label && issue.cta_url) L.push(`${issue.cta_label}: ${issue.cta_url.startsWith("/") ? FRONTEND_URL + issue.cta_url : issue.cta_url}`);
  }
  if (topMarket.length) {
    L.push("", `BEST OF ${month.label.toUpperCase()}`);
    for (const p of topMarket) L.push(`  • ${p.title} — ${money(p.price)}  ${p.url}`);
  }
  if (community.newListings || community.newMembers || community.orders) {
    L.push("", "THE COMMUNITY THIS MONTH",
      ...(community.newListings ? [`  ${num(community.newListings)} new listings`] : []),
      ...(community.newMembers  ? [`  ${num(community.newMembers)} new members`] : []),
      ...(community.orders      ? [`  ${num(community.orders)} orders placed`] : []));
  }
  L.push("", `Unsubscribe from the monthly roundup: ${unsubscribeUrl(user.id, CATEGORY)}`,
    `Email preferences: ${preferencesUrl(user.id)}`, "", `© ${new Date().getFullYear()} ${BRAND} · ${SUPPORT}`);
  return L.join("\n");
}

/* ─────────────────────────────────────────────────────────────
   RECIPIENTS + LOGS
───────────────────────────────────────────────────────────── */
async function fetchRecipients(monthKey, limit) {
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.name
     FROM   public.users u
     WHERE  u.newsletter_opted_in = TRUE
       AND  u.email_verified = TRUE
       AND  u.status NOT IN ('banned', 'deleted', 'flagged')
       AND  u.email IS NOT NULL AND TRIM(u.email) != ''
       AND  ${eligibleSql("u", CATEGORY)}
       AND  NOT EXISTS (
         SELECT 1 FROM ${CFG.LOGS_TABLE} l
         WHERE  l.user_id = u.id AND l.month_key = $1 AND l.status = 'sent'
       )
     ORDER  BY u.created_at ASC
     LIMIT  $2`,
    [monthKey, limit]
  );
  return rows;
}

async function logSend(userId, monthKey, status, errorMessage = null) {
  try {
    await pool.query(
      `INSERT INTO ${CFG.LOGS_TABLE} (user_id, month_key, status, error_message, sent_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (user_id, month_key) DO UPDATE
         SET status = EXCLUDED.status, error_message = EXCLUDED.error_message, sent_at = NOW()`,
      [userId, monthKey, status, errorMessage]
    );
  } catch (err) {
    console.warn(`[monthly-campaign] log write failed user=${userId}:`, err.message);
  }
}

/* ─────────────────────────────────────────────────────────────
   SEND
───────────────────────────────────────────────────────────── */
async function deliver(resend, user, { subject, html, text }) {
  let lastError;
  for (let attempt = 0; attempt <= CFG.MAX_RETRIES; attempt++) {
    try {
      const { data, error } = await resend.emails.send({
        from: FROM_ADDRESS, to: [user.email], replyTo: SUPPORT,
        subject, html, text,
        headers: unsubscribeHeaders(user.id, CATEGORY, { "X-Campaign": `monthly-${CATEGORY}` }),
        tags: [{ name: "category", value: CATEGORY }],
      });
      if (error) throw new Error(error.message ?? JSON.stringify(error));
      return { ok: true, id: data?.id };
    } catch (err) {
      lastError = err.message;
      if (attempt < CFG.MAX_RETRIES) await sleep(CFG.RETRY_DELAY_MS * (attempt + 1));
    }
  }
  return { ok: false, error: lastError || "Unknown error" };
}

/**
 * Main entry — run by cron and by the admin "Send now" button.
 * @param {{ month?: string, limit?: number, force?: boolean }} opts
 *   month  "YYYY-MM" to override (default = previous month)
 *   force  send even if the admin disabled this month's issue
 */
export async function sendMonthlyCampaign(opts = {}) {
  const startedAt = Date.now();
  const month = resolveMonth(opts.month);
  const done = (extra) => ({
    month_key: month.key, total: 0, sent: 0, failed: 0, ...extra,
    duration_seconds: ((Date.now() - startedAt) / 1000).toFixed(1),
  });

  console.log(`\n[monthly-campaign] ══ START ${month.label} ${month.year} (${month.key}) ══`);

  const issue = await safe("issue", () => resolveNote(month), defaultNoteFor(month));
  if (issue.enabled === false && !opts.force) {
    console.log(`[monthly-campaign] issue ${month.key} is paused by admin — skipping.`);
    return done({ skipped: "paused" });
  }

  const resend = getResend();
  if (!CFG.DRY_RUN && !resend) return done({ error: "RESEND_API_KEY not set" });

  const recipients = await fetchRecipients(month.key, Math.min(opts.limit ?? CFG.MAX_PER_RUN, CFG.MAX_PER_RUN));
  if (!recipients.length) {
    console.log("[monthly-campaign] nothing to send — everyone is logged for this month.");
    return done();
  }

  const content = await buildMonthContent(month);
  content.issue = issue;
  console.log(`[monthly-campaign] team note: ${issue.source} — "${issue.headline}"`);

  let sent = 0, failed = 0;
  for (const [i, user] of recipients.entries()) {
    const stats   = await fetchPersonalStats(user.id, month);
    const subject = buildSubject(user, stats, month);

    if (CFG.DRY_RUN) {
      console.log(`[monthly-campaign] DRY-RUN → ${user.email}  "${subject}"`);
      await logSend(user.id, month.key, "sent");
      sent++;
    } else if (!isEmail(user.email)) {
      await logSend(user.id, month.key, "failed", "Invalid email");
      failed++;
    } else {
      const html = buildMonthlyHtml(user, stats, content);
      const text = buildMonthlyText(user, stats, content);
      const r = await deliver(resend, user, { subject, html, text });
      if (r.ok) sent++; else { failed++; console.error(`[monthly-campaign] ✗ ${user.email}: ${r.error}`); }
      await logSend(user.id, month.key, r.ok ? "sent" : "failed", r.error ?? null);
    }

    const endOfBatch = (i + 1) % CFG.BATCH_SIZE === 0;
    await sleep(endOfBatch ? CFG.BATCH_DELAY_MS : CFG.SEND_GAP_MS);
  }

  const result = done({ total: recipients.length, sent, failed, dry_run: CFG.DRY_RUN });
  console.log("[monthly-campaign] ══ DONE ══", result);
  return result;
}

/* ─────────────────────────────────────────────────────────────
   ADMIN HELPERS
───────────────────────────────────────────────────────────── */
async function sampleUser(email) {
  if (email) {
    const { rows } = await pool.query(
      `SELECT id, name, email FROM public.users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [email]);
    if (rows[0]) return rows[0];
  }
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email FROM public.users u
     WHERE EXISTS (SELECT 1 FROM public.products p WHERE p.seller_id = u.id)
     ORDER BY u.created_at DESC LIMIT 1`);
  return rows[0] ?? { id: "00000000-0000-0000-0000-000000000000", name: "Preview User", email: email || "preview@example.com" };
}

/** Render for the admin preview pane (no send). */
export async function previewMonthlyCampaign({ month, email } = {}) {
  const m = resolveMonth(month);
  const [content, user] = await Promise.all([buildMonthContent(m), sampleUser(email)]);
  const stats = await fetchPersonalStats(user.id, m);
  return {
    month_key: m.key, month_label: `${m.label} ${m.year}`,
    sample_user: { name: user.name, email: user.email, kind: stats.kind },
    subject: buildSubject(user, stats, m),
    html: buildMonthlyHtml(user, stats, content),
    content_summary: {
      top_market: content.topMarket.length, top_loemart: content.topLoemart.length,
      community: content.community, categories: content.categories, has_issue: Boolean(content.issue?.headline || content.issue?.message),
      note_source: content.issue?.source ?? "default", note_headline: content.issue?.headline ?? null,
    },
  };
}

/** Send a real test to one address (bypasses logs + dry run). */
export async function sendTestMonthlyCampaign(targetEmail, { month } = {}) {
  if (!isEmail(targetEmail)) return { success: false, error: "Valid email required" };
  const resend = getResend();
  if (!resend) return { success: false, error: "RESEND_API_KEY not set" };
  const m = resolveMonth(month);
  const [content, user] = await Promise.all([buildMonthContent(m), sampleUser(targetEmail)]);
  const stats = await fetchPersonalStats(user.id, m);
  const r = await deliver(resend, { ...user, email: targetEmail }, {
    subject: `[TEST] ${buildSubject(user, stats, m)}`,
    html: buildMonthlyHtml(user, stats, content),
    text: buildMonthlyText(user, stats, content),
  });
  return r.ok ? { success: true, targetEmail, month_key: m.key, resendId: r.id } : { success: false, error: r.error };
}

export async function monthlyCampaignStats() {
  const m = resolveMonth();
  const q = async (sql, p = []) => (await pool.query(sql, p)).rows[0];
  const [sent, failed, thisMonth, eligible, pending, months] = await Promise.all([
    q(`SELECT COUNT(*)::INT AS n FROM ${CFG.LOGS_TABLE} WHERE status = 'sent'`),
    q(`SELECT COUNT(*)::INT AS n FROM ${CFG.LOGS_TABLE} WHERE status = 'failed'`),
    q(`SELECT COUNT(*)::INT AS n FROM ${CFG.LOGS_TABLE} WHERE status = 'sent' AND month_key = $1`, [m.key]),
    q(`SELECT COUNT(*)::INT AS n FROM public.users u
       WHERE u.newsletter_opted_in = TRUE AND u.email_verified = TRUE
         AND u.status NOT IN ('banned','deleted','flagged') AND ${eligibleSql("u", CATEGORY)}`),
    q(`SELECT COUNT(*)::INT AS n FROM public.users u
       WHERE u.newsletter_opted_in = TRUE AND u.email_verified = TRUE
         AND u.status NOT IN ('banned','deleted','flagged') AND ${eligibleSql("u", CATEGORY)}
         AND NOT EXISTS (SELECT 1 FROM ${CFG.LOGS_TABLE} l WHERE l.user_id = u.id AND l.month_key = $1 AND l.status = 'sent')`, [m.key]),
    pool.query(`SELECT month_key, COUNT(*) FILTER (WHERE status='sent')::INT AS sent,
                       COUNT(*) FILTER (WHERE status='failed')::INT AS failed, MAX(sent_at) AS last_sent_at
                FROM ${CFG.LOGS_TABLE} GROUP BY month_key ORDER BY month_key DESC LIMIT 12`).then((r) => r.rows),
  ]);
  return {
    current_month_key: m.key, current_month_label: `${m.label} ${m.year}`,
    total_sent: sent.n, total_failed: failed.n, sent_this_month: thisMonth.n,
    eligible_users: eligible.n, pending_this_month: pending.n,
    dry_run: CFG.DRY_RUN, schedule: "09:00 on the 1st (retries 2nd–3rd)",
    months,
  };
}

export async function monthlyCampaignLogs({ limit = 50, month } = {}) {
  const params = [Math.min(Number(limit) || 50, 200)];
  let where = "";
  if (month) { params.push(month); where = `WHERE l.month_key = $2`; }
  const { rows } = await pool.query(
    `SELECT l.id, l.user_id, l.month_key, l.status, l.error_message, l.sent_at,
            u.email AS user_email, u.name AS user_name
     FROM   ${CFG.LOGS_TABLE} l
     LEFT JOIN public.users u ON u.id = l.user_id
     ${where}
     ORDER  BY l.sent_at DESC
     LIMIT  $1`,
    params
  );
  return rows;
}
