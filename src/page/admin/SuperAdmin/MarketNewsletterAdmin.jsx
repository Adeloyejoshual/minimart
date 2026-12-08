// ════════════════════════════════════════════════════════════
// FILE: src/page/admin/SuperAdmin/MarketNewsletterAdmin.jsx
// Standalone Newsletter Admin Dashboard
// Works with or without external `api` or `confirm` props
// ════════════════════════════════════════════════════════════

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  FiMail,
  FiSend,
  FiUsers,
  FiCheckCircle,
  FiAlertTriangle,
  FiRefreshCw,
  FiEye,
  FiSearch,
  FiClock,
  FiZap,
  FiLayers,
  FiX,
  FiAlertCircle,
} from "react-icons/fi";

/* ── Fallback API Client (Uses standard fetch if api prop is omitted) ── */
const createDefaultApi = () => {
  const getHeaders = () => {
    const token =
      localStorage.getItem("token") ||
      localStorage.getItem("accessToken") ||
      localStorage.getItem("jwt");
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  return {
    get: async (url) => {
      const endpoint = url.startsWith("/api") ? url : `/api/admin${url.startsWith("/") ? url : `/${url}`}`;
      const res = await fetch(endpoint, {
        method: "GET",
        headers: getHeaders(),
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      return { credentials: res.ok, data };
    },
    post: async (url, payload = {}) => {
      const endpoint = url.startsWith("/api") ? url : `/api/admin${url.startsWith("/") ? url : `/${url}`}`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: getHeaders(),
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      return { credentials: res.ok, data };
    },
  };
};

export default function NewsletterAdmin({ api: customApi, confirm: customConfirm }) {
  const api = useMemo(() => customApi || createDefaultApi(), [customApi]);

  // ── States ─────────────────────────────────────────────────
  const [stats, setStats] = useState({
    total_sent: 0,
    sent_last_4days: 0,
    eligible_users: 0,
    total_failed: 0,
    success_rate: "100%",
  });
  const [logs, setLogs] = useState([]);
  const [loadingStats, setLoadingStats] = useState(true);
  const [loadingLogs, setLoadingLogs] = useState(true);

  // Filters & Inputs
  const [testEmail, setTestEmail] = useState("adeloyejoshua2020@gmail.com");
  const [statusFilter, setStatusFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [limit, setLimit] = useState(50);

  // Loading flags
  const [sendingTest, setSendingTest] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // Notification Banner
  const [banner, setBanner] = useState(null);

  // Email Template Preview
  const [showPreview, setShowPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Built-in Confirmation Dialog State (when confirm prop isn't passed)
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: "",
    body: "",
    confirmText: "Confirm",
    isDanger: false,
    onConfirm: () => {},
  });

  const requestConfirmation = useCallback(
    ({ title, body, confirm, danger = false, action }) => {
      if (typeof customConfirm === "function") {
        customConfirm({ title, body, confirm, danger, action });
      } else {
        setConfirmModal({
          isOpen: true,
          title,
          body,
          confirmText: confirm || "Confirm",
          isDanger: Boolean(danger),
          onConfirm: () => {
            setConfirmModal((m) => ({ ...m, isOpen: false }));
            if (action) action();
          },
        });
      }
    },
    [customConfirm]
  );

  // ── Data Fetching ───────────────────────────────────────────
  const loadStats = useCallback(async () => {
    try {
      setLoadingStats(true);
      const { data } = await api.get("/market-newsletter/stats");
      if (data?.success && data?.stats) {
        setStats(data.stats);
      }
    } catch (err) {
      console.warn("[MarketNewsletterAdmin] stats load error:", err.message);
    } finally {
      setLoadingStats(false);
    }
  }, [api]);

  const loadLogs = useCallback(async () => {
    try {
      setLoadingLogs(true);
      const params = new URLSearchParams({ limit: String(limit) });
      if (statusFilter) params.append("status", statusFilter);
      if (searchQuery.trim()) params.append("search", searchQuery.trim());

      const { data } = await api.get(`/market-newsletter/logs?${params.toString()}`);
      if (data?.success) {
        setLogs(data.logs || []);
      }
    } catch (err) {
      console.warn("[NewsletterAdmin] logs load error:", err.message);
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }, [api, limit, statusFilter, searchQuery]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLogs();
    }, 250);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 6000);
    return () => clearTimeout(timer);
  }, [banner]);

  // ── Handlers ────────────────────────────────────────────────
  const handleSendTest = async (e) => {
    e.preventDefault();
    if (!testEmail?.trim() || sendingTest) return;

    setSendingTest(true);
    try {
      const { data } = await api.post("/market-newsletter/test", { email: testEmail.trim() });
      if (data?.success) {
        setBanner({
          type: "success",
          text: `Test email dispatched to ${data.targetEmail || testEmail}! (${data.productsCount || 0} products attached)`,
        });
        loadStats();
        loadLogs();
      } else {
        setBanner({ type: "error", text: data?.error || "Failed to send test email." });
      }
    } catch (err) {
      setBanner({
        type: "error",
        text: err?.response?.data?.error || err.message || "Failed to dispatch test.",
      });
    } finally {
      setSendingTest(false);
    }
  };

  const handleTrigger4Day = () => {
    requestConfirmation({
      title: "Trigger 4-Day Rotating Deals?",
      body: "This will select up to 50 random opted-in users who haven't received an email in the last 4 days and queue a dispatch in the background.",
      confirm: "Start 50-User Batch",
      danger: false,
      action: async () => {
        setActionBusy(true);
        try {
          const { data } = await api.post("/market-newsletter/trigger-4day");
          if (data?.success) {
            setBanner({ type: "success", text: data.message || "Market Newsletter 4-day dispatch started!" });
            setTimeout(() => {
              loadStats();
              loadLogs();
            }, 2500);
          }
        } catch (err) {
          setBanner({
            type: "error",
            text: err?.response?.data?.error || err.message || "Failed to trigger batch.",
          });
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const handleTriggerWeekly = () => {
    requestConfirmation({
      title: "Broadcast Weekly Market Digest?",
      body: "This will broadcast this week's Market product digest to ALL eligible subscribers who haven't received it yet this week.",
      confirm: "Broadcast Weekly Digest",
      danger: true,
      action: async () => {
        setActionBusy(true);
        try {
          const { data } = await api.post("/market-newsletter/trigger-weekly");
          if (data?.success) {
            setBanner({ type: "success", text: data.message || "Weekly campaign started in background!" });
            setTimeout(() => {
              loadStats();
              loadLogs();
            }, 2500);
          }
        } catch (err) {
          setBanner({
            type: "error",
            text: err?.response?.data?.error || err.message || "Failed to trigger broadcast.",
          });
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  const handleOpenPreview = async () => {
    setShowPreview(true);
    setLoadingPreview(true);
    try {
      const { data } = await api.get("/market-newsletter/preview");
      const htmlContent = typeof data === "string" ? data : data?.html || "";
      setPreviewHtml(htmlContent);
    } catch (err) {
      setPreviewHtml(`<div style="padding:20px;color:red;">Failed to load preview: ${err.message}</div>`);
    } finally {
      setLoadingPreview(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem", paddingBottom: "2.5rem" }}>
      {/* ── Keyframe Animations ── */}
      <style>{`
        @keyframes spinPulse {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        .spin-icon { animation: spinPulse 1s linear infinite; }
        .nl-btn-ghost {
          background: transparent;
          border: 1px solid var(--border, #e5e7eb);
          color: var(--text, #374151);
          border-radius: 8px;
          cursor: pointer;
          font-weight: 600;
          padding: 0.5rem 0.85rem;
          transition: all 0.15s ease;
        }
        .nl-btn-ghost:hover {
          background: rgba(0, 0, 0, 0.04);
          border-color: #d1d5db;
        }
      `}</style>

      {/* ── Top Header ── */}
      <div
        style={{
          background: "var(--card-bg, #ffffff)",
          border: "1px solid var(--border, #e5e7eb)",
          borderRadius: "14px",
          padding: "1.25rem 1.5rem",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "12px",
              background: "rgba(16, 185, 129, 0.12)",
              color: "#10b981",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "1.25rem",
            }}
          >
            <FiMail />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700, color: "var(--text, #111827)" }}>
              Market Newsletter
            </h2>
            <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--muted, #6b7280)", marginTop: "2px" }}>
              Automated Market product discovery campaigns powered by Resend &amp; market.products
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <button
            className="nl-btn-ghost"
            onClick={handleOpenPreview}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.8rem" }}
          >
            <FiEye /> Preview Template
          </button>
          <button
            className="nl-btn-ghost"
            onClick={() => {
              loadStats();
              loadLogs();
            }}
            title="Refresh statistics and logs"
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.8rem" }}
          >
            <FiRefreshCw className={loadingStats || loadingLogs ? "spin-icon" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* ── Notification Banner ── */}
      {banner && (
        <div
          style={{
            padding: "0.85rem 1.15rem",
            borderRadius: "10px",
            fontSize: "0.83rem",
            fontWeight: 500,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            background: banner.type === "success" ? "rgba(16, 185, 129, 0.1)" : "rgba(239, 68, 68, 0.1)",
            border: `1px solid ${banner.type === "success" ? "rgba(16, 185, 129, 0.25)" : "rgba(239, 68, 68, 0.25)"}`,
            color: banner.type === "success" ? "#065f46" : "#991b1b",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            {banner.type === "success" ? <FiCheckCircle size={18} /> : <FiAlertCircle size={18} />}
            <span>{banner.text}</span>
          </div>
          <button
            onClick={() => setBanner(null)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", padding: "2px" }}
          >
            <FiX size={16} />
          </button>
        </div>
      )}

      {/* ── KPI Metric Cards ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "1rem" }}>
        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "#6b7280", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
            <span>Total Delivered</span>
            <FiSend color="#10b981" size={16} />
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 800, marginTop: "0.4rem", color: "var(--text, #111827)" }}>
            {loadingStats ? "..." : (stats.total_sent || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#10b981", marginTop: "0.25rem", fontWeight: 600 }}>
            All-time successful sends
          </div>
        </div>

        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "#6b7280", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
            <span>Last 4 Days Sent</span>
            <FiClock color="#3b82f6" size={16} />
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 800, marginTop: "0.4rem", color: "var(--text, #111827)" }}>
            {loadingStats ? "..." : (stats.sent_last_4days || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: "0.25rem" }}>
            In active 4-day cooldown
          </div>
        </div>

        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "#6b7280", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
            <span>Subscribers</span>
            <FiUsers color="#8b5cf6" size={16} />
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 800, marginTop: "0.4rem", color: "var(--text, #111827)" }}>
            {loadingStats ? "..." : (stats.eligible_users || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "0.75rem", color: "#8b5cf6", marginTop: "0.25rem", fontWeight: 600 }}>
            Opted-in &amp; verified users
          </div>
        </div>

        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "#6b7280", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
            <span>Success Rate</span>
            <FiZap color="#f59e0b" size={16} />
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 800, marginTop: "0.4rem", color: "var(--text, #111827)" }}>
            {loadingStats ? "..." : stats.success_rate || "100%"}
          </div>
          <div style={{ fontSize: "0.75rem", color: stats.total_failed > 0 ? "#ef4444" : "#6b7280", marginTop: "0.25rem" }}>
            {stats.total_failed || 0} failed attempts
          </div>
        </div>
      </div>

      {/* ── Action Trigger Panels ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))", gap: "1rem" }}>
        {/* Panel 1: Instant Test Email */}
        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "14px",
            padding: "1.25rem 1.5rem",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.92rem", fontWeight: 700, color: "var(--text, #111827)" }}>
              <FiSend color="#10b981" /> Send Live Test Email
            </div>
            <p style={{ fontSize: "0.78rem", color: "#6b7280", margin: "0.35rem 0 1rem" }}>
              Dispatches a live test email rendered with current top &amp; sponsored products from <code>market.products</code>.
            </p>

            <form onSubmit={handleSendTest} style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="admin@loemart.com"
                required
                style={{
                  width: "100%",
                  padding: "0.65rem 0.85rem",
                  fontSize: "0.82rem",
                  borderRadius: "8px",
                  border: "1px solid #d1d5db",
                  background: "#f9fafb",
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
              <button
                type="submit"
                disabled={sendingTest}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "0.4rem",
                  padding: "0.65rem",
                  fontSize: "0.82rem",
                  borderRadius: "8px",
                  background: "#10b981",
                  color: "#ffffff",
                  border: "none",
                  fontWeight: 700,
                  cursor: sendingTest ? "not-allowed" : "pointer",
                }}
              >
                {sendingTest ? <FiRefreshCw className="spin-icon" /> : <FiSend />}
                {sendingTest ? "Sending Test..." : "Send Test to Inbox"}
              </button>
            </form>
          </div>
        </div>

        {/* Panel 2: 4-Day Rotating Deals Batch */}
        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "14px",
            padding: "1.25rem 1.5rem",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.92rem", fontWeight: 700, color: "var(--text, #111827)" }}>
              <FiLayers color="#3b82f6" /> 4-Day Deal Dispatch (50 Users)
            </div>
            <p style={{ fontSize: "0.78rem", color: "#6b7280", margin: "0.35rem 0 0.8rem" }}>
              Randomly picks up to 50 opted-in subscribers with no send in the last 4 days.
            </p>
            <div
              style={{
                fontSize: "0.73rem",
                padding: "0.6rem 0.8rem",
                borderRadius: "8px",
                background: "rgba(59, 130, 246, 0.08)",
                color: "#1e40af",
                marginBottom: "1rem",
              }}
            >
              Runs automatically on schedule. Use this to trigger an instant batch.
            </div>
          </div>

          <button
            onClick={handleTrigger4Day}
            disabled={actionBusy}
            style={{
              background: "#111827",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.4rem",
              padding: "0.65rem",
              fontSize: "0.82rem",
              borderRadius: "8px",
              border: "none",
              fontWeight: 700,
              cursor: actionBusy ? "not-allowed" : "pointer",
            }}
          >
            <FiZap color="#f59e0b" /> Dispatch 50 Users Batch
          </button>
        </div>

        {/* Panel 3: Full Weekly Broadcast */}
        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "14px",
            padding: "1.25rem 1.5rem",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.92rem", fontWeight: 700, color: "var(--text, #111827)" }}>
              <FiMail color="#8b5cf6" /> Full Weekly Digest Broadcast
            </div>
            <p style={{ fontSize: "0.78rem", color: "#6b7280", margin: "0.35rem 0 0.8rem" }}>
              Broadcasts this week&apos;s digest to all opted-in subscribers (safely deduplicated).
            </p>
            <div
              style={{
                fontSize: "0.73rem",
                padding: "0.6rem 0.8rem",
                borderRadius: "8px",
                background: "rgba(139, 92, 246, 0.08)",
                color: "#5b21b6",
                marginBottom: "1rem",
              }}
            >
              Automatically keys by current week (e.g. 2025-W12) to prevent double sending.
            </div>
          </div>

          <button
            onClick={handleTriggerWeekly}
            disabled={actionBusy}
            style={{
              background: "#7c3aed",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "0.4rem",
              padding: "0.65rem",
              fontSize: "0.82rem",
              borderRadius: "8px",
              border: "none",
              fontWeight: 700,
              cursor: actionBusy ? "not-allowed" : "pointer",
            }}
          >
            <FiSend /> Broadcast Weekly Digest
          </button>
        </div>
      </div>

      {/* ── Dispatch Logs Table ── */}
      <div
        style={{
          background: "var(--card-bg, #ffffff)",
          border: "1px solid var(--border, #e5e7eb)",
          borderRadius: "14px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "1rem 1.25rem",
            borderBottom: "1px solid var(--border, #e5e7eb)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: "0.92rem", fontWeight: 700, color: "var(--text, #111827)" }}>
              Recent Dispatch Activity
            </h3>
            <p style={{ margin: 0, fontSize: "0.75rem", color: "#6b7280", marginTop: "2px" }}>
              Real-time delivery logs from <code>public.market_newsletter_logs</code>
            </p>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
            {/* Search Input */}
            <div style={{ position: "relative" }}>
              <FiSearch
                style={{
                  position: "absolute",
                  left: "9px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "#9ca3af",
                  fontSize: "0.75rem",
                }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search email/name..."
                style={{
                  padding: "0.45rem 0.65rem 0.45rem 1.8rem",
                  fontSize: "0.78rem",
                  borderRadius: "6px",
                  border: "1px solid #d1d5db",
                  background: "#f9fafb",
                  outline: "none",
                  width: "160px",
                }}
              />
            </div>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{
                padding: "0.45rem 0.65rem",
                fontSize: "0.78rem",
                borderRadius: "6px",
                border: "1px solid #d1d5db",
                background: "#f9fafb",
                outline: "none",
              }}
            >
              <option value="">All Statuses</option>
              <option value="sent">Sent Only</option>
              <option value="failed">Failed Only</option>
            </select>

            {/* Limit Filter */}
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              style={{
                padding: "0.45rem 0.65rem",
                fontSize: "0.78rem",
                borderRadius: "6px",
                border: "1px solid #d1d5db",
                background: "#f9fafb",
                outline: "none",
              }}
            >
              <option value="25">25 rows</option>
              <option value="50">50 rows</option>
              <option value="100">100 rows</option>
              <option value="200">200 rows</option>
            </select>
          </div>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem", textAlign: "left" }}>
            <thead>
              <tr
                style={{
                  background: "#f9fafb",
                  borderBottom: "1px solid #e5e7eb",
                  color: "#6b7280",
                  fontSize: "0.7rem",
                  textTransform: "uppercase",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                }}
              >
                <th style={{ padding: "0.75rem 1rem" }}>Status</th>
                <th style={{ padding: "0.75rem 1rem" }}>Subscriber</th>
                <th style={{ padding: "0.75rem 1rem" }}>Campaign Key</th>
                <th style={{ padding: "0.75rem 1rem" }}>Sent At</th>
                <th style={{ padding: "0.75rem 1rem" }}>Diagnostics</th>
              </tr>
            </thead>
            <tbody>
              {loadingLogs ? (
                <tr>
                  <td colSpan="5" style={{ padding: "2.5rem 1rem", textAlign: "center", color: "#6b7280" }}>
                    <FiRefreshCw className="spin-icon" style={{ marginBottom: "0.4rem" }} />
                    <div>Loading dispatch records...</div>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ padding: "2.5rem 1rem", textAlign: "center", color: "#6b7280" }}>
                    No dispatch logs found matching criteria.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} style={{ borderBottom: "1px solid #f3f4f6" }}>
                    <td style={{ padding: "0.75rem 1rem", whiteSpace: "nowrap" }}>
                      {log.status === "sent" ? (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.3rem",
                            padding: "0.2rem 0.55rem",
                            borderRadius: "999px",
                            fontSize: "0.68rem",
                            fontWeight: 700,
                            background: "rgba(16, 185, 129, 0.1)",
                            color: "#059669",
                            border: "1px solid rgba(16, 185, 129, 0.2)",
                          }}
                        >
                          <span style={{ width: "5px", height: "5px", borderRadius: "50%", background: "#10b981" }} />
                          SENT
                        </span>
                      ) : (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "0.3rem",
                            padding: "0.2rem 0.55rem",
                            borderRadius: "999px",
                            fontSize: "0.68rem",
                            fontWeight: 700,
                            background: "rgba(239, 68, 68, 0.1)",
                            color: "#dc2626",
                            border: "1px solid rgba(239, 68, 68, 0.2)",
                          }}
                        >
                          <span style={{ width: "5px", height: "5px", borderRadius: "50%", background: "#ef4444" }} />
                          FAILED
                        </span>
                      )}
                    </td>

                    <td style={{ padding: "0.75rem 1rem" }}>
                      <div style={{ fontWeight: 600, color: "var(--text, #111827)" }}>
                        {log.user_email || "Unknown User"}
                      </div>
                      {log.user_name && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>{log.user_name}</div>}
                    </td>

                    <td style={{ padding: "0.75rem 1rem", fontFamily: "monospace", fontSize: "0.75rem", color: "#4b5563" }}>
                      {log.week_key || "—"}
                    </td>

                    <td style={{ padding: "0.75rem 1rem", whiteSpace: "nowrap", color: "#6b7280", fontSize: "0.75rem" }}>
                      {new Date(log.sent_at).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        hour12: true,
                      })}
                    </td>

                    <td style={{ padding: "0.75rem 1rem", maxWidth: "240px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {log.error_message ? (
                        <span style={{ color: "#dc2626", fontFamily: "monospace", fontSize: "0.72rem" }} title={log.error_message}>
                          {log.error_message}
                        </span>
                      ) : (
                        <span style={{ color: "#9ca3af", fontSize: "0.72rem" }}>Delivered via Resend</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Built-in Confirmation Modal ── */}
      {confirmModal.isOpen && (
        <div
          onClick={() => setConfirmModal((m) => ({ ...m, isOpen: false }))}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            zIndex: 10000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
            backdropFilter: "blur(2px)",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#ffffff",
              borderRadius: "14px",
              maxWidth: "440px",
              width: "100%",
              padding: "1.5rem",
              boxShadow: "0 20px 25px -5px rgba(0,0,0,0.2)",
            }}
          >
            <h3 style={{ margin: "0 0 0.5rem", fontSize: "1.05rem", fontWeight: 700, color: "#111827" }}>
              {confirmModal.title}
            </h3>
            <p style={{ margin: "0 0 1.25rem", fontSize: "0.85rem", color: "#4b5563", lineHeight: 1.5 }}>
              {confirmModal.body}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
              <button
                className="nl-btn-ghost"
                onClick={() => setConfirmModal((m) => ({ ...m, isOpen: false }))}
              >
                Cancel
              </button>
              <button
                onClick={confirmModal.onConfirm}
                style={{
                  background: confirmModal.isDanger ? "#dc2626" : "#111827",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: "8px",
                  padding: "0.5rem 1rem",
                  fontWeight: 700,
                  fontSize: "0.82rem",
                  cursor: "pointer",
                }}
              >
                {confirmModal.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Live Email Preview Modal ── */}
      {showPreview && (
        <div
          onClick={() => setShowPreview(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
            backdropFilter: "blur(4px)",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#ffffff",
              borderRadius: "16px",
              width: "100%",
              maxWidth: "680px",
              height: "88vh",
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.25)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "0.9rem 1.25rem",
                borderBottom: "1px solid #e5e7eb",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "#f9fafb",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 700, fontSize: "0.88rem", color: "#111827" }}>
                <FiEye color="#10b981" /> Live Market Newsletter Preview
              </div>
              <button
                onClick={() => setShowPreview(false)}
                style={{ background: "none", border: "none", cursor: "pointer", color: "#6b7280", padding: "4px" }}
              >
                <FiX size={18} />
              </button>
            </div>

            <div style={{ flex: 1, background: "#f3f4f6", padding: "0.75rem", overflow: "hidden" }}>
              {loadingPreview ? (
                <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#6b7280" }}>
                  <FiRefreshCw className="spin-icon" style={{ marginRight: "0.5rem" }} /> Loading live template...
                </div>
              ) : (
                <iframe
                  srcDoc={previewHtml}
                  title="Live Email Preview"
                  style={{
                    width: "100%",
                    height: "100%",
                    border: "1px solid #e5e7eb",
                    borderRadius: "10px",
                    background: "#ffffff",
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}