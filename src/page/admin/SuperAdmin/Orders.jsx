import { useEffect, useState } from "react";
import { fmtN, fmtDate } from "../adminlayout/helpers";
import { Pill, Card, Rfr, Srch } from "../adminlayout/atoms";

const CANCELLABLE = ["pending", "confirmed", "processing"];
const DELIVERABLE = ["shipped", "out_for_delivery"];

function OrderRow({ order, busy, confirm, cancelOrder, deliverOrder, openOrder }) {
  const label = order.tracking_id || String(order.id).slice(0, 8);
  const cancelling = busy === `co-${order.id}`;
  const delivering = busy === `do-${order.id}`;

  const askToCancel = (event) => {
    event.stopPropagation();
    confirm({
      title: "Cancel order?",
      body: `Cancel order #${label}? This cannot be undone.`,
      danger: true,
      confirm: "Cancel order",
      action: () => cancelOrder(order.id),
    });
  };

  const askToDeliver = (event) => {
    event.stopPropagation();
    confirm({
      title: "Mark as delivered?",
      body: `Mark order #${label} as delivered? The buyer will have 48 hours to confirm receipt.`,
      confirm: "Mark delivered",
      action: () => deliverOrder(order.id),
    });
  };

  return (
    <tr
      onClick={() => openOrder(order)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openOrder(order);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`View order ${label}`}
      style={{ cursor: "pointer" }}
    >
      <td className="mono" style={{ fontSize: ".7rem", color: "var(--accent)" }}>#{label}</td>
      <td style={{ fontWeight: 600 }}>{order.buyer_name || order.buyer_email || order.user || "—"}</td>
      <td className="dim">{order.item_count ?? 0} {order.item_count === 1 ? "item" : "items"}</td>
      <td className="mono" style={{ color: "var(--green)" }}>{fmtN(order.total)}</td>
      <td><Pill s={order.status} /></td>
      <td className="mono dim" style={{ fontSize: ".68rem" }}>{fmtDate(order.created_at)}</td>
      <td>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {CANCELLABLE.includes(order.status) && (
            <button type="button" className="btn b-red" disabled={cancelling} onClick={askToCancel}>
              {cancelling ? "Cancelling…" : "Cancel"}
            </button>
          )}
          {DELIVERABLE.includes(order.status) && (
            <button type="button" className="btn b-green" disabled={delivering} onClick={askToDeliver}>
              {delivering ? "Delivering…" : "Delivered"}
            </button>
          )}
          {!CANCELLABLE.includes(order.status) && !DELIVERABLE.includes(order.status) && (
            <span className="dim" style={{ fontSize: ".68rem" }}>—</span>
          )}
        </div>
      </td>
    </tr>
  );
}

function ContactLine({ label, value, href }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "110px minmax(0,1fr)", gap: 8, padding: "7px 0", borderBottom: "1px solid var(--border, #eee)" }}>
      <span className="dim" style={{ fontSize: ".78rem" }}>{label}</span>
      {href ? (
        <a href={href} onClick={(event) => event.stopPropagation()} style={{ overflowWrap: "anywhere" }}>{value}</a>
      ) : <strong style={{ fontSize: ".82rem", overflowWrap: "anywhere" }}>{value || "—"}</strong>}
    </div>
  );
}

function OrderDetails({ order, onClose, api, reloadOrders, cancelOrder, confirm }) {
  const [detail, setDetail] = useState(null);
  const [agents, setAgents] = useState([]);
  const [agentId, setAgentId] = useState("");
  const [failureReason, setFailureReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadDetails = async () => {
    setLoading(true);
    setError("");
    try {
      const orderResponse = await api.get(`/orders/${order.id}`);
      const fullOrder = orderResponse.data?.data;
      if (!fullOrder) throw new Error("Order details were not returned by the server");
      setDetail(fullOrder);

      try {
        const agentsResponse = await api.get("/delivery/agents");
        const list = agentsResponse.data?.data?.agents ?? [];
        setAgents(list);
        setAgentId((current) => current || list[0]?.id || "");
      } catch (agentError) {
        console.warn("[admin/orders] delivery agents unavailable:", agentError.message);
        setAgents([]);
      }
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.error || err.message || "Could not load order details");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadDetails(); }, [order.id]);

  const runAction = async (action, successMessage) => {
    if (!detail) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(successMessage);
      await Promise.all([loadDetails(), reloadOrders()]);
    } catch (err) {
      setError(err.response?.data?.message || err.response?.data?.error || err.message || "The order could not be updated");
    } finally {
      setBusy(false);
    }
  };

  const updateStatus = (status) => runAction(
    () => api.patch(`/orders/${detail.id}/status`, { status }),
    `Order updated to ${status.replaceAll("_", " ")}.`
  );

  const assignAgent = () => {
    if (!agentId) {
      setError("Select an active delivery agent first.");
      return;
    }
    runAction(
      () => api.post(`/delivery/${detail.id}/dispatch`, { agentId }),
      "Delivery agent assigned. Order is now out for delivery."
    );
  };

  const markDelivered = () => runAction(
    () => api.post(`/delivery/${detail.id}/delivered`, {}),
    "Order marked as delivered. The buyer has 48 hours to confirm receipt."
  );

  const markFailed = () => {
    if (!failureReason.trim()) {
      setError("Enter the reason delivery failed.");
      return;
    }
    runAction(
      () => api.post(`/delivery/${detail.id}/failed`, { reason: failureReason.trim() }),
      "Delivery attempt marked as failed."
    );
    setFailureReason("");
  };

  if (!detail && loading) {
    return (
      <div className="overlay" onClick={onClose}>
        <div className="modal" onClick={(event) => event.stopPropagation()} style={{ width: "min(760px, 96vw)", maxHeight: "90vh", overflowY: "auto" }}>
          <div className="modal-title">Loading order details…</div>
          <p className="dim">Please wait.</p>
          <div className="modal-btns"><button className="btn b-ghost" onClick={onClose}>Close</button></div>
        </div>
      </div>
    );
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()} style={{ width: "min(820px, 96vw)", maxWidth: 820, maxHeight: "92vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div className="modal-title" style={{ margin: 0 }}>Order #{detail?.tracking_id || String(order.id).slice(0, 8)}</div>
          <button type="button" className="btn b-ghost" onClick={onClose}>Close</button>
        </div>

        {error && <div role="alert" style={{ marginTop: 12, padding: 10, borderRadius: 8, background: "#fff0f0", color: "#a11" }}>{error}</div>}
        {notice && <div role="status" style={{ marginTop: 12, padding: 10, borderRadius: 8, background: "#effaf1", color: "#176b2c" }}>{notice}</div>}
        {loading && <p className="dim">Refreshing order information…</p>}

        {detail && (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", margin: "16px 0" }}>
              <Pill s={detail.status} />
              <span className="mono dim" style={{ fontSize: ".75rem" }}>Created {fmtDate(detail.created_at)}</span>
              <span className="mono" style={{ color: "var(--green)", fontWeight: 700 }}>{fmtN(detail.subtotal)}</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 14 }}>
              <section style={{ border: "1px solid var(--border, #ddd)", borderRadius: 10, padding: 12 }}>
                <h3 style={{ margin: "0 0 8px", fontSize: ".95rem" }}>Seller contact</h3>
                <ContactLine label="Seller" value={detail.seller_name} />
                <ContactLine label="Email" value={detail.seller_email} href={detail.seller_email ? `mailto:${detail.seller_email}` : null} />
                <ContactLine label="Phone" value={detail.seller_phone} href={detail.seller_phone ? `tel:${detail.seller_phone}` : null} />
              </section>
              <section style={{ border: "1px solid var(--border, #ddd)", borderRadius: 10, padding: 12 }}>
                <h3 style={{ margin: "0 0 8px", fontSize: ".95rem" }}>Buyer and delivery</h3>
                <ContactLine label="Buyer" value={detail.buyer_name} />
                <ContactLine label="Email" value={detail.buyer_email} href={detail.buyer_email ? `mailto:${detail.buyer_email}` : null} />
                <ContactLine label="Phone" value={detail.buyer_phone} href={detail.buyer_phone ? `tel:${detail.buyer_phone}` : null} />
                <ContactLine label="Recipient" value={detail.recipient_name} />
                <ContactLine label="Address" value={[detail.address_line, detail.bus_stop, detail.landmark, detail.city, detail.state].filter(Boolean).join(", ")} />
              </section>
            </div>

            <section style={{ marginTop: 16 }}>
              <h3 style={{ fontSize: ".95rem" }}>Payment</h3>
              <p className="dim" style={{ margin: "4px 0", fontSize: ".82rem" }}>
                Method: {detail.payment_method || "—"} · Payment status: {detail.payment_status || "—"}
              </p>
            </section>

            <section style={{ marginTop: 16 }}>
              <h3 style={{ fontSize: ".95rem" }}>Products in this seller's order ({detail.items?.length ?? 0})</h3>
              <div style={{ display: "grid", gap: 8 }}>
                {(detail.items ?? []).map((item) => (
                  <div key={item.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: 9, border: "1px solid var(--border, #eee)", borderRadius: 8 }}>
                    {item.image && <img src={item.image} alt="" style={{ width: 52, height: 52, objectFit: "cover", borderRadius: 6 }} />}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: ".84rem" }}>{item.product_name || "Product"}</strong>
                      <div className="dim" style={{ fontSize: ".75rem" }}>
                        Qty {item.quantity} · {fmtN(item.price)} each {item.variant_name ? `· ${item.variant_name}` : ""}
                      </div>
                    </div>
                    <strong className="mono" style={{ fontSize: ".82rem" }}>{fmtN(item.line_total)}</strong>
                  </div>
                ))}
                {!detail.items?.length && <p className="dim">No order items were found.</p>}
              </div>
            </section>

            <section style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--border, #ddd)" }}>
              <h3 style={{ fontSize: ".95rem", marginTop: 0 }}>Order management</h3>
              <p className="dim" style={{ fontSize: ".78rem" }}>
                Each seller's sub-order is updated independently. Other sellers in the same checkout are not changed.
              </p>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {detail.status === "pending" && <button className="btn b-solid" disabled={busy} onClick={() => updateStatus("confirmed")}>Confirm order</button>}
                {detail.status === "confirmed" && <button className="btn b-solid" disabled={busy} onClick={() => updateStatus("processing")}>Start processing</button>}
                {detail.status === "processing" && <button className="btn b-solid" disabled={busy} onClick={() => updateStatus("shipped")}>Mark shipped</button>}
                {["shipped", "failed_delivery"].includes(detail.status) && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, width: "100%" }}>
                    <select value={agentId} onChange={(event) => setAgentId(event.target.value)} disabled={busy || !agents.length} style={{ minWidth: 220, padding: 9, borderRadius: 8 }}>
                      <option value="">{agents.length ? "Select delivery agent" : "No active delivery agents"}</option>
                      {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} · {agent.phone || "No phone"}</option>)}
                    </select>
                    <button className="btn b-solid" disabled={busy || !agentId} onClick={assignAgent}>Assign agent & dispatch</button>
                    {detail.status === "shipped" && (
                      <button className="btn b-green" disabled={busy} onClick={markDelivered}>Mark delivered</button>
                    )}
                  </div>
                )}
                {detail.status === "out_for_delivery" && (
                  <>
                    <button className="btn b-solid" disabled={busy} onClick={markDelivered}>Mark delivered</button>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, width: "100%", marginTop: 6 }}>
                      <input value={failureReason} onChange={(event) => setFailureReason(event.target.value)} placeholder="Reason delivery failed" disabled={busy} style={{ flex: 1, minWidth: 200, padding: 9, borderRadius: 8, border: "1px solid var(--border, #ddd)" }} />
                      <button className="btn b-red" disabled={busy || !failureReason.trim()} onClick={markFailed}>Mark failed</button>
                    </div>
                  </>
                )}
                {detail.status === "delivered" && <span className="dim">Delivered. Waiting for buyer confirmation (48-hour auto-confirmation window).</span>}
                {detail.status === "received" && <span className="dim">Order received and completed.</span>}
                {detail.status === "cancelled" && <span className="dim">This order was cancelled.</span>}
              </div>

              {CANCELLABLE.includes(detail.status) && (
                <button
                  className="btn b-red"
                  style={{ marginTop: 10 }}
                  disabled={busy}
                  onClick={() => confirm({
                    title: "Cancel order?",
                    body: "Cancel this seller's portion of the order? This cannot be undone.",
                    danger: true,
                    confirm: "Cancel order",
                    action: async () => {
                      setBusy(true);
                      try {
                        await cancelOrder(detail.id);
                        await loadDetails();
                        await reloadOrders();
                      } catch (err) {
                        setError(err.response?.data?.message || err.message || "Could not cancel order");
                      } finally {
                        setBusy(false);
                      }
                    },
                  })}
                >
                  Cancel this seller's order
                </button>
              )}

              {detail.dispatch_code && (
                <p className="dim" style={{ fontSize: ".78rem", marginTop: 10 }}>
                  Dispatch code: {detail.dispatch_code} · Agent: {detail.agent_name || "—"} · Agent phone: {detail.agent_phone || "—"}
                </p>
              )}
            </section>

            {!!detail.history?.length && (
              <section style={{ marginTop: 16 }}>
                <h3 style={{ fontSize: ".95rem" }}>Status history</h3>
                <div style={{ display: "grid", gap: 6 }}>
                  {detail.history.map((entry, index) => (
                    <div key={`${entry.created_at}-${index}`} className="dim" style={{ fontSize: ".78rem" }}>
                      {entry.from_status} → {entry.to_status} · {fmtDate(entry.created_at)} {entry.note ? `· ${entry.note}` : ""}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <div className="modal-btns" style={{ marginTop: 18 }}>
          <button type="button" className="btn b-ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export default function Orders({
  filteredOrders = [], orderQ, setOrderQ,
  cancelOrder, deliverOrder, busy, reloadOrders, confirm, api,
}) {
  const [selectedOrder, setSelectedOrder] = useState(null);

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
                  deliverOrder={deliverOrder}
                  openOrder={setSelectedOrder}
                />
              ))}
              {!filteredOrders.length && (
                <tr><td colSpan={7} className="empty">No orders found</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {selectedOrder && (
        <OrderDetails
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          api={api}
          reloadOrders={reloadOrders}
          cancelOrder={cancelOrder}
          confirm={confirm}
        />
      )}
    </>
  );
}
