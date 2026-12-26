// routes/admin/marketnewsletter.js
// Dedicated admin API for the Market Newsletter.
// Mounted at /api/admin/market-newsletter by routes/admin.js.

import express from "express";
import { pool } from "../../config/db.js";
import { eligibleSql, unsubscribeStats } from "../../services/emailPreferences.js";
import {
  buildMarketNewsletterHtml,
  fetchMarketTopProducts,
  fetchMarketCategorySections,
  sendTestMarketNewsletter,
  send4DayMarketNewsletter,
  sendWeeklyMarketNewsletter,
  MIN_NEWSLETTER_PRODUCTS,
} from "../../services/marketNewsletter.js";

const router = express.Router();

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const runInBackground = (label, task) => {
  Promise.resolve()
    .then(task)
    .then((result) => console.log(`[market-newsletter] ${label} completed:`, result))
    .catch((error) => console.error(`[market-newsletter] ${label} failed:`, error.message));
};

router.get("/stats", async (_req, res) => {
  try {
    const [sent, recent, eligible, failed, unsubs] = await Promise.all([
      pool.query("SELECT COUNT(*)::INT AS count FROM public.market_newsletter_logs WHERE status = 'sent'"),
      pool.query("SELECT COUNT(*)::INT AS count FROM public.market_newsletter_logs WHERE status = 'sent' AND sent_at >= NOW() - INTERVAL '4 days'"),
      pool.query(`SELECT COUNT(*)::INT AS count FROM public.users u
                  WHERE u.newsletter_opted_in = TRUE
                    AND u.email_verified = TRUE
                    AND u.status NOT IN ('banned', 'deleted', 'flagged')
                    AND ${eligibleSql("u", "market_newsletter")}`),
      pool.query("SELECT COUNT(*)::INT AS count FROM public.market_newsletter_logs WHERE status = 'failed'"),
      unsubscribeStats().catch(() => ({ by_category: {}, last_7_days: 0 })),
    ]);

    return res.json({
      success: true,
      stats: {
        total_sent: sent.rows[0]?.count || 0,
        sent_last_4days: recent.rows[0]?.count || 0,
        eligible_users: eligible.rows[0]?.count || 0,
        unsubscribes: unsubs,
        total_failed: failed.rows[0]?.count || 0,
      },
    });
  } catch (error) {
    console.error("[market-newsletter] stats:", error.message);
    return res.status(500).json({ success: false, error: "Unable to load Market Newsletter statistics." });
  }
});

router.get("/logs", async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const values = [];
    const where = [];

    if (["sent", "failed"].includes(String(req.query.status || ""))) {
      values.push(String(req.query.status));
      where.push(`nl.status = $${values.length}`);
    }

    const search = String(req.query.search || "").trim().slice(0, 120);
    if (search) {
      values.push(`%${search}%`);
      where.push(`(u.email ILIKE $${values.length} OR u.name ILIKE $${values.length})`);
    }

    values.push(limit);
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const { rows } = await pool.query(
      `SELECT nl.id, nl.week_key, nl.status, nl.error_message, nl.sent_at,
              u.email AS user_email, u.name AS user_name
       FROM public.market_newsletter_logs nl
       LEFT JOIN public.users u ON u.id = nl.user_id
       ${whereSql}
       ORDER BY nl.sent_at DESC
       LIMIT $${values.length}`,
      values
    );

    return res.json({ success: true, logs: rows });
  } catch (error) {
    console.error("[market-newsletter] logs:", error.message);
    return res.status(500).json({ success: false, error: "Unable to load Market Newsletter logs." });
  }
});

router.post("/test", async (req, res) => {
  try {
    const targetEmail = String(req.body?.email || "").trim().toLowerCase();
    if (!emailPattern.test(targetEmail)) {
      return res.status(400).json({ success: false, error: "Enter a valid email address." });
    }

    const result = await sendTestMarketNewsletter(targetEmail);
    if (!result.success) return res.status(400).json(result);

    await pool.query(
      `INSERT INTO admin_logs (admin_id, action, target_type, details)
       VALUES ($1, 'send_test_market_newsletter', 'market_newsletter', $2)`,
      [req.admin?.id ?? null, `Sent Market Newsletter test to ${targetEmail}`]
    ).catch(() => {});

    return res.json(result);
  } catch (error) {
    console.error("[market-newsletter] test:", error.message);
    return res.status(500).json({ success: false, error: "Unable to send the Market Newsletter test." });
  }
});

router.post("/trigger-4day", async (req, res) => {
  runInBackground("4-day dispatch", send4DayMarketNewsletter);

  await pool.query(
    `INSERT INTO admin_logs (admin_id, action, target_type, details)
     VALUES ($1, 'trigger_4day_market_newsletter', 'market_newsletter', 'Started Market Newsletter 4-day batch')`,
    [req.admin?.id ?? null]
  ).catch(() => {});

  return res.json({
    success: true,
    message: "Market Newsletter 4-day dispatch started in the background.",
  });
});

router.post("/trigger-weekly", async (req, res) => {
  runInBackground("weekly dispatch", sendWeeklyMarketNewsletter);

  await pool.query(
    `INSERT INTO admin_logs (admin_id, action, target_type, details)
     VALUES ($1, 'trigger_weekly_market_newsletter', 'market_newsletter', 'Started Market Newsletter weekly digest')`,
    [req.admin?.id ?? null]
  ).catch(() => {});

  return res.json({
    success: true,
    message: "Market Newsletter weekly dispatch started in the background.",
  });
});

router.get("/preview", async (_req, res) => {
  try {
    const [products, sections] = await Promise.all([
      fetchMarketTopProducts(7),
      fetchMarketCategorySections(),
    ]);

    // Same threshold the real dispatch uses, so the preview reflects reality.
    if (products.length < MIN_NEWSLETTER_PRODUCTS) {
      return res.status(404).json({
        success: false,
        error: `At least ${MIN_NEWSLETTER_PRODUCTS} active Market products are needed for the preview.`,
      });
    }

    const html = buildMarketNewsletterHtml({ name: "there" }, products, sections);
    return res.json({ success: true, html });
  } catch (error) {
    console.error("[market-newsletter] preview:", error.message);
    return res.status(500).json({ success: false, error: "Unable to build the Market Newsletter preview." });
  }
});

export default router;
