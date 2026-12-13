import { fmtN, fmtDate } from "../adminlayout/helpers";
import { Pill, Card, Rfr, Srch } from "../adminlayout/atoms";

// Keep in sync with CANCELLABLE in routes/admin/orders.js
const CANCELLABLE = ["pending", "processing", "active"];

function OrderRow({ order, busy, confirm, cancelOrder }) {
  const label = order.tracking_id || String(order.id).slice(0, 8);
  const cancelling = busy === `co-${order.id}`;

  const askToCancel = () =>
    confirm({
      title: "Cancel order?",
      body: `Cancel order #${label}? This cannot be undone.`,
      danger: true,
      confirm: "Cancel order",
      action: () => cancelOrder(order.id),
    });

  return (
    <tr>
      <td className="mono" style={{ fontSize: ".7rem", color: "var(--accent)" }}>
        #{label}
      </td>
      <td style={{ fontWeight: 600 }}>
        {order.buyer_name || order.buyer_email || order.user || "—"}
      </td>
      <td className="dim">
        {order.item_count ?? 0} {order.item_count === 1 ? "item" : "items"}
      </td>
      <td className="mono" style={{ color: "var(--green)" }}>{fmtN(order.total)}</td>
      <td><Pill s={order.status} /></td>
      <td className="mono dim" style={{ fontSize: ".68rem" }}>{fmtDate(order.created_at)}</td>
      <td>
        {CANCELLABLE.includes(order.status) ? (
          <button
            type="button"
            className="btn b-red"
            disabled={cancelling}
            onClick={askToCancel}
          >
            {cancelling ? "Cancelling…" : "Cancel"}
          </button>
        ) : (
          <span className="dim" style={{ fontSize: ".68rem" }}>—</span>
        )}
      </td>
    </tr>
  );
}

export default function Orders({
  filteredOrders = [], orderQ, setOrderQ,
  cancelOrder, busy, reloadOrders, confirm,
}) {
  return (
    <>
      <div className="ph">
        <div className="ph-left">
          <h1>
            Orders{" "}
            <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: "1rem" }}>
              ({filteredOrders.length})
            </span>
          </h1>
        </div>
        <div className="ph-right">
          <Srch value={orderQ} onChange={setOrderQ} placeholder="Search order or buyer…" />
          <Rfr onClick={reloadOrders} />
        </div>
      </div>

      <Card>
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th>Order ID</th><th>Buyer</th><th>Items</th>
                <th>Total</th><th>Status</th><th>Date</th><th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => (
                <OrderRow
                  key={order.id}
                  order={order}
                  busy={busy}
                  confirm={confirm}
                  cancelOrder={cancelOrder}
                />
              ))}
              {!filteredOrders.length && (
                <tr><td colSpan={7} className="empty">No orders found</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
