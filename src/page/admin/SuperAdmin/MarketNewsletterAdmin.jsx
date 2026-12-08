// ════════════════════════════════════════════════════════════
// FILE: src/pages/admin/SuperAdmin/NewsletterAdmin.jsx
// Connected to /api/admin/newsletter (services/marketnewsletter.js)
// ════════════════════════════════════════════════════════════

import React, { useState, useEffect, useCallback, useRef } from "react";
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

export default function NewsletterAdmin({ api, confirm }) {
  // ── Stats & Data States ──────────────────────────────────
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

  // ── Filters & Form Inputs ────────────────────────────────
  const [testEmail, setTestEmail] = useState("adeloyejoshua2020@gmail.com");
  const [statusFilter, setStatusFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [limit, setLimit] = useState(50);

  // ── Action Loading States ────────────────────────────────
  const [sendingTest, setSendingTest] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // ── Notification Banners & Preview Modal ─────────────────
  const [banner, setBanner] = useState(null); // { type: 'success' | 'error', text: '' }
  const [showPreview, setShowPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);

  // ── Load Stats ───────────────────────────────────────────
  const loadStats = useCallback(async () => {
    try {
      setLoadingStats(true);
      const { data } = await api.get("/newsletter/stats");
      if (data?.success && data?.stats) {
        setStats(data.stats);
      }
    } catch (err) {
      console.warn("[NewsletterAdmin] stats err:", err.message);
    } finally {
      setLoadingStats(false);
    }
  }, [api]);

  // ── Load Logs ────────────────────────────────────────────
  const loadLogs = useCallback(async () => {
    try {
      setLoadingLogs(true);
      const params = new URLSearchParams({ limit });
      if (statusFilter) params.append("status", statusFilter);
      if (searchQuery.trim()) params.append("search", searchQuery.trim());

      const { data } = await api.get(`/newsletter/logs?${params.toString()}`);
      if (data?.success) {
        setLogs(data.logs || []);
      }
    } catch (err) {
      console.warn("[NewsletterAdmin] logs err:", err.message);
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }, [api, limit, statusFilter, searchQuery]);

  // Initial fetch & search debounce
  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLogs();
    }, 250);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  // Banner auto-dismiss
  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 6000);
    return () => clearTimeout(timer);
  }, [banner]);

  // ── Action: Send Test Email ──────────────────────────────
  const handleSendTest = async (e) => {
    e.preventDefault();
    if (!testEmail?.trim() || sendingTest) return;

    setSendingTest(true);
    try {
      const { data } = await api.post("/newsletter/test", {
        email: testEmail.trim(),
      });
      if (data?.success) {
        setBanner({
          type: "success",
          text: `Test email successfully sent to ${data.targetEmail || testEmail}! (${data.productsCount || 0} products attached)`,
        });
        loadStats();
        loadLogs();
      } else {
        setBanner({
          type: "error",
          text: data?.error || "Failed to send test email.",
        });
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

  // ── Action: Trigger 4-Day Deal Batch (50 Random Users) ───
  const handleTrigger4Day = () => {
    confirm({
      title: "Trigger 4-Day Rotating Deals?",
      body: "This will immediately select up to 50 random opted-in users who have NOT received an email in the last 4 days and queue a dispatch in the background.",
      confirm: "Start 50-User Batch",
      danger: false,
      action: async () => {
        setActionBusy(true);
        try {
          const { data } = await api.post("/newsletter/trigger-4day");
          if (data?.success) {
            setBanner({
              type: "success",
              text: data.message || "4-Day deal batch started in the background!",
            });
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

  // ── Action: Trigger Full Weekly Digest ───────────────────
  const handleTriggerWeekly = () => {
    confirm({
      title: "Broadcast Weekly Deal Digest?",
      body: "This will start broadcasting this week's Pinterest-style newsletter to ALL eligible subscribers who haven't received it yet this week.",
      confirm: "Broadcast Weekly Digest",
      danger: true,
      action: async () => {
        setActionBusy(true);
        try {
          const { data } = await api.post("/newsletter/trigger-weekly");
          if (data?.success) {
            setBanner({
              type: "success",
              text: data.message || "Weekly newsletter campaign started in the background!",
            });
            setTimeout(() => {
              loadStats();
              loadLogs();
            }, 2500);
          }
        } catch (err) {
          setBanner({
            type: "error",
            text: err?.response?.data?.error || err.message || "Failed to trigger weekly broadcast.",
          });
        } finally {
          setActionBusy(false);
        }
      },
    });
  };

  // ── Action: Load Live Template Preview ───────────────────
  const handleOpenPreview = async () => {
    setShowPreview(true);
    setLoadingPreview(true);
    try {
      const { data } = await api.get("/newsletter/preview");
      setPreviewHtml(typeof data === "string" ? data : "");
    } catch (err) {
      setPreviewHtml(`<div style="padding:20px;color:red;">Failed to load preview: ${err.message}</div>`);
    } finally {
      setLoadingPreview(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem", paddingBottom: "2rem" }}>
      {/* ── Top Header Card ──────────────────────────────── */}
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
              Marketplace Deal Newsletter
            </h2>
            <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--muted, #6b7280)", marginTop: "2px" }}>
              Automated Pinterest-style email campaigns powered by Resend &amp; market.products
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <button
            className="btn b-ghost"
            onClick={handleOpenPreview}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.8rem" }}
          >
            <FiEye /> Preview Template
          </button>
          <button
            className="btn b-ghost"
            onClick={() => {
              loadStats();
              loadLogs();
            }}
            title="Refresh statistics and logs"
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.8rem" }}
          >
            <FiRefreshCw className={loadingStats || loadingLogs ? "spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* ── Alert Notification Banner ─────────────────────── */}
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

      {/* ── KPI Metric Cards ──────────────────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "1rem" }}>
        {/* Total Sent */}
        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted, #6b7280)", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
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

        {/* 4-Day Cooldown Count */}
        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted, #6b7280)", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
            <span>Last 4 Days Sent</span>
            <FiClock color="#3b82f6" size={16} />
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 800, marginTop: "0.4rem", color: "var(--text, #111827)" }}>
            {loadingStats ? "..." : (stats.sent_last_4days || 0).toLocaleString()}
          </div>
          <div style={{ fontSize: "0.75rem", color: "var(--muted, #6b7280)", marginTop: "0.25rem" }}>
            In active 4-day cooldown
          </div>
        </div>

        {/* Eligible Subscribers */}
        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted, #6b7280)", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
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

        {/* Delivery / Success Rate */}
        <div
          style={{
            background: "var(--card-bg, #ffffff)",
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: "12px",
            padding: "1rem 1.25rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "var(--muted, #6b7280)", fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase" }}>
            <span>Success Rate</span>
            <FiZap color="#f59e0b" size={16} />
          </div>
          <div style={{ fontSize: "1.65rem", fontWeight: 800, marginTop: "0.4rem", color: "var(--text, #111827)" }}>
            {loadingStats ? "..." : stats.success_rate || "100%"}
          </div>
          <div style={{ fontSize: "0.75rem", color: stats.total_failed > 0 ? "#ef4444" : "var(--muted, #6b7280)", marginTop: "0.25rem" }}>
            {stats.total_failed || 0} failed attempts
          </div>
        </div>
      </div>

      {/* ── Action Trigger Panels ─────────────────────────── */}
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
            <p style={{ fontSize: "0.78rem", color: "var(--muted, #6b7280)", margin: "0.35rem 0 1rem" }}>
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
                  border: "1px solid var(--border, #d1d5db)",
                  background: "var(--input-bg, #f9fafb)",
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
              <button
                type="submit"
                disabled={sendingTest}
                className="btn b-solid"
                style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.4rem", padding: "0.65rem", fontSize: "0.82rem" }}
              >
                {sendingTest ? <FiRefreshCw className="spin" /> : <FiSend />}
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
            <p style={{ fontSize: "0.78rem", color: "var(--muted, #6b7280)", margin: "0.35rem 0 0.8rem" }}>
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
              💡 Runs automatically via cron on Tuesdays. Use this button to trigger an instant batch.
            </div>
          </div>

          <button
            onClick={handleTrigger4Day}
            disabled={actionBusy}
            className="btn b-solid"
            style={{ background: "#111827", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.4rem", padding: "0.65rem", fontSize: "0.82rem" }}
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
            <p style={{ fontSize: "0.78rem", color: "var(--muted, #6b7280)", margin: "0.35rem 0 0.8rem" }}>
              Broadcasts this week&apos;s digest to all opted-in users (deduplicating already sent subscribers).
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
              💡 Runs automatically every Saturday. Deduplicates by current week key.
            </div>
          </div>

          <button
            onClick={handleTriggerWeekly}
            disabled={actionBusy}
            className="btn b-solid"
            style={{ background: "#7c3aed", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.4rem", padding: "0.65rem", fontSize: "0.82rem" }}
          >
            <FiSend /> Broadcast Weekly Digest
          </button>
        </div>
      </div>

      {/* ── Dispatch Logs Table ───────────────────────────── */}
      <div
        style={{
          background: "var(--card-bg, #ffffff)",
          border: "1px solid var(--border, #e5e7eb)",
          borderRadius: "14px",
          overflow: "hidden",
        }}
      >
        {/* Table Controls Header */}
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
            <p style={{ margin: 0, fontSize: "0.75rem", color: "var(--muted, #6b7280)", marginTop: "2px" }}>
              Real-time delivery logs and error diagnostics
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
                  color: "var(--muted, #9ca3af)",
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
                  border: "1px solid var(--border, #d1d5db)",
                  background: "var(--input-bg, #f9fafb)",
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
                border: "1px solid var(--border, #d1d5db)",
                background: "var(--input-bg, #f9fafb)",
                outline: "none",
              }}
            >
              <option value="">All Statuses</option>
              <option value="sent">Sent Only</option>
              <option value="failed">Failed Only</option>
            </select>

            {/* Rows Limit */}
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              style={{
                padding: "0.45rem 0.65rem",
                fontSize: "0.78rem",
                borderRadius: "6px",
                border: "1px solid var(--border, #d1d5db)",
                background: "var(--input-bg, #f9fafb)",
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

        {/* Table Element */}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem", textAlign: "left" }}>
            <thead>
              <tr
                style={{
                  background: "var(--table-header, #f9fafb)",
                  borderBottom: "1px solid var(--border, #e5e7eb)",
                  color: "var(--muted, #6b7280)",
                  fontSize: "0.7rem",
                  textTransform: "uppercase",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                }}
              >
                <th style={{ padding: "0.75rem 1rem" }}>Status</th>
                <th style={{ padding: "0.75rem 1rem" }}>Subscriber</th>
                <th style={{ padding: "0.75rem 1rem" }}>Campaign / Week Key</th>
                <th style={{ padding: "0.75rem 1rem" }}>Sent At</th>
                <th style={{ padding: "0.75rem 1rem" }}>Diagnostics</th>
              </tr>
            </thead>
            <tbody>
              {loadingLogs ? (
                <tr>
                  <td colSpan="5" style={{ padding: "2.5rem 1rem", textAlign: "center", color: "var(--muted, #6b7280)" }}>
                    <FiRefreshCw className="spin" style={{ marginBottom: "0.4rem" }} />
                    <div>Loading dispatch records...</div>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ padding: "2.5rem 1rem", textAlign: "center", color: "var(--muted, #6b7280)" }}>
                    No newsletter dispatch logs found matching your criteria.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr
                    key={log.id}
                    style={{
                      borderBottom: "1px solid var(--border, #f3f4f6)",
                      transition: "background 0.15s ease",
                    }}
                  >
                    {/* Status Badge */}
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

                    {/* Subscriber */}
                    <td style={{ padding: "0.75rem 1rem" }}>
                      <div style={{ fontWeight: 600, color: "var(--text, #111827)" }}>
                        {log.user_email || "Unknown User"}
                      </div>
                      {log.user_name && (
                        <div style={{ fontSize: "0.72rem", color: "var(--muted, #6b7280)" }}>{log.user_name}</div>
                      )}
                    </td>

                    {/* Campaign Key */}
                    <td style={{ padding: "0.75rem 1rem", fontFamily: "monospace", fontSize: "0.75rem", color: "var(--muted, #4b5563)" }}>
                      {log.week_key || "—"}
                    </td>

                    {/* Sent Date */}
                    <td style={{ padding: "0.75rem 1rem", whiteSpace: "nowrap", color: "var(--muted, #6b7280)", fontSize: "0.75rem" }}>
                      {new Date(log.sent_at).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        hour12: true,
                      })}
                    </td>

                    {/* Diagnostics */}
                    <td style={{ padding: "0.75rem 1rem", maxWidth: "240px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {log.error_message ? (
                        <span style={{ color: "#dc2626", fontFamily: "monospace", fontSize: "0.72rem" }} title={log.error_message}>
                          {log.error_message}
                        </span>
                      ) : (
                        <span style={{ color: "var(--muted, #9ca3af)", fontSize: "0.72rem" }}>
                          Delivered via Resend
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Live Email Preview Modal ──────────────────────── */}
      {showPreview && (
        <div
          className="overlay"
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
            {/* Modal Header */}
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
                <FiEye color="#10b981" /> Live Pinterest Newsletter Preview
              </div>
              <button
                onClick={() => setShowPreview(false)}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  color: "#6b7280",
                  padding: "4px",
                  borderRadius: "6px",
                }}
              >
                <FiX size={18} />
              </button>
            </div>

            {/* Modal Body: Render HTML iframe */}
            <div style={{ flex: 1, background: "#f3f4f6", padding: "0.75rem", overflow: "hidden" }}>
              {loadingPreview ? (
                <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#6b7280" }}>
                  <FiRefreshCw className="spin" style={{ marginRight: "0.5rem" }} /> Loading live template...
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