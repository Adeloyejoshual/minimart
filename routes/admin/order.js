// routes/admin/orders.js
import express from "express";
import { pool } from "../../config/db.js";
import { verifyAdmin } from "./middleware.js";
import { sendShipmentNotifications } from "../../services/orderShipNotification.js";
import { sendCancelledNotifications } from "../../services/orderDeliveryNotification.js";
import { syncShippedOrderToDelivery } from "../../services/deliveryIntegration.js";
import { bulkAdvance, BULK_ACTIONS } from "../../services/adminOrderTransitions.js";
import { withTimeout, summarizeEmails } from "../../services/emailDelivery.js";

/* How long a request waits for notification emails before responding.
   Emails keep sending in the background if this elapses. */
const NOTIFY_WAIT_MS = 12_000;

const router = express.Router();
router.use(verifyAdmin);

const CANCELLABLE = ["pending", "confirmed", "processing"];
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const ADMIN_TRANSITIONS = {
  pending: ["confirmed"],
  confirmed: ["processing"],
  processing: ["shipped"],
};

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

/* GET / -> list seller sub-orders */
router.get("/", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT o.id, o.tracking_id, o.status,
             o.subtotal AS total, o.created_at,
             o.order_group_id,
             og.tracking_id AS parent_tracking_id,
             og.status      AS group_status,
             og.grand_total AS group_total,
             u.name AS buyer_name, u.email AS buyer_email,
             s.name AS seller_name,
             (SELECT COUNT(*)::int FROM public.order_items oi
               WHERE oi.order_id = o.id) AS item_count
      FROM public.orders o
      LEFT JOIN public.order_groups og ON og.id = o.order_group_id
      LEFT JOIN market.users u ON u.id = og.user_id
      LEFT JOIN market.users s ON s.id = o.seller_id
      ORDER BY og.created_at DESC NULLS LAST, o.created_at DESC
      LIMIT 300
    `);
    res.json(rows);
  } catch (err) {
    console.error("[admin/orders] list:", err.message);
    res.status(500).json({ error: "Failed to fetch orders" });
  }
});

/* POST /bulk -> apply one action to many seller sub-orders at once
   body: { ids?: uuid[], orderGroupId?: uuid, action: confirmed|processing|shipped|delivered|cancelled, note?: string }
   Each sub-order is fast-forwarded through the intermediate stages
   (pending → confirmed → processing → shipped → delivered) in its own
   transaction, so one bad row never blocks the rest. */
router.post("/bulk", async (req, res) => {
  const { ids = [], orderGroupId, action, note } = req.body ?? {};

  if (!BULK_ACTIONS.includes(action)) {
    return res.status(400).json({
      success: false,
      message: `Invalid action "${action}". Use one of: ${BULK_ACTIONS.join(", ")}`,
    });
  }

  const cleanIds = Array.isArray(ids) ? ids.filter((id) => UUID_RE.test(String(id))) : [];
  const groupId  = orderGroupId && UUID_RE.test(String(orderGroupId)) ? orderGroupId : null;

  if (!cleanIds.length && !groupId) {
    return res.status(400).json({ success: false, message: "Provide ids[] or orderGroupId" });
  }
  if (cleanIds.length > 200) {
    return res.status(400).json({ success: false, message: "Maximum 200 orders per bulk action" });
  }

  try {
    const summary = await bulkAdvance({
      orderIds    : cleanIds,
      orderGroupId: groupId,
      target      : action,
      adminId     : req.admin?.id ?? null,
      note        : note?.trim() || null,
    });

    const label = action.replaceAll("_", " ");
    const parts = [`${summary.updated.length} marked ${label}`];
    if (summary.skipped.length) parts.push(`${summary.skipped.length} skipped`);
    if (summary.failed.length)  parts.push(`${summary.failed.length} failed`);

    /* Email outcome across all updated sub-orders */
    const emailResults = summary.updated.flatMap((r) => Object.values(r.notifications?.emails ?? {})).filter(Boolean);
    const emailsSent   = emailResults.filter((r) => r.ok).length;
    const emailsFailed = emailResults.filter((r) => !r.ok && !r.skipped);
    const emailsPending= summary.updated.filter((r) => r.notifications?.pending).length;
    if (emailsSent)          parts.push(`${emailsSent} email${emailsSent === 1 ? "" : "s"} sent`);
    if (emailsFailed.length) parts.push(`${emailsFailed.length} email${emailsFailed.length === 1 ? "" : "s"} FAILED (${emailsFailed[0].error})`);
    if (emailsPending)       parts.push(`${emailsPending} still sending`);

    return res.status(summary.failed.length && !summary.updated.length ? 500 : 200).json({
      success: summary.failed.length === 0,
      message: parts.join(", "),
      data   : summary,
    });
  } catch (err) {
    console.error("[admin/orders] bulk:", err.message);
    return res.status(500).json({ success: false, message: `Bulk update failed: ${err.message}` });
  }
});

/* GET /group/:groupId -> the buyer's full checkout: parent order + every seller sub-order with items */
router.get("/group/:groupId", async (req, res) => {
  const { groupId } = req.params;
  if (!UUID_RE.test(groupId)) return res.status(404).json({ success: false, message: "Order not found" });

  try {
    const { rows: [group] } = await pool.query(
      `SELECT
         og.id, og.tracking_id, og.status, og.created_at,
         og.grand_total, og.delivery_fee, og.discount, og.coupon_code,
         og.payment_method, og.payment_status, og.notes AS order_notes,
         u.id    AS buyer_id,
         u.name  AS buyer_name,
         u.email AS buyer_email,
         a.recipient_name,
         a.phone AS buyer_phone,
         a.address_line, a.bus_stop, a.landmark, a.city, a.state
       FROM public.order_groups og
       LEFT JOIN market.users          u ON u.id = og.user_id
       LEFT JOIN public.user_addresses a ON a.id = og.address_id
       WHERE og.id = $1`,
      [groupId]
    );
    if (!group) return res.status(404).json({ success: false, message: "Order not found" });

    const { rows: orders } = await pool.query(
      `SELECT
         o.id, o.tracking_id, o.status, o.subtotal, o.created_at, o.updated_at,
         o.shipped_at, o.delivered_at, o.seller_id,
         s.name         AS seller_name,
         s.email        AS seller_email,
         s.phone_number AS seller_phone,
         d.dispatch_code,
         d.status       AS dispatch_status,
         d.estimated_at,
         d.failure_reason,
         da.name        AS agent_name,
         da.phone       AS agent_phone
       FROM public.orders o
       LEFT JOIN market.users            s  ON s.id = o.seller_id
       LEFT JOIN public.order_dispatches d  ON d.order_id = o.id
       LEFT JOIN public.delivery_agents  da ON da.id = d.agent_id
       WHERE o.order_group_id = $1
       ORDER BY o.created_at ASC, o.id ASC`,
      [groupId]
    );

    let items = [];
    if (orders.length) {
      ({ rows: items } = await pool.query(
        `SELECT
           oi.id, oi.order_id, oi.product_id, oi.variant_id, oi.variant_name, oi.sku,
           oi.quantity, oi.price, oi.image,
           p.name AS product_name,
           (oi.quantity * oi.price) AS line_total
         FROM public.order_items oi
         LEFT JOIN market.products p ON p.id = oi.product_id
         WHERE oi.order_id = ANY($1)
         ORDER BY oi.id`,
        [orders.map((o) => o.id)]
      ));
    }

    const byOrder = new Map();
    for (const it of items) {
      if (!byOrder.has(it.order_id)) byOrder.set(it.order_id, []);
      byOrder.get(it.order_id).push(it);
    }

    return res.json({
      success: true,
      data: {
        group,
        orders: orders.map((o) => ({ ...o, items: byOrder.get(o.id) ?? [] })),
      },
    });
  } catch (err) {
    console.error("[admin/orders] group detail:", err.message);
    return res.status(500).json({ success: false, message: `Failed to load order: ${err.message}` });
  }
});

/* GET /:id -> one seller sub-order with seller contact and line items */
router.get("/:id", async (req, res) => {
  const { id } = req.params;
  if (!UUID_RE.test(id)) return res.status(404).json({ success: false, message: "Order not found" });

  try {
    const { rows: [order] } = await pool.query(
      `SELECT
         o.*,
         og.tracking_id AS parent_tracking_id,
         og.grand_total,
         og.payment_method,
         og.payment_status,
         og.delivery_fee,
         og.discount,
         og.coupon_code,
         og.notes AS order_notes,
         u.name AS buyer_name,
         u.email AS buyer_email,
         a.recipient_name,
         a.phone AS buyer_phone,
         a.address_line,
         a.bus_stop,
         a.landmark,
         a.city,
         a.state,
         s.name AS seller_name,
         s.email AS seller_email,
         s.phone_number AS seller_phone,
         d.id AS dispatch_id,
         d.dispatch_code,
         d.status AS dispatch_status,
         d.estimated_at,
         d.out_for_delivery_at,
         d.delivered_at AS dispatch_delivered_at,
         d.failure_reason,
         da.name AS agent_name,
         da.phone AS agent_phone,
         da.vehicle_type AS agent_vehicle
       FROM public.orders o
       LEFT JOIN public.order_groups og ON og.id = o.order_group_id
       LEFT JOIN public.user_addresses a ON a.id = og.address_id
       LEFT JOIN market.users u ON u.id = og.user_id
       LEFT JOIN market.users s ON s.id = o.seller_id
       LEFT JOIN public.order_dispatches d ON d.order_id = o.id
       LEFT JOIN public.delivery_agents da ON da.id = d.agent_id
       WHERE o.id = $1`,
      [id]
    );

    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    const { rows: items } = await pool.query(
      `SELECT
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
       LEFT JOIN market.products p ON p.id = oi.product_id
       WHERE oi.order_id = $1
       ORDER BY oi.id`,
      [id]
    );

    let history = [];
    try {
      const { rows } = await pool.query(
        `SELECT from_status, to_status, changed_by, changed_by_role, note, created_at
         FROM public.order_status_history
         WHERE order_id = $1
         ORDER BY created_at ASC`,
        [id]
      );
      history = rows;
    } catch (err) {
      console.warn("[admin/orders] status history unavailable:", err.message);
    }

    return res.json({ success: true, data: { ...order, items, history } });
  } catch (err) {
    console.error("[admin/orders] detail:", err.message);
    return res.status(500).json({ success: false, message: "Failed to load order details" });
  }
});

/* PATCH /:id/status -> admin advances the seller sub-order through seller-side stages */
router.patch("/:id/status", async (req, res) => {
  const { id } = req.params;
  const { status, note } = req.body ?? {};
  if (!UUID_RE.test(id)) return res.status(404).json({ success: false, message: "Order not found" });

  const client = await pool.connect();
  let committed = false;

  try {
    await client.query("BEGIN");

    const { rows: [order] } = await client.query(
      `SELECT id, status, tracking_id, seller_id, order_group_id, updated_at
       FROM public.orders
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );

    if (!order) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const allowed = ADMIN_TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(status)) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        success: false,
        message: `Cannot move order from "${order.status}" to "${status}".`,
        data: { currentStatus: order.status, allowedNext: allowed },
      });
    }

    if (!order.order_group_id) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Order is missing its parent order group" });
    }

    const timestamp = status === "shipped" ? ", shipped_at = NOW()" : "";
    const { rows: [updated] } = await client.query(
      `UPDATE public.orders
       SET status = $1, updated_at = NOW() ${timestamp}
       WHERE id = $2
       RETURNING id, status, tracking_id, updated_at, order_group_id`,
      [status, id]
    );

    await client.query(
      `INSERT INTO public.order_status_history
       (order_id, order_group_id, from_status, to_status, changed_by, changed_by_role, note)
       VALUES ($1, $2, $3, $4, $5, 'admin', $6)`,
      [id, order.order_group_id, order.status, status, req.admin?.id ?? null,
       note?.trim() || `Admin moved order from ${order.status} to ${status}`]
    );

    const { rows: siblings } = await client.query(
      "SELECT status FROM public.orders WHERE order_group_id = $1",
      [order.order_group_id]
    );
    const nextGroupStatus = groupStatus(siblings.map((row) => row.status));
    await client.query(
      "UPDATE public.order_groups SET status = $1 WHERE id = $2",
      [nextGroupStatus, order.order_group_id]
    );

    await client.query("COMMIT");
    committed = true;

    let notifications = null;
    if (status === "shipped") {
      try {
        await syncShippedOrderToDelivery(order.id);
      } catch (err) {
        console.warn("[admin/orders] shipment delivery sync deferred:", err.message);
      }
      notifications = await withTimeout(
        sendShipmentNotifications({
          orderId: order.id,
          orderGroupId: order.order_group_id,
          sellerId: order.seller_id,
          shippedAt: updated.updated_at ?? new Date(),
        }).catch((err) => ({ ok: false, error: err.message, emails: null })),
        NOTIFY_WAIT_MS,
        { ok: false, pending: true, emails: null }
      );
    }

    const base = `Order status updated to ${status.replaceAll("_", " ")}`;
    return res.json({
      success: true,
      message: notifications ? `${base}. ${summarizeEmails(notifications)}` : base,
      data: {
        orderId: updated.id,
        status: updated.status,
        groupStatus: nextGroupStatus,
        notifications,
      },
    });
  } catch (err) {
    if (!committed) await client.query("ROLLBACK").catch(() => {});
    console.error("[admin/orders] status update:", err.message);
    return res.status(500).json({ success: false, message: "Failed to update order status" });
  } finally {
    client.release();
  }
});

/* POST /:id/cancel */
router.post("/:id/cancel", async (req, res) => {
  const { id } = req.params;
  if (!UUID_RE.test(id)) return res.status(404).json({ error: "Order not found" });
  const reason = (req.body?.reason ?? req.body?.note ?? "").trim() || null;

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const { rows: [order] } = await client.query(
      "SELECT status, order_group_id FROM public.orders WHERE id = $1 FOR UPDATE",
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
       VALUES ($1, $2, $3, 'cancelled', $4, 'admin', $5)`,
      [id, order.order_group_id, order.status, req.admin?.id ?? null, reason ? `Cancelled by admin: ${reason}` : "Cancelled by admin"]
    );

    await client.query(
      `UPDATE public.seller_earnings
       SET status = 'void', updated_at = NOW()
       WHERE order_id = $1 AND status = 'pending'`,
      [id]
    );

    if (order.order_group_id) {
      const { rows } = await client.query(
        "SELECT status FROM public.orders WHERE order_group_id = $1",
        [order.order_group_id]
      );
      await client.query(
        "UPDATE public.order_groups SET status = $1 WHERE id = $2",
        [groupStatus(rows.map((r) => r.status)), order.order_group_id]
      );
    }

    await client.query("COMMIT");

    /* Email buyer + seller (bounded wait so the admin sees the outcome) */
    const notifications = await withTimeout(
      sendCancelledNotifications({
        orderId     : id,
        orderGroupId: order.order_group_id,
        reason,
        cancelledBy : "admin",
      }).catch((err) => ({ ok: false, error: err.message, emails: null })),
      NOTIFY_WAIT_MS,
      { ok: false, pending: true, emails: null }
    );

    res.json({
      success: true,
      message: `Order cancelled. ${summarizeEmails(notifications)}`,
      notifications,
    });
  } catch (err) {
    await client?.query("ROLLBACK").catch(() => {});
    console.error("[admin/orders] cancel:", err.message);
    res.status(500).json({ error: "Failed to cancel order" });
  } finally {
    client?.release();
  }
});

export default router;
