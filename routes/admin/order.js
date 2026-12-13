
/**
 * routes/admin/orders.js
 *
 * Loemart Admin Orders — v2
 *
 * GET  /api/admin/orders
 * POST /api/admin/orders/:id/cancel
 */

import express from "express";
import { pool } from "../../config/db.js";
import { verifyAdmin } from "./middleware.js";

const router = express.Router();

router.use(verifyAdmin);

/* =========================================================
   GET ALL ORDERS
========================================================= */

router.get("/", async (req, res) => {
  try {
    const {
      rows: orders
    } = await pool.query(`
      SELECT
        o.id,
        o.tracking_id,
        o.status,

        o.subtotal,
        o.subtotal AS total,

        o.created_at,
        o.updated_at,
        o.shipped_at,
        o.delivered_at,

        o.seller_id,
        o.order_group_id,

        og.tracking_id AS parent_tracking_id,
        og.grand_total,
        og.payment_method,
        og.payment_status,

        og.user_id AS buyer_id,

        u.name AS buyer_name,
        u.email AS buyer_email,

        (
          SELECT COUNT(*)::int
          FROM public.order_items oi
          WHERE oi.order_id = o.id
        ) AS item_count,

        (
          SELECT COUNT(*)::int
          FROM public.orders related
          WHERE related.order_group_id = o.order_group_id
        ) AS group_order_count

      FROM public.orders o

      LEFT JOIN public.order_groups og
        ON og.id = o.order_group_id

      LEFT JOIN market.users u
        ON u.id = og.user_id

      ORDER BY o.created_at DESC

      LIMIT 300
    `);

    return res.json({
      success: true,
      data: orders,
      total: orders.length
    });

  } catch (err) {
    console.error(
      "[admin/orders] GET failed:",
      err
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch orders",
      error: err.message
    });
  }
});

/* =========================================================
   GET ORDER DETAILS
========================================================= */

router.get("/:id", async (req, res) => {
  try {
    const {
      rows: [order]
    } = await pool.query(`
      SELECT
        o.*,

        og.tracking_id AS parent_tracking_id,
        og.grand_total,
        og.payment_method,
        og.payment_status,
        og.delivery_fee,
        og.discount,
        og.user_id AS buyer_id,

        u.name AS buyer_name,
        u.email AS buyer_email

      FROM public.orders o

      LEFT JOIN public.order_groups og
        ON og.id = o.order_group_id

      LEFT JOIN market.users u
        ON u.id = og.user_id

      WHERE o.id = $1
    `, [req.params.id]);

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }

    const { rows: items } = await pool.query(`
      SELECT
        oi.id,
        oi.product_id,
        oi.variant_id,
        oi.variant_name,
        oi.sku,
        oi.quantity,
        oi.price,
        oi.image,
        p.name AS product_name,
        (oi.quantity * oi.price) AS line_total

      FROM public.order_items oi

      LEFT JOIN market.products p
        ON p.id = oi.product_id

      WHERE oi.order_id = $1
      ORDER BY oi.id
    `, [req.params.id]);

    return res.json({
      success: true,
      data: {
        ...order,
        items
      }
    });

  } catch (err) {
    console.error(
      "[admin/orders] Details failed:",
      err
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch order details",
      error: err.message
    });
  }
});

/* =========================================================
   CANCEL ORDER
========================================================= */

router.post("/:id/cancel", async (req, res) => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const {
      rows: [order]
    } = await client.query(`
      SELECT id, status
      FROM public.orders
      WHERE id = $1
      FOR UPDATE
    `, [req.params.id]);

    if (!order) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }

    if (["delivered", "received", "shipped", "out_for_delivery"].includes(order.status)) {
      await client.query("ROLLBACK");

      return res.status(400).json({
        success: false,
        message: "This order cannot be cancelled through this action."
      });
    }

    if (["cancelled", "failed_delivery"].includes(order.status)) {
      await client.query("ROLLBACK");

      return res.status(400).json({
        success: false,
        message: "This order cannot be cancelled from its current status."
      });
    }

    await client.query(`
      UPDATE public.orders
      SET
        status = 'cancelled',
        cancelled_at = NOW(),
        updated_at = NOW()
      WHERE id = $1
    `, [req.params.id]);

    await client.query(`
      UPDATE public.seller_earnings
      SET
        status = 'void',
        updated_at = NOW()
      WHERE order_id = $1
        AND status = 'pending'
    `, [req.params.id]);

    await client.query(`
      INSERT INTO public.order_status_history
      (
        order_id,
        order_group_id,
        from_status,
        to_status,
        changed_by_role,
        note
      )
      SELECT
        id,
        order_group_id,
        $2,
        'cancelled',
        'admin',
        'Order cancelled by administrator'
      FROM public.orders
      WHERE id = $1
    `, [req.params.id, order.status]);

    await client.query("COMMIT");

    return res.json({
      success: true,
      message: "Order cancelled successfully"
    });

  } catch (err) {
    await client.query("ROLLBACK");

    console.error(
      "[admin/orders] Cancel failed:",
      err
    );

    return res.status(500).json({
      success: false,
      message: "Failed to cancel order",
      error: err.message
    });

  } finally {
    client.release();
  }
});

export default router;
