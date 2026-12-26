/**
 * services/adminOrderTransitions.js
 *
 * Shared admin-side state machine for seller sub-orders.
 *
 * advanceOrder() can move ONE sub-order to a target status, walking through
 * every intermediate stage so an admin can, e.g., press "Delivered" on a
 * sub-order that is still "pending" and get the full
 *   pending → confirmed → processing → shipped → delivered
 * trail written to order_status_history.
 *
 * bulkAdvance() applies that to a list of sub-orders (or a whole order
 * group) — one DB transaction per sub-order so one bad row never blocks
 * the other nine.
 */

import { pool } from "../config/db.js";
import { sendShipmentNotifications }  from "./orderShipNotification.js";
import { sendDeliveredNotifications, sendCancelledNotifications } from "./orderDeliveryNotification.js";
import { syncShippedOrderToDelivery } from "./deliveryIntegration.js";
import { withTimeout }                from "./emailDelivery.js";

/* Max wait per sub-order for its notification emails (they continue in the
   background if this elapses). Kept short because bulk runs sequentially. */
const NOTIFY_WAIT_MS = 8_000;

/* ── Constants ─────────────────────────────────────────────── */
export const CHAIN       = ["pending", "confirmed", "processing", "shipped", "delivered"];
export const CANCELLABLE = ["pending", "confirmed", "processing"];
export const BULK_ACTIONS = ["confirmed", "processing", "shipped", "delivered", "cancelled"];

const TERMINAL = new Set(["delivered", "received", "cancelled"]);

/* Column stamped when a sub-order enters a status */
const STAMP = {
  shipped  : "shipped_at",
  delivered: "delivered_at",
  cancelled: "cancelled_at",
};

/* ── Helpers ───────────────────────────────────────────────── */
export function groupStatus(statuses) {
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

/**
 * Best-effort statement inside an open transaction. CockroachDB aborts the
 * whole transaction when any statement fails, so optional writes are wrapped
 * in a SAVEPOINT and rolled back individually on error.
 */
async function safeQuery(client, label, text, params = []) {
  const sp = `sp_${label.replace(/[^a-z0-9_]/gi, "_")}`;
  await client.query(`SAVEPOINT ${sp}`);
  try {
    const r = await client.query(text, params);
    await client.query(`RELEASE SAVEPOINT ${sp}`);
    return r;
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
    console.warn(`[adminOrderTransitions] ${label} skipped:`, err.message);
    return null;
  }
}

async function writeHistory(client, { orderId, orderGroupId, from, to, adminId, note }) {
  await safeQuery(
    client,
    "history insert",
    `INSERT INTO public.order_status_history
       (order_id, order_group_id, from_status, to_status, changed_by, changed_by_role, note)
     VALUES ($1, $2, $3, $4, $5, 'admin', $6)`,
    [orderId, orderGroupId, from, to, adminId ?? null, note]
  );
}

async function recomputeGroup(client, orderGroupId) {
  if (!orderGroupId) return null;
  const { rows } = await client.query(
    "SELECT status FROM public.orders WHERE order_group_id = $1",
    [orderGroupId]
  );
  const next = groupStatus(rows.map((r) => r.status));
  await client.query(
    "UPDATE public.order_groups SET status = $1 WHERE id = $2",
    [next, orderGroupId]
  );
  return next;
}

/**
 * Compute the list of statuses a sub-order must pass through to reach
 * `target`. Returns null when the move is not possible.
 */
export function planPath(current, target) {
  if (target === "cancelled") {
    return CANCELLABLE.includes(current) ? ["cancelled"] : null;
  }

  const targetIdx = CHAIN.indexOf(target);
  if (targetIdx === -1) return null;

  /* out_for_delivery sits between shipped and delivered */
  if (current === "out_for_delivery") {
    return target === "delivered" ? ["delivered"] : null;
  }

  const curIdx = CHAIN.indexOf(current);
  if (curIdx === -1) return null;            // failed_delivery, received, cancelled…
  if (curIdx >= targetIdx) return null;      // already there or beyond

  return CHAIN.slice(curIdx + 1, targetIdx + 1);
}

/* ══════════════════════════════════════════════════════════════
   advanceOrder — one sub-order, one transaction
══════════════════════════════════════════════════════════════ */
export async function advanceOrder({ orderId, target, adminId, note }) {
  if (!BULK_ACTIONS.includes(target)) {
    return { orderId, ok: false, skipped: true, reason: `Unknown action "${target}"` };
  }

  const client = await pool.connect();
  let committed = false;

  try {
    await client.query("BEGIN");

    const { rows: [order] } = await client.query(
      `SELECT id, status, tracking_id, seller_id, order_group_id
       FROM public.orders WHERE id = $1 FOR UPDATE`,
      [orderId]
    );

    if (!order) {
      await client.query("ROLLBACK");
      return { orderId, ok: false, skipped: true, reason: "Order not found" };
    }

    const path = planPath(order.status, target);
    if (!path) {
      await client.query("ROLLBACK");
      const reason = TERMINAL.has(order.status) || order.status === target
        ? `Already ${order.status.replaceAll("_", " ")}`
        : `Cannot move from "${order.status}" to "${target}"`;
      return {
        orderId,
        trackingId: order.tracking_id,
        ok: false,
        skipped: true,
        from: order.status,
        reason,
      };
    }

    let from = order.status;
    for (const next of path) {
      const stamp = STAMP[next] ? `, ${STAMP[next]} = NOW()` : "";
      const extra = next === "cancelled" ? ", cancellation_reason = COALESCE(cancellation_reason, 'Cancelled by admin')" : "";
      await client.query(
        `UPDATE public.orders SET status = $1, updated_at = NOW() ${stamp} ${extra} WHERE id = $2`,
        [next, orderId]
      );

      const hopNote = path.length > 1
        ? `${note || `Admin set order to ${target}`} (auto-advanced ${from} → ${next})`
        : (note || `Admin moved order from ${from} to ${next}`);

      await writeHistory(client, {
        orderId,
        orderGroupId: order.order_group_id,
        from,
        to: next,
        adminId,
        note: hopNote,
      });

      if (next === "delivered") {
        const autoConfirmAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
        await safeQuery(
          client,
          "delivery_confirmations upsert",
          `INSERT INTO public.delivery_confirmations
             (order_id, auto_confirm_at, created_at, updated_at)
           VALUES ($1, $2, NOW(), NOW())
           ON CONFLICT (order_id) DO UPDATE
             SET auto_confirm_at = $2, updated_at = NOW()`,
          [orderId, autoConfirmAt]
        );
        await safeQuery(
          client,
          "dispatch delivered update",
          `UPDATE public.order_dispatches
           SET status = 'delivered', delivered_at = NOW(), updated_at = NOW()
           WHERE order_id = $1`,
          [orderId]
        );
      }

      if (next === "cancelled") {
        await safeQuery(
          client,
          "void seller earnings",
          `UPDATE public.seller_earnings
           SET status = 'void', updated_at = NOW()
           WHERE order_id = $1 AND status = 'pending'`,
          [orderId]
        );
      }

      from = next;
    }

    const newGroupStatus = await recomputeGroup(client, order.order_group_id);

    await client.query("COMMIT");
    committed = true;

    /* ── Post-commit side effects ──
       Emails are awaited (bounded) so the caller can report whether the
       buyer / seller were actually notified. */
    let notifications = null;
    const pendingFallback = { ok: false, pending: true, emails: null };
    const onError = (err) => ({ ok: false, error: err.message, emails: null });

    if (target === "shipped") {
      syncShippedOrderToDelivery(order.id)
        .catch((err) => console.warn("[adminOrderTransitions] delivery sync deferred:", err.message));
      notifications = await withTimeout(
        sendShipmentNotifications({
          orderId     : order.id,
          orderGroupId: order.order_group_id,
          sellerId    : order.seller_id,
          shippedAt   : new Date(),
        }).catch(onError),
        NOTIFY_WAIT_MS,
        pendingFallback
      );
    }

    if (target === "delivered") {
      notifications = await withTimeout(
        sendDeliveredNotifications({
          orderId     : order.id,
          orderGroupId: order.order_group_id,
        }).catch(onError),
        NOTIFY_WAIT_MS,
        pendingFallback
      );
    }

    if (target === "cancelled") {
      notifications = await withTimeout(
        sendCancelledNotifications({
          orderId     : order.id,
          orderGroupId: order.order_group_id,
          reason      : note || null,
          cancelledBy : "admin",
        }).catch(onError),
        NOTIFY_WAIT_MS,
        pendingFallback
      );
    }

    return {
      orderId,
      trackingId : order.tracking_id,
      ok         : true,
      from       : order.status,
      to         : target,
      hops       : path,
      groupStatus: newGroupStatus,
      notifications,
    };

  } catch (err) {
    if (!committed) await client.query("ROLLBACK").catch(() => {});
    console.error(`[adminOrderTransitions] ${orderId} → ${target}:`, err.message);
    return { orderId, ok: false, skipped: false, reason: err.message };
  } finally {
    client.release();
  }
}

/* ══════════════════════════════════════════════════════════════
   bulkAdvance — many sub-orders (sequential; one txn each)
══════════════════════════════════════════════════════════════ */
export async function bulkAdvance({ orderIds = [], orderGroupId, target, adminId, note }) {
  let ids = [...new Set(orderIds)];

  if (orderGroupId) {
    const { rows } = await pool.query(
      "SELECT id FROM public.orders WHERE order_group_id = $1 ORDER BY created_at ASC",
      [orderGroupId]
    );
    ids = [...new Set([...ids, ...rows.map((r) => r.id)])];
  }

  const results = [];
  for (const id of ids) {
    // sequential on purpose: keeps pool usage low and avoids lock contention
    // on the shared order_groups row.
    results.push(await advanceOrder({ orderId: id, target, adminId, note }));
  }

  return {
    target,
    total  : results.length,
    updated: results.filter((r) => r.ok),
    skipped: results.filter((r) => !r.ok && r.skipped),
    failed : results.filter((r) => !r.ok && !r.skipped),
  };
}
