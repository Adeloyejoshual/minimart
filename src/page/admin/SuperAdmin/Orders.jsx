import { useEffect, useMemo, useState } from "react";
import { fmtN, fmtDate } from "../adminlayout/helpers";
import { Pill, Card, Rfr, Srch } from "../adminlayout/atoms";

const CANCELLABLE = ["pending", "confirmed", "processing"];
const DELIVERABLE = ["shipped", "out_for_delivery"];
/* statuses a bulk "Ship all" / "Deliver all" can still advance */
const SHIPPABLE_BULK   = ["pending", "confirmed", "processing"];
const DELIVERABLE_BULK = ["pending", "confirmed", "processing", "shipped", "out_for_delivery"];

const BULK_LABEL = {
  shipped  : { verb: "Ship",    past: "shipped",   cls: "b-blue"  },
  delivered: { verb: "Deliver", past: "delivered", cls: "b-green" },
  cancelled: { verb: "Cancel",  past: "cancelled", cls: "b-red"   },
};

/* ── Bulk-action buttons (used by group header + selection bar) ── */
function BulkButtons({ orders, busyKey, busy, confirm, bulkOrders, label }) {
  const ids = (list) => list.map((o) => o.id);
  const shippable   = orders.filter((o) => SHIPPABLE_BULK.includes(o.status));
  const deliverable = orders.filter((o) => DELIVERABLE_BULK.includes(o.status));
  const cancellable = orders.filter((o) => CANCELLABLE.includes(o.status));
  const working     = typeof busy === "string" && busy.startsWith(busyKey);

  const ask = (action, list) => (event) => {
    event.stopPropagation();
    const { verb, past } = BULK_LABEL[action];
    const n = list.length;
    confirm({
      title : `${verb} ${n} ${n === 1 ? "sub-order" : "sub-orders"}?`,
      body  : action === "cancelled"
        ? `Cancel ${n} ${n === 1 ? "sub-order" : "sub-orders"} ${label}? This cannot be undone.`
        : `Mark ${n} ${n === 1 ? "sub-order" : "sub-orders"} ${label} as ${past}? `
          + (action === "delivered"
              ? "Any still pending or processing will be fast-forwarded through shipped. Buyers get 48 hours to confirm receipt."
              : "Any still pending or confirmed will be fast-forwarded through processing."),
      danger : action === "cancelled",
      confirm: `${verb} ${n}`,
      action : () => bulkOrders(ids(list), action, busyKey),
    });
  };

  if (!shippable.length && !deliverable.length && !cancellable.length) return null;

  return (
    <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }} onClick={(e) => e.stopPropagation()}>
      {shippable.length > 0 && (
        <button type="button" className="btn b-blue" disabled={working} onClick={ask("shipped", shippable)}>
          {working ? "Working…" : `Ship all (${shippable.length})`}
        </button>
      )}
      {deliverable.length > 0 && (
        <button type="button" className="btn b-green" disabled={working} onClick={ask("delivered", deliverable)}>
          {working ? "Working…" : `Deliver all (${deliverable.length})`}
        </button>
      )}
      {cancellable.length > 0 && (
        <button type="button" className="btn b-red" disabled={working} onClick={ask("cancelled", cancellable)}>
          {working ? "Working…" : `Cancel all (${cancellable.length})`}
        </button>
      )}
    </div>
  );
}

/* ── Parent-order header row ── */
function GroupRow({ group, busy, confirm, bulkOrders, allChecked, someChecked, onToggleAll, openGroup }) {
  const { key, parentTracking, buyer, orders, groupStatus, total } = group;
  const sellers = new Set(orders.map((o) => o.seller_name || o.id)).size;
  const multi   = orders.length > 1;

  return (
    <tr
      style={{ background: "var(--raised, rgba(79,140,255,.05))", cursor: "pointer" }}
      onClick={() => openGroup(group)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openGroup(group);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`View order ${parentTracking} with ${orders.length} sub-orders`}
      title="Click to view every seller's part of this order"
    >
      <td onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={allChecked}
          ref={(el) => { if (el) el.indeterminate = !allChecked && someChecked; }}
          onChange={onToggleAll}
          aria-label={`Select all sub-orders in order ${parentTracking}`}
        />
      </td>
      <td colSpan={5} style={{ fontWeight: 700 }}>
        <span className="mono" style={{ color: "var(--accent)" }}>#{parentTracking}</span>
        <span className="dim" style={{ fontWeight: 400, marginLeft: 8 }}>{buyer}</span>
        <span className="dim" style={{ fontWeight: 400, marginLeft: 8, fontSize: ".7rem" }}>
          · {orders.length} {orders.length === 1 ? "sub-order" : "sub-orders"}
          {multi && ` from ${sellers} ${sellers === 1 ? "seller" : "sellers"}`}
          {" · "}<span className="mono" style={{ color: "var(--green)" }}>{fmtN(total)}</span>
        </span>
        <span style={{ marginLeft: 10 }}><Pill s={groupStatus} /></span>
      </td>
      <td>
        {multi ? (
          <BulkButtons
            orders={orders}
            busyKey={`bg-${key}`}
            busy={busy}
            confirm={confirm}
            bulkOrders={bulkOrders}
            label={`in order #${parentTracking}`}
          />
        ) : <span className="dim" style={{ fontSize: ".68rem" }}>—</span>}
      </td>
    </tr>
  );
}

function OrderRow({ order, busy, confirm, cancelOrder, deliverOrder, openOrder, checked, onToggle }) {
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
      <td onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          aria-label={`Select sub-order ${label}`}
        />
      </td>
      <td className="mono" style={{ fontSize: ".7rem", color: "var(--accent)", paddingLeft: 22 }}>↳ #{label}</td>
      <td style={{ fontWeight: 600 }}>{order.seller_name || "—"}</td>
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
      const response = await action();
      /* Prefer the server message: it now reports whether emails went out */
      setNotice(response?.data?.message || successMessage);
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

/* ── Combined view: the buyer's whole checkout, every seller's sub-order ── */
function OrderGroupDetails({ group, onClose, api, busy, confirm, bulkOrders, openOrder, reloadToken }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const groupId = group.key?.startsWith("solo-") ? null : group.key;

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      if (!groupId) throw new Error("This order has no parent group");
      const res = await api.get(`/orders/group/${groupId}`);
      if (!res.data?.data) throw new Error("Order details were not returned by the server");
      setData(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message || err.message || "Could not load order details");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [groupId, reloadToken]);

  const g      = data?.group;
  const orders = data?.orders ?? [];
  const sellers = new Set(orders.map((o) => o.seller_id || o.seller_name)).size;
  const subtotalSum = orders.reduce((sum, o) => sum + (Number(o.subtotal) || 0), 0);
  const address = g ? [g.address_line, g.bus_stop, g.landmark, g.city, g.state].filter(Boolean).join(", ") : "";

  /* Bulk buttons need rows shaped like the list rows (id + status) */
  const bulkRows = orders.map((o) => ({ id: o.id, status: o.status }));

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()} style={{ width: "min(900px, 96vw)", maxWidth: 900, maxHeight: "92vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div className="modal-title" style={{ margin: 0 }}>
            Order #{g?.tracking_id || group.parentTracking}
            <span className="dim" style={{ fontWeight: 400, fontSize: ".8rem", marginLeft: 8 }}>
              {orders.length} {orders.length === 1 ? "sub-order" : "sub-orders"}{sellers > 1 ? ` from ${sellers} sellers` : ""}
            </span>
          </div>
          <button type="button" className="btn b-ghost" onClick={onClose}>Close</button>
        </div>

        {error && <div role="alert" style={{ marginTop: 12, padding: 10, borderRadius: 8, background: "#fff0f0", color: "#a11" }}>{error}</div>}
        {loading && <p className="dim">Loading order…</p>}

        {g && (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", margin: "16px 0" }}>
              <Pill s={g.status} />
              <span className="mono dim" style={{ fontSize: ".75rem" }}>Placed {fmtDate(g.created_at)}</span>
              <span className="mono" style={{ color: "var(--green)", fontWeight: 700 }}>{fmtN(g.grand_total ?? subtotalSum)}</span>
              {Number(g.delivery_fee) > 0 && <span className="dim" style={{ fontSize: ".75rem" }}>incl. delivery {fmtN(g.delivery_fee)}</span>}
              {Number(g.discount) > 0 && <span className="dim" style={{ fontSize: ".75rem" }}>discount −{fmtN(g.discount)}{g.coupon_code ? ` (${g.coupon_code})` : ""}</span>}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: 14 }}>
              <section style={{ border: "1px solid var(--border, #ddd)", borderRadius: 10, padding: 12 }}>
                <h3 style={{ margin: "0 0 8px", fontSize: ".95rem" }}>Buyer and delivery</h3>
                <ContactLine label="Buyer" value={g.buyer_name} />
                <ContactLine label="Email" value={g.buyer_email} href={g.buyer_email ? `mailto:${g.buyer_email}` : null} />
                <ContactLine label="Phone" value={g.buyer_phone} href={g.buyer_phone ? `tel:${g.buyer_phone}` : null} />
                <ContactLine label="Recipient" value={g.recipient_name} />
                <ContactLine label="Address" value={address} />
              </section>
              <section style={{ border: "1px solid var(--border, #ddd)", borderRadius: 10, padding: 12 }}>
                <h3 style={{ margin: "0 0 8px", fontSize: ".95rem" }}>Payment</h3>
                <ContactLine label="Method" value={g.payment_method} />
                <ContactLine label="Status" value={g.payment_status} />
                <ContactLine label="Items total" value={fmtN(subtotalSum)} />
                {g.order_notes && <ContactLine label="Notes" value={g.order_notes} />}
              </section>
            </div>

            {orders.length > 1 && (
              <section style={{ marginTop: 16, padding: 12, borderRadius: 10, background: "rgba(79,140,255,.08)", border: "1px solid rgba(79,140,255,.25)", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <strong style={{ fontSize: ".82rem" }}>Update every seller at once:</strong>
                <BulkButtons
                  orders={bulkRows}
                  busyKey={`bg-${group.key}`}
                  busy={busy}
                  confirm={confirm}
                  bulkOrders={bulkOrders}
                  label={`in order #${g.tracking_id || group.parentTracking}`}
                />
              </section>
            )}

            <section style={{ marginTop: 18 }}>
              <h3 style={{ fontSize: ".95rem", margin: "0 0 10px" }}>Sellers in this order</h3>
              <div style={{ display: "grid", gap: 14 }}>
                {orders.map((o, index) => (
                  <article key={o.id} style={{ border: "1px solid var(--border, #ddd)", borderRadius: 10, padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>
                          {index + 1}. {o.seller_name || "Seller"}{" "}
                          <span className="mono dim" style={{ fontSize: ".72rem", fontWeight: 400 }}>#{o.tracking_id || String(o.id).slice(0, 8)}</span>
                        </div>
                        <div className="dim" style={{ fontSize: ".75rem" }}>
                          {o.seller_email && <a href={`mailto:${o.seller_email}`} onClick={(e) => e.stopPropagation()}>{o.seller_email}</a>}
                          {o.seller_email && o.seller_phone && " · "}
                          {o.seller_phone && <a href={`tel:${o.seller_phone}`} onClick={(e) => e.stopPropagation()}>{o.seller_phone}</a>}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <Pill s={o.status} />
                        <strong className="mono" style={{ color: "var(--green)" }}>{fmtN(o.subtotal)}</strong>
                        <button type="button" className="btn b-solid" onClick={() => openOrder({ id: o.id, tracking_id: o.tracking_id })}>
                          Manage
                        </button>
                      </div>
                    </div>

                    <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                      {o.items.map((item) => (
                        <div key={item.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: 9, border: "1px solid var(--border, #eee)", borderRadius: 8 }}>
                          {item.image && <img src={item.image} alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 6 }} />}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <strong style={{ fontSize: ".84rem" }}>{item.product_name || "Product"}</strong>
                            <div className="dim" style={{ fontSize: ".75rem" }}>
                              Qty {item.quantity} · {fmtN(item.price)} each {item.variant_name ? `· ${item.variant_name}` : ""}
                            </div>
                          </div>
                          <strong className="mono" style={{ fontSize: ".82rem" }}>{fmtN(item.line_total)}</strong>
                        </div>
                      ))}
                      {!o.items.length && <p className="dim" style={{ margin: 0 }}>No items found for this seller.</p>}
                    </div>

                    {(o.dispatch_code || o.shipped_at || o.delivered_at) && (
                      <p className="dim" style={{ fontSize: ".75rem", margin: "10px 0 0" }}>
                        {o.shipped_at && <>Shipped {fmtDate(o.shipped_at)} · </>}
                        {o.delivered_at && <>Delivered {fmtDate(o.delivered_at)} · </>}
                        {o.dispatch_code && <>Dispatch {o.dispatch_code} · Agent {o.agent_name || "—"} {o.agent_phone ? `(${o.agent_phone})` : ""}</>}
                        {o.failure_reason && <> · Failed: {o.failure_reason}</>}
                      </p>
                    )}
                  </article>
                ))}
                {!loading && !orders.length && <p className="dim">No sub-orders were found for this order.</p>}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

export default function Orders({
  filteredOrders = [], orderQ, setOrderQ,
  cancelOrder, deliverOrder, bulkOrders, busy, reloadOrders, confirm, api,
}) {
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [groupReloadToken, setGroupReloadToken] = useState(0);
  const [selected, setSelected] = useState(() => new Set());

  /* Parent row click: multi-seller (or any grouped) order → combined view; legacy solo row → single view */
  const openGroup = (group) => {
    if (group.key?.startsWith("solo-")) setSelectedOrder(group.orders[0]);
    else setSelectedGroup(group);
  };

  /* Group sub-orders under their parent order (order_group) */
  const groups = useMemo(() => {
    const map = new Map();
    for (const o of filteredOrders) {
      const key = o.order_group_id || `solo-${o.id}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          parentTracking: o.parent_tracking_id || o.tracking_id || String(o.id).slice(0, 8),
          buyer : o.buyer_name || o.buyer_email || "—",
          orders: [],
          groupStatus: o.group_status,
          total : 0,
        });
      }
      const g = map.get(key);
      g.orders.push(o);
      g.total += Number(o.total) || 0;
    }
    for (const g of map.values()) {
      if (!g.groupStatus) g.groupStatus = g.orders.length === 1 ? g.orders[0].status : "pending";
    }
    return [...map.values()];
  }, [filteredOrders]);

  /* Drop selections that are no longer in the list (after reload / filter) */
  useEffect(() => {
    setSelected((prev) => {
      const visible = new Set(filteredOrders.map((o) => o.id));
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [filteredOrders]);

  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const toggleMany = (ids, on) => setSelected((prev) => {
    const next = new Set(prev);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });

  const allIds       = filteredOrders.map((o) => o.id);
  const allSelected  = allIds.length > 0 && allIds.every((id) => selected.has(id));
  const selectedList = filteredOrders.filter((o) => selected.has(o.id));

  const runBulk = async (ids, action, busyKey) => {
    await bulkOrders(ids, action, busyKey);
    setSelected(new Set());
    setGroupReloadToken((t) => t + 1);   // refresh the combined view if it is open
  };

  return (
    <>
      <div className="ph">
        <div className="ph-left">
          <h1>
            Orders{" "}
            <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: "1rem" }}>
              ({groups.length} {groups.length === 1 ? "order" : "orders"} · {filteredOrders.length} sub-orders)
            </span>
          </h1>
        </div>
        <div className="ph-right">
          <Srch value={orderQ} onChange={setOrderQ} placeholder="Search order, buyer, seller…" />
          <Rfr onClick={reloadOrders} />
        </div>
      </div>

      {selectedList.length > 0 && (
        <div
          style={{
            display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
            padding: "10px 14px", marginBottom: 12, borderRadius: 10,
            background: "rgba(79,140,255,.10)", border: "1px solid rgba(79,140,255,.25)",
          }}
        >
          <strong style={{ fontSize: ".8rem" }}>
            {selectedList.length} selected
          </strong>
          <BulkButtons
            orders={selectedList}
            busyKey="bsel"
            busy={busy}
            confirm={confirm}
            bulkOrders={runBulk}
            label="you selected"
          />
          <button type="button" className="btn b-ghost" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}

      <Card>
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th style={{ width: 28 }}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => toggleMany(allIds, !allSelected)}
                    aria-label="Select all sub-orders"
                  />
                </th>
                <th>Order ID</th><th>Seller</th><th>Items</th>
                <th>Total</th><th>Status</th><th>Date</th><th>Action</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => {
                const ids = group.orders.map((o) => o.id);
                const checkedCount = ids.filter((id) => selected.has(id)).length;
                return [
                  <GroupRow
                    key={`g-${group.key}`}
                    group={group}
                    busy={busy}
                    confirm={confirm}
                    bulkOrders={runBulk}
                    allChecked={checkedCount === ids.length}
                    someChecked={checkedCount > 0}
                    onToggleAll={() => toggleMany(ids, checkedCount !== ids.length)}
                    openGroup={openGroup}
                  />,
                  ...group.orders.map((order) => (
                    <OrderRow
                      key={order.id}
                      order={order}
                      busy={busy}
                      confirm={confirm}
                      cancelOrder={cancelOrder}
                      deliverOrder={deliverOrder}
                      openOrder={setSelectedOrder}
                      checked={selected.has(order.id)}
                      onToggle={() => toggle(order.id)}
                    />
                  )),
                ];
              })}
              {!filteredOrders.length && (
                <tr><td colSpan={8} className="empty">No orders found</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {selectedGroup && !selectedOrder && (
        <OrderGroupDetails
          group={selectedGroup}
          onClose={() => setSelectedGroup(null)}
          api={api}
          busy={busy}
          confirm={confirm}
          bulkOrders={runBulk}
          openOrder={setSelectedOrder}
          reloadToken={groupReloadToken}
        />
      )}

      {selectedOrder && (
        <OrderDetails
          order={selectedOrder}
          onClose={() => {
            setSelectedOrder(null);
            if (selectedGroup) setGroupReloadToken((t) => t + 1);   // back to the combined view, refreshed
          }}
          api={api}
          reloadOrders={reloadOrders}
          cancelOrder={cancelOrder}
          confirm={confirm}
        />
      )}
    </>
  );
}
