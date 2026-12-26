/**
 * services/orderNotificationData.js
 *
 * Schema-tolerant data loaders shared by the order notification services
 * (shipped / delivered / received / failed-delivery emails).
 *
 * Why: `public.order_items` differs between environments (quantity vs qty,
 * price vs unit_price, image vs image_url). A SQL query that names a column
 * that does not exist fails as a whole — which silently killed every
 * shipped/delivered email. These loaders select `oi.*` and normalise the
 * row in JavaScript instead, and optional lookups (dispatch, agent,
 * confirmation) are isolated so a missing table never blocks the email.
 */

import { pool } from "../config/db.js";

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/* ── Line items ─────────────────────────────────────────────── */
export async function fetchOrderItemsSafe(orderId) {
  let rows = [];
  try {
    ({ rows } = await pool.query(
      `SELECT oi.*, p.name AS product_name
       FROM public.order_items oi
       LEFT JOIN market.products p ON p.id = oi.product_id
       WHERE oi.order_id = $1`,
      [orderId]
    ));
  } catch (err) {
    console.warn("[orderNotificationData] items with product join failed, retrying bare:", err.message);
    try {
      ({ rows } = await pool.query(
        "SELECT oi.* FROM public.order_items oi WHERE oi.order_id = $1",
        [orderId]
      ));
    } catch (err2) {
      console.error("[orderNotificationData] items fetch failed:", err2.message);
      return [];
    }
  }

  return rows.map((r) => ({
    qty    : num(r.quantity ?? r.qty ?? 1),
    price  : num(r.price ?? r.unit_price ?? 0),
    image  : r.image ?? r.image_url ?? null,
    variant: r.variant_name ?? r.variant ?? null,
    sku    : r.sku ?? null,
    name   : r.product_name ?? r.name ?? r.product_name_snapshot ?? "Item",
  }));
}

/* ── Core order + buyer + seller + address ───────────────────── */
/**
 * Returns null when the order does not exist. Throws only if the core
 * query itself fails (caller reports the SQL error to the UI).
 */
export async function fetchOrderCore(orderId) {
  const { rows: [row] } = await pool.query(
    `SELECT
       o.id                AS order_id,
       o.tracking_id,
       o.subtotal,
       o.status,
       o.seller_id,
       o.order_group_id,

       og.tracking_id      AS parent_tracking_id,
       og.grand_total,
       og.delivery_fee,
       og.payment_method,
       og.payment_status,
       og.user_id          AS buyer_id,

       u.name              AS buyer_name,
       u.email             AS buyer_email,

       s.name              AS seller_name,
       s.email             AS seller_email,

       a.recipient_name,
       a.address_line,
       a.bus_stop,
       a.landmark,
       a.city,
       a.state,
       a.phone             AS buyer_phone

     FROM public.orders o
     LEFT JOIN public.order_groups   og ON og.id = o.order_group_id
     LEFT JOIN market.users          u  ON u.id  = og.user_id
     LEFT JOIN market.users          s  ON s.id  = o.seller_id
     LEFT JOIN public.user_addresses a  ON a.id  = og.address_id
     WHERE o.id = $1`,
    [orderId]
  );
  return row ?? null;
}

/* ── Optional extras — each isolated, never throws ──────────── */
async function tryOne(label, sql, params) {
  try {
    const { rows: [row] } = await pool.query(sql, params);
    return row ?? null;
  } catch (err) {
    console.warn(`[orderNotificationData] optional ${label} unavailable:`, err.message);
    return null;
  }
}

export async function fetchOrderExtras(orderId) {
  const [earnings, dispatch, confirmation] = await Promise.all([
    tryOne("seller_earnings",
      "SELECT net_amount FROM public.seller_earnings WHERE order_id = $1 LIMIT 1", [orderId]),
    tryOne("order_dispatches",
      `SELECT d.dispatch_code, d.estimated_at, d.failure_reason,
              da.name AS agent_name, da.phone AS agent_phone
       FROM public.order_dispatches d
       LEFT JOIN public.delivery_agents da ON da.id = d.agent_id
       WHERE d.order_id = $1 LIMIT 1`, [orderId]),
    tryOne("delivery_confirmations",
      "SELECT auto_confirm_at FROM public.delivery_confirmations WHERE order_id = $1 LIMIT 1", [orderId]),
  ]);

  return {
    net_amount     : earnings?.net_amount ?? null,
    dispatch_code  : dispatch?.dispatch_code ?? null,
    estimated_at   : dispatch?.estimated_at ?? null,
    failure_reason : dispatch?.failure_reason ?? null,
    agent_name     : dispatch?.agent_name ?? null,
    agent_phone    : dispatch?.agent_phone ?? null,
    auto_confirm_at: confirmation?.auto_confirm_at ?? null,
  };
}

/* ── Convenience: everything the email templates need ───────── */
export async function fetchOrderForNotification(orderId) {
  const core = await fetchOrderCore(orderId);
  if (!core) return { data: null, items: [] };
  const [extras, items] = await Promise.all([
    fetchOrderExtras(orderId),
    fetchOrderItemsSafe(orderId),
  ]);
  return { data: { ...core, ...extras }, items };
}
