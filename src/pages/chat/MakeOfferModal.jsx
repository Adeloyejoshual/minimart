import React, { useState, useCallback } from "react";
import { Icon } from "./icons";
import { CURRENCY } from "./constants";

const QUICK_PCTS  = [0.95, 0.90, 0.80, 0.70, 0.60];
const MIN_PCT     = 0.3;   // floor enforced on send
const LOW_PCT     = 0.5;   // below this, show a soft hint (never blocks)
const REASONS     = ["Cash ready today", "Bulk buy", "Can pick up"];

const money = (n) => `${CURRENCY}${Math.round(Number(n) || 0).toLocaleString()}`;

function MakeOfferModal({ product, onSend, onClose }) {
  const [amt,     setAmt]     = useState(
    product?.price ? Math.round(product.price * 0.8) : ""
  );
  const [note,    setNote]    = useState("");
  const [err,     setErr]     = useState("");
  const [sending, setSending] = useState(false);

  const op   = product?.price;
  const num  = Number(amt);
  const disc = amt && op ? Math.round((1 - num / op) * 100) : null;
  const minAmt = op ? Math.ceil(op * MIN_PCT) : 1;
  const maxAmt = op ? Math.max(op - 1, 1) : null;

  /* quick pick that matches the current amount (auto-clears on manual edit) */
  const activePct = op && amt
    ? QUICK_PCTS.find((p) => Math.round(op * p) === num)
    : undefined;

  const isLow = !!op && !!amt && !isNaN(num) && num > 0 && num < op * LOW_PCT;

  const validate = useCallback(() => {
    if (!amt || isNaN(amt) || num <= 0)
      return setErr("Enter a valid amount"), false;
    if (op && num >= op)
      return setErr("Must be less than listed price"), false;
    if (op && num < op * MIN_PCT)
      return setErr("Too low (below 30%)"), false;
    setErr(""); return true;
  }, [amt, num, op]);

  const handleSend = useCallback(() => {
    if (sending || !validate()) return;
    setSending(true);
    const payload = {
      amount:         num,
      original_price: op,
      product_title:  product?.title,
      note:           note.trim(),
      status:         "pending",
    };
    // onSend is synchronous today; the guard prevents double-taps if it ever becomes async
    Promise.resolve(onSend(payload))
      .finally(() => onClose());
  }, [sending, validate, num, op, note, product?.title, onSend, onClose]);

  const handleAmtChange  = useCallback(e => { setAmt(e.target.value); setErr(""); }, []);
  const handleNoteChange = useCallback(e => setNote(e.target.value), []);
  const handleAmtKey     = useCallback(e => {
    if (e.key === "Enter") { e.preventDefault(); handleSend(); }
  }, [handleSend]);

  const addReason = useCallback((reason) => {
    setNote((prev) => {
      const base = prev.trim();
      if (!base) return reason;
      if (base.includes(reason)) return prev;
      const next = `${base}. ${reason}`;
      return next.slice(0, 200);
    });
  }, []);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-sheet" onClick={e => e.stopPropagation()}>
        <div className="modal-handle"/>

        <div className="modal-header">
          <div className="modal-title-group">
            <div>
              <div className="modal-title">Make an Offer</div>
              <div className="modal-subtitle">
                Propose a price you'd like to pay
              </div>
            </div>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            {Icon.close}
          </button>
        </div>

        {product?.title && (
          <div className="modal-product-chip">
            <span className="modal-product-name">{product.title}</span>
            {op && (
              <span className="modal-product-price">
                {CURRENCY}{Number(op).toLocaleString()}
              </span>
            )}
          </div>
        )}

        <div className="modal-field">
          <label className="modal-label" htmlFor="offer-amount">Your Offer Price</label>
          <div className="modal-input-wrap">
            <span className="modal-currency">{CURRENCY}</span>
            <input
              id="offer-amount"
              className="modal-input"
              type="number"
              inputMode="numeric"
              placeholder="0"
              value={amt}
              min={1}
              autoFocus
              onChange={handleAmtChange}
              onKeyDown={handleAmtKey}
            />
            {disc > 0 && disc < 100 && (
              <span className="modal-discount-badge">{disc}% off</span>
            )}
          </div>
          {op && (
            <div className="offer-range-hint">
              Offer between <strong>{money(minAmt)}</strong> and <strong>{money(maxAmt)}</strong>
            </div>
          )}
          {amt && !isNaN(num) && num > 0 && (
            <div className="offer-amount-preview">{money(num)}</div>
          )}
          {err && <div className="modal-err">{err}</div>}
          {!err && isLow && (
            <div className="offer-low-hint">
              Offers under half the price are rarely accepted. You can still send it.
            </div>
          )}
        </div>

        {op && (
          <>
            <div className="modal-section-label">Quick select</div>
            <div className="modal-quick-btns">
              {QUICK_PCTS.map(p => (
                <button
                  key={p}
                  className={`modal-quick-btn${activePct === p ? " modal-quick-btn--active" : ""}`}
                  aria-pressed={activePct === p}
                  onClick={() => { setAmt(Math.round(op * p)); setErr(""); }}
                >
                  {Math.round(p * 100)}%
                  <span>{money(op * p)}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <div className="modal-field">
          <label className="modal-label" htmlFor="offer-note">
            Note <span className="modal-optional">(optional)</span>
          </label>
          <div className="offer-reason-chips">
            {REASONS.map((r) => (
              <button key={r} type="button" className="offer-reason-chip"
                onClick={() => addReason(r)}>
                + {r}
              </button>
            ))}
          </div>
          <textarea
            id="offer-note"
            className="modal-textarea"
            rows={2}
            maxLength={200}
            placeholder="e.g. I'll pay cash immediately…"
            value={note}
            onChange={handleNoteChange}
          />
        </div>

        <div className="modal-actions">
          <button className="modal-cancel" onClick={onClose}>Cancel</button>
          <button className="modal-send" onClick={handleSend}
            disabled={sending} aria-busy={sending}>
            {sending ? "Sending…" : "Send Offer"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default React.memo(MakeOfferModal);
