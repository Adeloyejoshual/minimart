import express from "express";
import { pool } from "../../server.js";
import { verifyAdmin, requireSuperAdmin } from "./middleware.js";
import { sendRefundNotification } from "../../services/notificationService.js";

const router = express.Router();
router.use(verifyAdmin);

router.get("/", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT p.id, p.amount, p.status, p.type, p.method,
             p.reference, p.created_at, p.updated_at,
             u.name AS user, u.email AS user_email
      FROM payments p
      LEFT JOIN public.users u ON u.id = p.seller_id
      ORDER BY p.created_at DESC LIMIT 500
    `);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post("/:id/refund", requireSuperAdmin, async (req, res) => {
  try {
    const reason = (req.body?.reason ?? "").trim() || null;

    const { rows: [payment] } = await pool.query(
      `UPDATE payments p SET status='refunded', updated_at=NOW()
       WHERE p.id=$1
       RETURNING p.id, p.amount, p.reference, p.seller_id,
                 (SELECT u.name  FROM public.users u WHERE u.id = p.seller_id) AS user_name,
                 COALESCE(p.email, (SELECT u.email FROM public.users u WHERE u.id = p.seller_id)) AS user_email`,
      [req.params.id]
    );
    if (!payment) return res.status(404).json({ error: "Payment not found" });

    await pool.query(
      `INSERT INTO admin_logs (admin_id, action, target_type, target_id, details)
       VALUES ($1,'refund_payment','payment',$2,$3)`,
      [req.admin.id, req.params.id, `Refunded payment ${req.params.id}${reason ? ` — ${reason}` : ""}`]
    ).catch(() => {});

    // Email the payer (fire & forget)
    sendRefundNotification({
      to:      payment.user_email,
      name:    payment.user_name,
      amount:  payment.amount,
      orderId: payment.reference || payment.id,
      reason,
    }).catch((err) => console.warn("[admin/payments/refund] email failed:", err.message));

    res.json({ success: true, emailed: Boolean(payment.user_email) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

export default router;