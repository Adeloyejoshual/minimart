/**
 * services/emailPreferences.js
 *
 * Per-campaign email unsubscribe / preference centre.
 *
 *  • One signed, never-expiring token per user → works from any old email.
 *  • Categories map 1:1 to the campaigns we run; a user can switch off one
 *    campaign without losing the others, or switch off "all" marketing.
 *  • Transactional mail (orders, payouts, security) is NEVER gated here.
 *  • Every campaign sender uses `eligibleSql()` to filter recipients and
 *    `unsubscribeHeaders()` / `unsubscribeUrl()` to build a per-user
 *    RFC 8058 one-click link, so inbox providers can honour it directly.
 *
 * Table: public.email_unsubscribes (user_id, category) — a row means OFF.
 * Category "all" means every marketing category is OFF.
 * `users.newsletter_opted_in` is kept in sync for the legacy admin stats.
 */

import crypto from "crypto";
import { pool } from "../config/db.js";

/* ─────────────────────────────────────────────────────────────
   CONFIG
───────────────────────────────────────────────────────────── */
const APP_URL = (process.env.FRONTEND_URL || "https://loemart.com").replace(/\/$/, "");
const API_URL = (
  process.env.API_BASE_URL || process.env.BACKEND_URL || APP_URL
).replace(/\/$/, "");
const SECRET  =
  process.env.UNSUBSCRIBE_SECRET ||
  process.env.JWT_SECRET ||
  "supersecretkey";
const SUPPORT = process.env.SUPPORT_EMAIL || "support@loemart.com";

const TABLE = "public.email_unsubscribes";

/* ─────────────────────────────────────────────────────────────
   CATEGORIES  (key → what the user sees)
   Keys are stored in the DB — do not rename, only add.
───────────────────────────────────────────────────────────── */
export const EMAIL_CATEGORIES = Object.freeze({
  weekly_digest: {
    label: "Weekly picks",
    desc : "Top products and trending listings, once a week on Mondays.",
    cadence: "Weekly",
  },
  deals: {
    label: "Deals & fresh drops",
    desc : "Hand-picked deals and new arrivals every few days.",
    cadence: "Every 4 days",
  },
  market_newsletter: {
    label: "Loemart Market newsletter",
    desc : "Discounts and new arrivals from Loemart Market stores.",
    cadence: "Weekly + every 4 days",
  },
  reminders: {
    label: "Reminders & tips",
    desc : "Nudges when you've been away, expiring listings, and tips to sell faster.",
    cadence: "Only when relevant",
  },
  monthly_roundup: {
    label: "Monthly roundup",
    desc : "Your month in review: your store or shopping stats, the best finds, and what's new on Loemart.",
    cadence: "Once a month",
  },
  announcements: {
    label: "News & announcements",
    desc : "New features, events, and special promotions from Loemart.",
    cadence: "Occasional",
  },
});

export const CATEGORY_KEYS = Object.freeze(Object.keys(EMAIL_CATEGORIES));
export const ALL = "all";

export const isValidCategory = (c) =>
  c === ALL || Object.prototype.hasOwnProperty.call(EMAIL_CATEGORIES, c);

/** Normalise user input → array of valid category keys, or [ALL]. */
export function normaliseCategories(input) {
  if (input === ALL || input === "*") return [ALL];
  const arr = Array.isArray(input) ? input : [input];
  const out = [...new Set(arr.map((c) => String(c ?? "").trim().toLowerCase()))];
  if (out.includes(ALL)) return [ALL];
  return out.filter((c) => c && isValidCategory(c));
}

/* ─────────────────────────────────────────────────────────────
   SCHEMA
───────────────────────────────────────────────────────────── */
let schemaReady = false;
export async function ensureEmailPreferencesSchema() {
  if (schemaReady) return;
  await pool.query(
    `CREATE TABLE IF NOT EXISTS ${TABLE} (
       user_id    UUID        NOT NULL,
       category   TEXT        NOT NULL,
       source     TEXT        NULL,
       reason     TEXT        NULL,
       created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       PRIMARY KEY (user_id, category)
     )`
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS idx_email_unsubscribes_category
     ON ${TABLE} (category)`
  );
  schemaReady = true;
}

/* ─────────────────────────────────────────────────────────────
   TOKENS  —  <base64url(userId)>.<hmac-sha256(userId)[0:32]>
   No expiry on purpose: an unsubscribe link in a 2-year-old email
   must still work (CAN-SPAM / GDPR expectation).
───────────────────────────────────────────────────────────── */
const b64u = (s) => Buffer.from(String(s), "utf8").toString("base64url");
const sign = (uid) =>
  crypto.createHmac("sha256", SECRET).update(`unsub:${uid}`).digest("hex").slice(0, 32);

export function signUnsubscribeToken(userId) {
  if (!userId) return null;
  return `${b64u(userId)}.${sign(userId)}`;
}

/** @returns {string|null} userId when the signature is valid */
export function verifyUnsubscribeToken(token) {
  try {
    if (!token || typeof token !== "string" || token.length > 300) return null;
    const dot = token.lastIndexOf(".");
    if (dot <= 0) return null;
    const uid = Buffer.from(token.slice(0, dot), "base64url").toString("utf8");
    const sig = token.slice(dot + 1);
    if (!uid || sig.length !== 32) return null;
    const expected = sign(uid);
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return uid;
  } catch {
    return null;
  }
}

/* ─────────────────────────────────────────────────────────────
   URLS + HEADERS for outgoing campaign mail
───────────────────────────────────────────────────────────── */

/** Browser link for the footer: lands on the preference page, pre-selecting `category`. */
export function unsubscribeUrl(userId, category = ALL) {
  const t = signUnsubscribeToken(userId);
  if (!t) return `${APP_URL}/unsubscribe`;
  const c = isValidCategory(category) ? category : ALL;
  return `${APP_URL}/unsubscribe?t=${encodeURIComponent(t)}&c=${c}`;
}

/** Link to manage every category (no pre-selection). */
export function preferencesUrl(userId) {
  const t = signUnsubscribeToken(userId);
  return t ? `${APP_URL}/unsubscribe?t=${encodeURIComponent(t)}` : `${APP_URL}/unsubscribe`;
}

/**
 * RFC 2369 + RFC 8058 headers. Gmail/Yahoo click "Unsubscribe" in the UI →
 * POST to the https URL with body `List-Unsubscribe=One-Click` → we flip the
 * category off without the user ever opening a page.
 */
export function unsubscribeHeaders(userId, category = ALL, extra = {}) {
  const t = signUnsubscribeToken(userId);
  const c = isValidCategory(category) ? category : ALL;
  const oneClick = t
    ? `${API_URL}/api/unsubscribe/one-click?t=${encodeURIComponent(t)}&c=${c}`
    : `${APP_URL}/unsubscribe`;
  return {
    "List-Unsubscribe"     : `<${oneClick}>, <mailto:${SUPPORT}?subject=unsubscribe>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    Precedence             : "bulk",
    ...extra,
  };
}

/* ─────────────────────────────────────────────────────────────
   SQL FRAGMENT for recipient queries
   Usage:  WHERE ... AND ${eligibleSql("u", "deals")}
───────────────────────────────────────────────────────────── */
export function eligibleSql(alias = "u", category = ALL) {
  const c = isValidCategory(category) ? category : ALL;
  const a = alias.replace(/[^a-zA-Z0-9_]/g, "");
  return `NOT EXISTS (
    SELECT 1 FROM ${TABLE} eu
    WHERE eu.user_id = ${a}.id
      AND eu.category IN ('${ALL}', '${c}')
  )`;
}

/* ─────────────────────────────────────────────────────────────
   READ
───────────────────────────────────────────────────────────── */
async function offSet(userId) {
  const { rows } = await pool.query(
    `SELECT category FROM ${TABLE} WHERE user_id = $1`,
    [userId]
  );
  return new Set(rows.map((r) => r.category));
}

export async function isUnsubscribed(userId, category = ALL) {
  if (!userId) return false;
  try {
    const { rows } = await pool.query(
      `SELECT 1 FROM ${TABLE}
       WHERE user_id = $1 AND category IN ('${ALL}', $2) LIMIT 1`,
      [userId, isValidCategory(category) ? category : ALL]
    );
    return rows.length > 0;
  } catch (err) {
    console.warn("[emailPreferences] isUnsubscribed:", err.message);
    return false; // fail open for reads; senders still respect newsletter_opted_in
  }
}

/** Shape used by the API + preference page. */
export async function getPreferences(userId) {
  const off = await offSet(userId);
  const allOff = off.has(ALL);
  return {
    all_unsubscribed: allOff,
    categories: CATEGORY_KEYS.map((key) => ({
      key,
      ...EMAIL_CATEGORIES[key],
      subscribed: !allOff && !off.has(key),
    })),
  };
}

/* ─────────────────────────────────────────────────────────────
   WRITE
───────────────────────────────────────────────────────────── */
async function syncLegacyFlag(client, userId, optedIn) {
  try {
    await client.query(
      `UPDATE public.users SET newsletter_opted_in = $2 WHERE id = $1`,
      [userId, optedIn]
    );
  } catch (err) {
    /* column may not exist on every deployment — non-fatal */
    console.warn("[emailPreferences] legacy flag sync skipped:", err.message);
  }
}

/**
 * Turn categories OFF.
 * @param {string}   userId
 * @param {string[]|string} categories  keys or "all"
 * @param {{source?:string, reason?:string}} meta
 */
export async function unsubscribe(userId, categories, meta = {}) {
  const cats = normaliseCategories(categories);
  if (!userId || !cats.length) return getPreferences(userId);

  const source = String(meta.source ?? "link").slice(0, 40);
  const reason = meta.reason ? String(meta.reason).slice(0, 500) : null;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    if (cats[0] === ALL) {
      await client.query(`DELETE FROM ${TABLE} WHERE user_id = $1`, [userId]);
      await client.query(
        `INSERT INTO ${TABLE} (user_id, category, source, reason)
         VALUES ($1, '${ALL}', $2, $3)`,
        [userId, source, reason]
      );
      await syncLegacyFlag(client, userId, false);
    } else {
      for (const c of cats) {
        await client.query(
          `INSERT INTO ${TABLE} (user_id, category, source, reason)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id, category) DO UPDATE
             SET source = EXCLUDED.source,
                 reason = COALESCE(EXCLUDED.reason, ${TABLE}.reason)`,
          [userId, c, source, reason]
        );
      }
      /* If every category is now off, mirror that in the legacy flag */
      const off = await offSet(userId);
      if (CATEGORY_KEYS.every((k) => off.has(k))) {
        await syncLegacyFlag(client, userId, false);
      }
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  console.log(`[emailPreferences] ✓ user=${userId} OFF ${cats.join(",")} via ${source}`);
  return getPreferences(userId);
}

/**
 * Turn categories back ON.
 */
export async function resubscribe(userId, categories) {
  const cats = normaliseCategories(categories);
  if (!userId || !cats.length) return getPreferences(userId);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    if (cats[0] === ALL) {
      await client.query(`DELETE FROM ${TABLE} WHERE user_id = $1`, [userId]);
    } else {
      const off = await offSet(userId);
      if (off.has(ALL)) {
        /* Expand "all" into explicit per-category rows, then remove the wanted ones */
        await client.query(
          `DELETE FROM ${TABLE} WHERE user_id = $1 AND category = '${ALL}'`,
          [userId]
        );
        for (const k of CATEGORY_KEYS) {
          if (cats.includes(k)) continue;
          await client.query(
            `INSERT INTO ${TABLE} (user_id, category, source)
             VALUES ($1, $2, 'expanded_from_all')
             ON CONFLICT (user_id, category) DO NOTHING`,
            [userId, k]
          );
        }
      }
      await client.query(
        `DELETE FROM ${TABLE} WHERE user_id = $1 AND category = ANY($2::text[])`,
        [userId, cats]
      );
    }

    await syncLegacyFlag(client, userId, true);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  console.log(`[emailPreferences] ✓ user=${userId} ON ${cats.join(",")}`);
  return getPreferences(userId);
}

/**
 * Replace the full set in one go (preference-centre "Save").
 * @param {Record<string, boolean>} map  { deals: false, weekly_digest: true, ... }
 */
export async function setPreferences(userId, map, meta = {}) {
  const on  = [];
  const off = [];
  for (const [k, v] of Object.entries(map ?? {})) {
    if (!isValidCategory(k) || k === ALL) continue;
    (v ? on : off).push(k);
  }
  if (on.length)  await resubscribe(userId, on);
  if (off.length) await unsubscribe(userId, off, meta);
  return getPreferences(userId);
}

/* ─────────────────────────────────────────────────────────────
   STATS (admin)
───────────────────────────────────────────────────────────── */
export async function unsubscribeStats() {
  const { rows } = await pool.query(
    `SELECT category, COUNT(*)::INT AS count
     FROM ${TABLE} GROUP BY category ORDER BY count DESC`
  );
  const byCategory = Object.fromEntries(rows.map((r) => [r.category, r.count]));
  const { rows: recent } = await pool.query(
    `SELECT COUNT(*)::INT AS count FROM ${TABLE}
     WHERE created_at >= NOW() - INTERVAL '7 days'`
  );
  return { by_category: byCategory, last_7_days: recent[0]?.count ?? 0 };
}

export default {
  EMAIL_CATEGORIES, CATEGORY_KEYS, ALL,
  ensureEmailPreferencesSchema,
  signUnsubscribeToken, verifyUnsubscribeToken,
  unsubscribeUrl, preferencesUrl, unsubscribeHeaders, eligibleSql,
  isUnsubscribed, getPreferences, unsubscribe, resubscribe, setPreferences,
  unsubscribeStats,
};
