/**
 * src/pages/Unsubscribe.jsx
 * Route: /unsubscribe            (public)
 *
 * Email preference centre. Reached from:
 *   • the "Unsubscribe" link in any campaign email   → ?t=<token>&c=<category>
 *   • the "Email preferences" link in any email      → ?t=<token>
 *   • Settings → Notifications                       → (no token, uses session)
 *
 * Behaviour:
 *   • If `c` is present we unsubscribe from that ONE category immediately
 *     (one click, as the law + inbox providers expect), show a confirmation
 *     with Undo, then let the user fine-tune the rest.
 *   • Otherwise we show all categories as toggles.
 *   • Transactional email (orders, payouts, security) is never shown here —
 *     it can't be switched off.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { apiFetch } from "../utils/apiFetch";
import "../styles/Unsubscribe.css";

const API = `${import.meta.env.VITE_API_BASE_URL}/api/unsubscribe`;

const REASONS = [
  { key: "too_many",     label: "Too many emails" },
  { key: "not_relevant", label: "Not relevant to me" },
  { key: "never_signed", label: "I never signed up" },
  { key: "other",        label: "Other" },
];

const ICONS = {
  weekly_digest     : "📬",
  deals             : "🔥",
  market_newsletter : "🛍️",
  reminders         : "⏰",
  announcements     : "📣",
};

/* ── tiny helpers ─────────────────────────────────────────── */
const withToken = (url, token) =>
  token ? `${url}${url.includes("?") ? "&" : "?"}t=${encodeURIComponent(token)}` : url;

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const MailOffIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 8v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8" />
    <path d="M3 8l9 6 9-6" />
    <path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2" />
  </svg>
);

/* ══════════════════════════════════════════════════════════════
   COMPONENT
══════════════════════════════════════════════════════════════ */
export default function Unsubscribe() {
  const location = useLocation();
  const params   = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const token    = params.get("t") || params.get("token") || "";
  const quickCat = params.get("c") || "";

  const [state, setState]       = useState("loading"); // loading | ready | needs_auth | invalid | error
  const [prefs, setPrefs]       = useState(null);      // { all_unsubscribed, categories:[...] }
  const [email, setEmail]       = useState(null);
  const [busyKey, setBusyKey]   = useState(null);      // category key being saved
  const [banner, setBanner]     = useState(null);      // { kind: 'off'|'on'|'all'|'saved', label, key }
  const [reason, setReason]     = useState(null);
  const [reasonSent, setReasonSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const didQuick = useRef(false);

  const isLoggedIn = Boolean(
    localStorage.getItem("marketplace_token") || localStorage.getItem("token")
  );

  /* ── API wrappers ── */
  const call = useCallback(
    async (path, { method = "GET", body } = {}) => {
      const res = await apiFetch(withToken(`${API}${path}`, token), {
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return res;
    },
    [token]
  );

  const applyResponse = (data) => {
    setPrefs({ all_unsubscribed: data.all_unsubscribed, categories: data.categories });
    if (data.email) setEmail(data.email);
  };

  /* ── Initial load (+ one-click unsubscribe if ?c= is present) ── */
  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (!token && !isLoggedIn) {
        setState("needs_auth");
        return;
      }

      try {
        /* One-click path: unsubscribe first, then render */
        if (quickCat && !didQuick.current) {
          didQuick.current = true;
          const data = await call("", { method: "POST", body: { categories: quickCat === "all" ? "all" : [quickCat] } });
          if (cancelled) return;
          applyResponse(data);
          const cat = data.categories?.find((c) => c.key === quickCat);
          setBanner(
            quickCat === "all"
              ? { kind: "all" }
              : { kind: "off", key: quickCat, label: cat?.label ?? "these emails" }
          );
          setState("ready");
          return;
        }

        const data = await call("/status");
        if (cancelled) return;
        applyResponse(data);
        setState("ready");
      } catch (err) {
        if (cancelled) return;
        if (err?.status === 400) setState("invalid");
        else if (err?.status === 401) setState("needs_auth");
        else {
          setErrorMsg(err?.message || "Something went wrong.");
          setState("error");
        }
      }
    })();

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, quickCat]);

  /* ── Toggle a single category ── */
  const toggle = async (cat) => {
    if (busyKey) return;
    setBusyKey(cat.key);
    try {
      const data = cat.subscribed
        ? await call("", { method: "POST", body: { categories: [cat.key] } })
        : await call("/resubscribe", { method: "POST", body: { categories: [cat.key] } });
      applyResponse(data);
      setBanner(cat.subscribed
        ? { kind: "off", key: cat.key, label: cat.label }
        : { kind: "on",  key: cat.key, label: cat.label });
    } catch (err) {
      setBanner({ kind: "error", label: err?.message || "Could not save. Please try again." });
    } finally {
      setBusyKey(null);
    }
  };

  /* ── Undo the most recent change ── */
  const undo = async () => {
    if (!banner || busyKey) return;
    setBusyKey("__undo");
    try {
      let data;
      if (banner.kind === "all")      data = await call("/resubscribe", { method: "POST", body: { categories: "all" } });
      else if (banner.kind === "off") data = await call("/resubscribe", { method: "POST", body: { categories: [banner.key] } });
      else if (banner.kind === "on")  data = await call("", { method: "POST", body: { categories: [banner.key] } });
      if (data) {
        applyResponse(data);
        setBanner({ kind: "saved", label: "Change undone." });
      }
    } catch (err) {
      setBanner({ kind: "error", label: err?.message || "Could not undo." });
    } finally {
      setBusyKey(null);
    }
  };

  /* ── Unsubscribe from everything / resubscribe to everything ── */
  const setAll = async (on) => {
    if (busyKey) return;
    setBusyKey("__all");
    try {
      const data = on
        ? await call("/resubscribe", { method: "POST", body: { categories: "all" } })
        : await call("", { method: "POST", body: { categories: "all" } });
      applyResponse(data);
      setBanner(on ? { kind: "saved", label: "You're subscribed to all campaign emails again." } : { kind: "all" });
    } catch (err) {
      setBanner({ kind: "error", label: err?.message || "Could not save. Please try again." });
    } finally {
      setBusyKey(null);
    }
  };

  /* ── Optional reason (fire-and-forget) ── */
  const sendReason = async (key) => {
    setReason(key);
    if (reasonSent) return;
    setReasonSent(true);
    const offKeys = (prefs?.categories ?? []).filter((c) => !c.subscribed).map((c) => c.key);
    if (!offKeys.length && !prefs?.all_unsubscribed) return;
    try {
      await call("", {
        method: "POST",
        body: { categories: prefs?.all_unsubscribed ? "all" : offKeys, reason: key },
      });
    } catch { /* non-critical */ }
  };

  /* ══════════════════════════════════════════════════════════
     RENDER
  ══════════════════════════════════════════════════════════ */
  const allOff = prefs ? prefs.categories.every((c) => !c.subscribed) : false;
  const offCount = prefs ? prefs.categories.filter((c) => !c.subscribed).length : 0;

  return (
    <main className="unsub">
      <div className="unsub__card">

        {/* ── Brand ── */}
        <header className="unsub__head">
          <Link to="/" className="unsub__brand" aria-label="Loemart home">
            Loe<span>mart</span>
          </Link>
          <h1 className="unsub__title">Email preferences</h1>
          {email && <p className="unsub__sub">for <strong>{email}</strong></p>}
        </header>

        {/* ── States ── */}
        {state === "loading" && (
          <div className="unsub__center">
            <span className="unsub__spinner" aria-hidden="true" />
            <p>{quickCat ? "Unsubscribing you…" : "Loading your preferences…"}</p>
          </div>
        )}

        {state === "needs_auth" && (
          <div className="unsub__center">
            <span className="unsub__big-icon"><MailOffIcon /></span>
            <h2>We need to know who you are</h2>
            <p>
              Open this page from the <strong>Unsubscribe</strong> link at the bottom of
              any Loemart email, or sign in to manage your preferences.
            </p>
            <Link className="unsub__btn unsub__btn--primary" to="/auth?redirect=/unsubscribe">
              Sign in
            </Link>
          </div>
        )}

        {state === "invalid" && (
          <div className="unsub__center">
            <span className="unsub__big-icon unsub__big-icon--warn"><MailOffIcon /></span>
            <h2>This link isn't valid</h2>
            <p>
              The unsubscribe link looks damaged or incomplete. Try copying the full
              link from the email, or sign in to change your preferences.
            </p>
            <Link className="unsub__btn unsub__btn--primary" to="/auth?redirect=/unsubscribe">
              Sign in
            </Link>
          </div>
        )}

        {state === "error" && (
          <div className="unsub__center">
            <h2>Something went wrong</h2>
            <p>{errorMsg}</p>
            <button className="unsub__btn unsub__btn--primary" onClick={() => window.location.reload()}>
              Try again
            </button>
          </div>
        )}

        {state === "ready" && prefs && (
          <>
            {/* ── Confirmation banner ── */}
            {banner && (
              <div
                className={`unsub__banner unsub__banner--${banner.kind}`}
                role="status"
                aria-live="polite"
              >
                <span className="unsub__banner-icon"><CheckIcon /></span>
                <div className="unsub__banner-text">
                  {banner.kind === "off"   && <>You've been unsubscribed from <strong>{banner.label}</strong>.</>}
                  {banner.kind === "on"    && <>You're subscribed to <strong>{banner.label}</strong> again.</>}
                  {banner.kind === "all"   && <>You've been unsubscribed from <strong>all campaign emails</strong>.</>}
                  {banner.kind === "saved" && banner.label}
                  {banner.kind === "error" && banner.label}
                </div>
                {["off", "on", "all"].includes(banner.kind) && (
                  <button
                    type="button"
                    className="unsub__undo"
                    onClick={undo}
                    disabled={Boolean(busyKey)}
                  >
                    Undo
                  </button>
                )}
              </div>
            )}

            {/* ── Reason (only after an unsubscribe) ── */}
            {banner && ["off", "all"].includes(banner.kind) && (
              <div className="unsub__reason">
                <p className="unsub__reason-title">
                  {reason ? "Thanks for the feedback!" : "Mind telling us why? (optional)"}
                </p>
                {!reason && (
                  <div className="unsub__chips">
                    {REASONS.map((r) => (
                      <button key={r.key} type="button" className="unsub__chip" onClick={() => sendReason(r.key)}>
                        {r.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── Category toggles ── */}
            <p className="unsub__lead">
              Choose which emails you'd like to keep getting. You can change this any time.
            </p>

            <ul className="unsub__list">
              {prefs.categories.map((cat) => {
                const busy = busyKey === cat.key;
                return (
                  <li key={cat.key} className={`unsub__row ${cat.subscribed ? "" : "unsub__row--off"}`}>
                    <span className="unsub__row-icon" aria-hidden="true">{ICONS[cat.key] ?? "✉️"}</span>
                    <div className="unsub__row-text">
                      <span className="unsub__row-label">{cat.label}</span>
                      <span className="unsub__row-desc">{cat.desc}</span>
                      {cat.cadence && <span className="unsub__row-cadence">{cat.cadence}</span>}
                    </div>
                    <label className={`unsub__toggle ${cat.subscribed ? "unsub__toggle--on" : ""} ${busy ? "unsub__toggle--busy" : ""}`}>
                      <span className="sr-only">{cat.subscribed ? "Unsubscribe from" : "Subscribe to"} {cat.label}</span>
                      <input
                        type="checkbox"
                        checked={cat.subscribed}
                        disabled={Boolean(busyKey)}
                        onChange={() => toggle(cat)}
                      />
                      <span className="unsub__track"><span className="unsub__thumb" /></span>
                    </label>
                  </li>
                );
              })}
            </ul>

            {/* ── All on / all off ── */}
            <div className="unsub__all">
              {allOff ? (
                <button
                  type="button"
                  className="unsub__btn unsub__btn--primary"
                  disabled={Boolean(busyKey)}
                  onClick={() => setAll(true)}
                >
                  Subscribe to all again
                </button>
              ) : (
                <button
                  type="button"
                  className="unsub__btn unsub__btn--ghost"
                  disabled={Boolean(busyKey)}
                  onClick={() => setAll(false)}
                >
                  Unsubscribe from all campaign emails
                </button>
              )}
              {offCount > 0 && !allOff && (
                <span className="unsub__count">{offCount} of {prefs.categories.length} switched off</span>
              )}
            </div>

            {/* ── Transactional note ── */}
            <p className="unsub__note">
              You'll still receive important account emails — order updates, payouts,
              security alerts and receipts — because those are required to run your account.
            </p>
          </>
        )}

        <footer className="unsub__foot">
          <Link to="/">Back to Loemart</Link>
          <span>·</span>
          <Link to="/privacy">Privacy</Link>
          <span>·</span>
          <a href="mailto:support@loemart.com">Support</a>
        </footer>
      </div>
    </main>
  );
}
