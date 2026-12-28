/**
 * routes/admin/monthlycampaign.js   →  /api/admin/monthly-campaign
 * (verifyAdmin is applied by the parent router in routes/admin.js)
 *
 *  GET  /stats                 totals, eligible, pending for current month, per-month history
 *  GET  /logs?limit&month      recent dispatch log
 *  GET  /issue?month=YYYY-MM   admin note for that month (headline/message/CTA/enabled)
 *  PUT  /issue                 { month?, headline, message, cta_label, cta_url, enabled }
 *  GET  /preview?month&email   rendered HTML + subject for a sample user (no send)
 *  POST /test                  { email, month? }   real email to one address
 *  POST /trigger               { month?, limit?, force? }   start dispatch in background
 */

import express from "express";
import {
  sendMonthlyCampaign,
  sendTestMonthlyCampaign,
  previewMonthlyCampaign,
  monthlyCampaignStats,
  monthlyCampaignLogs,
  getIssue,
  saveIssue,
  resolveMonth,
  resolveNote,
  defaultNoteFor,
} from "../../services/monthlyCampaign.js";

const router = express.Router();
let running = false;

const monthParam = (v) => (typeof v === "string" && /^\d{4}-\d{2}$/.test(v) ? v : undefined);

router.get("/stats", async (_req, res) => {
  try {
    const stats = await monthlyCampaignStats();
    return res.json({ success: true, stats: { ...stats, running } });
  } catch (err) {
    console.error("[admin/monthly-campaign/stats]", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get("/logs", async (req, res) => {
  try {
    const logs = await monthlyCampaignLogs({ limit: req.query.limit, month: monthParam(req.query.month) });
    return res.json({ success: true, logs });
  } catch (err) {
    console.error("[admin/monthly-campaign/logs]", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get("/issue", async (req, res) => {
  try {
    const m = resolveMonth(monthParam(req.query.month));
    const [issue, effective] = await Promise.all([getIssue(m.key), resolveNote(m)]);
    return res.json({
      success: true,
      month_key: m.key,
      month_label: `${m.label} ${m.year}`,
      issue: issue ?? { month_key: m.key, headline: "", message: "", cta_label: "", cta_url: "", enabled: true },
      /* what will actually be sent if nothing changes */
      effective,
      default_note: defaultNoteFor(m),
    });
  } catch (err) {
    console.error("[admin/monthly-campaign/issue]", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.put("/issue", async (req, res) => {
  try {
    const m = resolveMonth(monthParam(req.body?.month));
    const { headline, message, cta_label, cta_url, enabled } = req.body ?? {};
    const issue = await saveIssue(
      m.key,
      { headline, message, cta_label, cta_url, enabled: typeof enabled === "boolean" ? enabled : undefined },
      req.admin?.email ?? req.admin?.id ?? null
    );
    return res.json({ success: true, month_key: m.key, issue });
  } catch (err) {
    console.error("[admin/monthly-campaign/issue PUT]", err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
});

router.get("/preview", async (req, res) => {
  try {
    const out = await previewMonthlyCampaign({ month: monthParam(req.query.month), email: req.query.email });
    if (req.query.raw === "1") return res.type("html").send(out.html);
    return res.json({ success: true, ...out });
  } catch (err) {
    console.error("[admin/monthly-campaign/preview]", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post("/test", async (req, res) => {
  const email = String(req.body?.email ?? req.body?.targetEmail ?? "").trim();
  if (!email) return res.status(400).json({ success: false, error: "email is required" });
  try {
    const result = await sendTestMonthlyCampaign(email, { month: monthParam(req.body?.month) });
    return res.status(result.success ? 200 : 500).json(result);
  } catch (err) {
    console.error("[admin/monthly-campaign/test]", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post("/trigger", async (req, res) => {
  if (running) return res.status(409).json({ success: false, error: "A dispatch is already running." });
  const opts = {
    month: monthParam(req.body?.month),
    limit: Number.isFinite(Number(req.body?.limit)) && Number(req.body.limit) > 0 ? Number(req.body.limit) : undefined,
    force: req.body?.force === true,
  };
  running = true;
  sendMonthlyCampaign(opts)
    .catch((err) => console.error("[admin/monthly-campaign/trigger] failed:", err.message))
    .finally(() => { running = false; });
  const m = resolveMonth(opts.month);
  return res.json({
    success: true,
    message: `Monthly roundup for ${m.label} ${m.year} started in the background${opts.limit ? ` (max ${opts.limit} users)` : ""}.`,
    month_key: m.key,
  });
});

export default router;
