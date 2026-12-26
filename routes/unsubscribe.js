/**
 * routes/unsubscribe.js   →   mounted at /api/unsubscribe
 *
 * Public preference centre. Identifies the user either by
 *   • a signed token `t` from an email link (no login needed), or
 *   • the normal Bearer session (soft — never blocks).
 *
 *  GET  /categories           list of categories (static)
 *  GET  /status?t=            current preferences
 *  POST /                     { t?, categories: [...] | "all", reason? }  → OFF
 *  POST /resubscribe          { t?, categories: [...] | "all" }           → ON
 *  PUT  /                     { t?, preferences: { key: bool } }          → replace
 *  POST /one-click?t=&c=      RFC 8058 (mail-client "Unsubscribe" button)
 *  GET  /one-click?t=&c=      browsers hitting the header URL → redirect to page
 */

import express   from "express";
import rateLimit from "express-rate-limit";
import { softAuth } from "../middleware/auth.js";
import {
  EMAIL_CATEGORIES,
  ALL,
  isValidCategory,
  normaliseCategories,
  verifyUnsubscribeToken,
  getPreferences,
  unsubscribe,
  resubscribe,
  setPreferences,
} from "../services/emailPreferences.js";

const router  = express.Router();
const APP_URL = (process.env.FRONTEND_URL || "https://loemart.com").replace(/\/$/, "");

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many requests. Please try again later." },
});
router.use(limiter);

/* ── helpers ─────────────────────────────────────────────── */
const ok   = (res, data = {}) => res.json({ success: true, ...data });
const fail = (res, status, message) => res.status(status).json({ success: false, message });

/** token user wins (it's what the email link encodes); else the session user */
function resolveUser(req) {
  const t = req.query.t ?? req.body?.t ?? req.body?.token;
  if (t) {
    const uid = verifyUnsubscribeToken(String(t));
    if (uid) return { userId: uid, via: "token" };
    return { userId: null, via: "token", invalid: true };
  }
  if (req.user?.id) return { userId: req.user.id, via: "session" };
  return { userId: null, via: null };
}

const categoriesPayload = () =>
  Object.entries(EMAIL_CATEGORIES).map(([key, v]) => ({ key, ...v }));

/* ── GET /categories ─────────────────────────────────────── */
router.get("/categories", (_req, res) => ok(res, { categories: categoriesPayload() }));

/* ── GET /status ─────────────────────────────────────────── */
router.get("/status", softAuth, async (req, res) => {
  const { userId, invalid } = resolveUser(req);
  if (invalid) return fail(res, 400, "This unsubscribe link is invalid or has been tampered with.");
  if (!userId) return fail(res, 401, "Open this page from a link in one of our emails, or sign in.");
  try {
    const prefs = await getPreferences(userId);
    return ok(res, { ...prefs, email: req.user?.email ?? null });
  } catch (err) {
    console.error("[unsubscribe] status:", err.message);
    return fail(res, 500, "Could not load your email preferences.");
  }
});

/* ── POST /   (unsubscribe) ──────────────────────────────── */
router.post("/", softAuth, async (req, res) => {
  const { userId, invalid, via } = resolveUser(req);
  if (invalid) return fail(res, 400, "This unsubscribe link is invalid or has been tampered with.");
  if (!userId) return fail(res, 401, "Open this page from a link in one of our emails, or sign in.");

  const cats = normaliseCategories(req.body?.categories ?? req.body?.category ?? ALL);
  if (!cats.length) return fail(res, 400, "Unknown email category.");

  try {
    const prefs = await unsubscribe(userId, cats, {
      source: via === "token" ? "email_link" : "settings",
      reason: req.body?.reason,
    });
    return ok(res, {
      message: cats[0] === ALL
        ? "You've been unsubscribed from all marketing emails."
        : `You've been unsubscribed from ${cats.map((c) => EMAIL_CATEGORIES[c].label).join(", ")}.`,
      ...prefs,
    });
  } catch (err) {
    console.error("[unsubscribe] POST:", err.message);
    return fail(res, 500, "Could not update your email preferences.");
  }
});

/* ── POST /resubscribe ───────────────────────────────────── */
router.post("/resubscribe", softAuth, async (req, res) => {
  const { userId, invalid } = resolveUser(req);
  if (invalid) return fail(res, 400, "This link is invalid or has been tampered with.");
  if (!userId) return fail(res, 401, "Open this page from a link in one of our emails, or sign in.");

  const cats = normaliseCategories(req.body?.categories ?? req.body?.category ?? ALL);
  if (!cats.length) return fail(res, 400, "Unknown email category.");

  try {
    const prefs = await resubscribe(userId, cats);
    return ok(res, { message: "Welcome back — you're subscribed again.", ...prefs });
  } catch (err) {
    console.error("[unsubscribe] resubscribe:", err.message);
    return fail(res, 500, "Could not update your email preferences.");
  }
});

/* ── PUT /   (replace full set) ──────────────────────────── */
router.put("/", softAuth, async (req, res) => {
  const { userId, invalid, via } = resolveUser(req);
  if (invalid) return fail(res, 400, "This link is invalid or has been tampered with.");
  if (!userId) return fail(res, 401, "Open this page from a link in one of our emails, or sign in.");

  const map = req.body?.preferences;
  if (!map || typeof map !== "object") return fail(res, 400, "preferences object required.");

  try {
    const prefs = await setPreferences(userId, map, {
      source: via === "token" ? "email_link" : "settings",
      reason: req.body?.reason,
    });
    return ok(res, { message: "Email preferences saved.", ...prefs });
  } catch (err) {
    console.error("[unsubscribe] PUT:", err.message);
    return fail(res, 500, "Could not save your email preferences.");
  }
});

/* ── ONE-CLICK (RFC 8058) ────────────────────────────────── */
/* Mail clients POST here with `List-Unsubscribe=One-Click` and no cookies.
   Must respond 2xx fast and must not require any further interaction. */
router.post(
  "/one-click",
  express.urlencoded({ extended: false }),
  async (req, res) => {
    const uid = verifyUnsubscribeToken(String(req.query.t ?? req.body?.t ?? ""));
    if (!uid) return res.status(400).send("Invalid token");

    const c = String(req.query.c ?? req.body?.c ?? ALL);
    const category = isValidCategory(c) ? c : ALL;

    try {
      await unsubscribe(uid, [category], { source: "one_click" });
      return res.status(200).send("Unsubscribed");
    } catch (err) {
      console.error("[unsubscribe] one-click:", err.message);
      return res.status(500).send("Error");
    }
  }
);

/* A human (or a mail client without RFC 8058 support) opened the header URL */
router.get("/one-click", (req, res) => {
  const t = encodeURIComponent(String(req.query.t ?? ""));
  const c = isValidCategory(String(req.query.c ?? "")) ? String(req.query.c) : ALL;
  return res.redirect(302, `${APP_URL}/unsubscribe?t=${t}&c=${c}`);
});

export default router;
