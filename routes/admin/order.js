/**
 * routes/admin/orders.js
 *
 * Loemart Admin Orders — v2
 *
 * GET  /api/admin/orders
 * GET  /api/admin/orders/:id
 * POST /api/admin/orders/:id/cancel
 */

import express from "express";
import { pool } from "../../config/db.js";
import { verifyAdmin } from "./middleware.js";

const router = express.Router();

// Keep in sync with CANCELLABLE in Orders.jsx
const CANCELLABLE = ["pending", "processing", "active"];

router.use(verifyAdmin);

/** Logs the real error and sends a safe message to the client. */
function fail(res, label, message, err) {
  // 22P02: the id is not in a valid format
  if (err.code === "22P02") {
    return res.status(404).json({ success: false, message: "Order not found" });
  }
  console.error(`[admin/orders] ${label} failed:`, err);
  return res.status(500).json({ success: false, message });
}

const ORDER_JOINS = `
  FROM public.orders o
  LEFT JOIN public.order_groups og ON og.id = o.order_group_id
  LEFT JOIN market.users u ON u.id = og.user_id
`;

const GROUP_COLUMNS = `
  og.tracking_id AS parent_tracking_id,
  og.grand_total,
  og.payment_method,
  og.payment_status,
  og.user_id AS buyer_id,
  u.name AS buyer_name,
  u.email AS buyer_email
`;

/* ---------- List ---------- */

router.get("/", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        o.id, o.tracking_id, o.status,
        o.subtotal, o.subtotal AS total,
        o.created_at, o.updated_at, o.shipped_at, o.delivered_at,
        o.seller_id, o.order_group_id,
        ${GROUP_COLUMNS},
        (SELECT COUNT(*)::int FROM public.order_items oi
          WHERE oi.order_id = o.id) AS item_count,
        (SELECT COUNT(*)::int FROM public.orders r
          WHERE r.order_group_id = o.order_group_id) AS group_order_count
      ${ORDER_JOINS}
      ORDER BY o.created_at DESC
      LIMIT 300
    `);

    return res.json({ success: true, data: rows, total: rows.length });
  } catch (err) {
    return fail(res, "List", "Failed to fetch orders", err);
  }
});

/* ---------- Details ---------- */

router.get("/:id", async (req, res) => {
  try {
    const { rows: [order] } = await pool.query(`
      SELECT o.*, ${GROUP_COLUMNS}, og.delivery_fee, og.discount
      ${ORDER_JOINS}
      WHERE o.id = $1
    `, [req.params.id]);

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const { rows: items } = await pool.query(`
      SELECT
        oi.id, oi.product_id, oi.variant_id, oi.variant_name, oi.sku,
        oi.quantity, oi.price, oi.image,
        p.name AS product_name,
        (oi.quantity * oi.price) AS line_total
      FROM public.order_items oi
      LEFT JOIN market.products p ON p.id = oi.product_id
      WHERE oi.order_id = $1
      ORDER BY oi.id
    `, [req.params.id]);

    return res.json({ success: true, data: { ...order, items } });
  } catch (err) {
    return fail(res, "Details", "Failed to fetch order details", err);
  }
});

/* ---------- Cancel ---------- */

router.post("/:id/cancel", async (req, res) => {
  const { id } = req.params;
  let client;

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const { rows: [order] } = await client.query(`
      SELECT status, order_group_id
      FROM public.orders
      WHERE id = $1
      FOR UPDATE
    `, [id]);

    if (!order) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (!CANCELLABLE.includes(order.status)) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: `An order with status "${order.status}" cannot be cancelled.`
      });
    }

    await client.query(`
      UPDATE public.orders
      SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
      WHERE id = $1
    `, [id]);

    await client.query(`
      UPDATE public.seller_earnings
      SET status = 'void', updated_at = NOW()
      WHERE order_id = $1 AND status = 'pending'
    `, [id]);

    await client.query(`
      INSERT INTO public.order_status_history
        (order_id, order_group_id, from_status, to_status, changed_by_role, note)
      VALUES
        ($1, $2, $3, 'cancelled', 'admin', 'Order cancelled by administrator')
    `, [id, order.order_group_id, order.status]);

    await client.query("COMMIT");
    return res.json({ success: true, message: "Order cancelled successfully" });
  } catch (err) {
    await client?.query("ROLLBACK").catch(() => {});
    return fail(res, "Cancel", "Failed to cancel order", err);
  } finally {
    client?.release();
  }
});

export default router;
