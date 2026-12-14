// routes/admin/orders.js
import express from "express";
import { pool } from "../../config/db.js";
import { verifyAdmin } from "./middleware.js";

const router = express.Router();
router.use(verifyAdmin);

const CANCELLABLE = ["pending", "confirmed", "processing"];
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/* Same rules as the seller route */
function groupStatus(statuses) {
  const active = statuses.filter((s) => s !== "cancelled");
  if (!active.length) return "cancelled";
  if (active.every((s) => s === "received")) return "received";
  if (active.every((s) => ["delivered", "received"].includes(s))) return "delivered";
  if (active.some((s) => ["shipped", "out_for_delivery", "delivered", "received"].includes(s)))
    return "shipped";
  if (active.includes("processing")) return "processing";
  if (active.every((s) => s === "confirmed")) return "confirmed";
  return "pending";
}

/* GET /  -> list orders */
router.get("/", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT o.id, o.tracking_id, o.status,
             o.subtotal AS total, o.created_at,
             u.name AS buyer_name, u.email AS buyer_email,
             (SELECT COUNT(*)::int FROM public.order_items oi
               WHERE oi.order_id = o.id) AS item_count
      FROM public.orders o
      LEFT JOIN public.order_groups og ON og.id = o.order_group_id
      LEFT JOIN market.users u ON u.id = og.user_id
      ORDER BY o.created_at DESC
      LIMIT 300
    `);
    res.json(rows);
  } catch (err) {
    console.error("[admin/orders] list:", err.message);
    res.status(500).json({ error: err.message });
  }
});

/* POST /:id/cancel */
router.post("/:id/cancel", async (req, res) => {
  const { id } = req.params;
  if (!UUID_RE.test(id)) return res.status(404).json({ error: "Order not found" });

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const { rows: [order] } = await client.query(
      `SELECT status, order_group_id FROM public.orders WHERE id = $1 FOR UPDATE`,
      [id]
    );

    if (!order) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Order not found" });
    }

    if (!CANCELLABLE.includes(order.status)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: `Cannot cancel a "${order.status}" order` });
    }

    await client.query(
      `UPDATE public.orders
       SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [id]
    );

    await client.query(
      `INSERT INTO public.order_status_history
         (order_id, order_group_id, from_status, to_status,
          changed_by, changed_by_role, note)
       VALUES ($1, $2, $3, 'cancelled', $4, 'admin', 'Cancelled by admin')`,
      [id, order.order_group_id, order.status, req.admin?.id ?? req.user?.id ?? null]
    );

    await client.query(
      `UPDATE public.seller_earnings
       SET status = 'void', updated_at = NOW()
       WHERE order_id = $1 AND status = 'pending'`,
      [id]
    );

    if (order.order_group_id) {
      const { rows } = await client.query(
        `SELECT status FROM public.orders WHERE order_group_id = $1`,
        [order.order_group_id]
      );
      await client.query(
        `UPDATE public.order_groups SET status = $1 WHERE id = $2`,
        [groupStatus(rows.map((r) => r.status)), order.order_group_id]
      );
    }

    await client.query("COMMIT");
    res.json({ success: true });
  } catch (err) {
    await client?.query("ROLLBACK").catch(() => {});
    console.error("[admin/orders] cancel:", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    client?.release();
  }
});

export default router;
