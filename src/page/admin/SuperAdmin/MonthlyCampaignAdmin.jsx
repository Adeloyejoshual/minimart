/**
 * src/page/admin/SuperAdmin/MonthlyCampaignAdmin.jsx
 *
 * Admin panel for the Monthly Roundup campaign.
 *  • Stats (eligible / pending / sent this month / history)
 *  • "From the Loemart team" issue editor per month (+ pause switch)
 *  • Live preview, test send, manual dispatch
 *  • Dispatch logs
 */

import React, { useState, useEffect, useCallback } from "react";
import { Card, StatCard, Rfr } from "../adminlayout/atoms";

const inputStyle = {
  width: "100%", padding: "9px 12px", borderRadius: 6, fontSize: ".82rem",
  border: "1.5px solid var(--border, #e8e6e0)", outline: "none", boxSizing: "border-box",
  background: "var(--card, #fff)", color: "inherit",
};
const labelStyle = { display: "block", fontSize: ".72rem", fontWeight: 700, color: "var(--muted)", marginBottom: 4, textTransform: "uppercase", letterSpacing: ".04em" };
const noteStyle = (ok) => ({
  marginTop: 10, padding: "8px 12px", borderRadius: 6, fontSize: ".78rem",
  background: ok ? "#dcfce7" : "#ffe4e6", color: ok ? "#166534" : "#9f1239",
  border: `1px solid ${ok ? "#86efac" : "#fecdd3"}`,
});

function monthOptions() {
  const out = [];
  const now = new Date();
  for (let i = -1; i <= 3; i++) {           // next month … 3 months back
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    out.push({ key, label: i === 1 ? `${label} (default — last month)` : label });
  }
  return out;
}

export default function MonthlyCampaignAdmin({ api, confirm }) {
  const [stats, setStats]     = useState({});
  const [logs, setLogs]       = useState([]);
  const [loading, setLoading] = useState(false);

  const months = monthOptions();
  const [month, setMonth]     = useState(months[1].key);

  const [issue, setIssue]       = useState({ headline: "", message: "", cta_label: "", cta_url: "", enabled: true });
  const [defaultNote, setDefaultNote] = useState(null);
  const [savingIssue, setSavingIssue] = useState(false);
  const [issueMsg, setIssueMsg] = useState(null);

  const [testEmail, setTestEmail]   = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const [triggering, setTriggering] = useState(false);
  const [triggerMsg, setTriggerMsg] = useState(null);
  const [limit, setLimit] = useState("");

  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);

  /* ── loaders ── */
  const fetchData = useCallback(async () => {
    if (!api) return;
    setLoading(true);
    try {
      const [s, l] = await Promise.all([
        api.get("/monthly-campaign/stats").catch(() => ({ data: {} })),
        api.get("/monthly-campaign/logs", { params: { limit: 60 } }).catch(() => ({ data: {} })),
      ]);
      if (s?.data?.success) setStats(s.data.stats || {});
      if (l?.data?.success) setLogs(l.data.logs || []);
    } finally {
      setLoading(false);
    }
  }, [api]);

  const fetchIssue = useCallback(async (m) => {
    if (!api) return;
    try {
      const { data } = await api.get("/monthly-campaign/issue", { params: { month: m } });
      if (data?.success) {
        const i = data.issue || {};
        setIssue({
          headline: i.headline || "", message: i.message || "",
          cta_label: i.cta_label || "", cta_url: i.cta_url || "",
          enabled: i.enabled !== false,
        });
        setDefaultNote(data.default_note || null);
      }
    } catch { /* ignore */ }
  }, [api]);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => { fetchIssue(month); setPreview(null); setIssueMsg(null); }, [month, fetchIssue]);

  /* ── actions ── */
  const saveIssue = async (e) => {
    e?.preventDefault();
    setSavingIssue(true); setIssueMsg(null);
    try {
      const { data } = await api.put("/monthly-campaign/issue", { month, ...issue });
      setIssueMsg({ ok: true, text: data?.success ? "Saved. This note will appear in the email for this month." : (data?.error || "Save failed") });
    } catch (err) {
      setIssueMsg({ ok: false, text: err.response?.data?.error || err.message });
    } finally {
      setSavingIssue(false);
    }
  };

  const togglePaused = async () => {
    const next = !issue.enabled;
    setIssue((p) => ({ ...p, enabled: next }));
    try {
      await api.put("/monthly-campaign/issue", { month, ...issue, enabled: next });
      setIssueMsg({ ok: true, text: next ? "This month's roundup is ON." : "This month's roundup is PAUSED — the scheduler will skip it." });
    } catch (err) {
      setIssue((p) => ({ ...p, enabled: !next }));
      setIssueMsg({ ok: false, text: err.response?.data?.error || err.message });
    }
  };

  const loadPreview = async () => {
    setPreviewing(true);
    try {
      const { data } = await api.get("/monthly-campaign/preview", { params: { month, email: testEmail || undefined } });
      if (data?.success) setPreview(data);
    } catch (err) {
      setPreview({ error: err.response?.data?.error || err.message });
    } finally {
      setPreviewing(false);
    }
  };

  const sendTest = async (e) => {
    e.preventDefault();
    if (!testEmail) return;
    setSendingTest(true); setTestResult(null);
    try {
      const { data } = await api.post("/monthly-campaign/test", { email: testEmail, month });
      setTestResult(data);
    } catch (err) {
      setTestResult({ success: false, error: err.response?.data?.error || err.message });
    } finally {
      setSendingTest(false);
    }
  };

  const trigger = () => {
    const run = async () => {
      setTriggering(true); setTriggerMsg(null);
      try {
        const body = { month };
        if (limit) body.limit = Number(limit);
        if (!issue.enabled) body.force = true;
        const { data } = await api.post("/monthly-campaign/trigger", body);
        setTriggerMsg({ ok: true, text: data?.message || "Started." });
        setTimeout(fetchData, 2500);
      } catch (err) {
        setTriggerMsg({ ok: false, text: err.response?.data?.error || err.message });
      } finally {
        setTriggering(false);
      }
    };
    const label = months.find((m) => m.key === month)?.label || month;
    const body = `Send the ${label.replace(/ \(.*\)$/, "")} roundup to ${limit ? `up to ${limit}` : "ALL"} eligible users who haven't received it yet?` +
      (stats.dry_run ? "\n\nServer is in DRY-RUN mode — nothing will actually be delivered." : "");
    if (confirm) confirm({ title: "Send Monthly Roundup", body, confirm: "Send now", action: run });
    else if (window.confirm(body)) run();
  };

  const hasCustom = Boolean(issue.headline.trim() || issue.message.trim());

  const useDefault = () => {
    if (!defaultNote) return;
    setIssue((p) => ({ ...p, headline: defaultNote.headline || "", message: defaultNote.message || "",
      cta_label: defaultNote.cta_label || "", cta_url: defaultNote.cta_url || "" }));
    setIssueMsg({ ok: true, text: "Built-in message loaded — edit it and save, or clear the fields to go back to the automatic one." });
  };

  const clearCustom = async () => {
    setIssue((p) => ({ ...p, headline: "", message: "", cta_label: "", cta_url: "" }));
    setSavingIssue(true); setIssueMsg(null);
    try {
      await api.put("/monthly-campaign/issue", { month, headline: "", message: "", cta_label: "", cta_url: "", enabled: issue.enabled });
      setIssueMsg({ ok: true, text: "Custom note removed — the built-in message for this month will be used." });
    } catch (err) {
      setIssueMsg({ ok: false, text: err.response?.data?.error || err.message });
    } finally {
      setSavingIssue(false);
    }
  };

  /* ── render ── */
  return (
    <>
      <div className="ph">
        <div className="ph-left">
          <h1>Monthly Roundup</h1>
          <p style={{ margin: "4px 0 0", fontSize: ".8rem", color: "var(--muted)" }}>
            Personalised "your month on Loemart" email · {stats.schedule || "09:00 on the 1st"} ·
            {stats.dry_run ? <strong style={{ color: "#b45309" }}> DRY-RUN mode</strong> : " live"}
            {stats.running && <strong style={{ color: "#1d4ed8" }}> · dispatch running…</strong>}
          </p>
        </div>
        <div className="ph-right"><Rfr onClick={fetchData} /></div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12, marginBottom: 16 }}>
        <StatCard label="Eligible Users"        value={(stats.eligible_users || 0).toLocaleString()} color="c-purple" />
        <StatCard label={`Pending (${stats.current_month_label || "this month"})`} value={(stats.pending_this_month || 0).toLocaleString()} color="c-orange" />
        <StatCard label="Sent This Month"       value={(stats.sent_this_month || 0).toLocaleString()} color="c-green" />
        <StatCard label="Sent All-Time"         value={(stats.total_sent || 0).toLocaleString()} color="c-blue" />
        <StatCard label="Failed All-Time"       value={(stats.total_failed || 0).toLocaleString()} color="c-orange" />
      </div>

      {/* Month selector */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
        <label style={{ ...labelStyle, margin: 0 }}>Editing issue for</label>
        <select value={month} onChange={(e) => setMonth(e.target.value)} style={{ ...inputStyle, width: "auto", minWidth: 240 }}>
          {months.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
        <button
          type="button"
          onClick={togglePaused}
          className="btn"
          style={{
            padding: "8px 14px", fontSize: ".78rem", fontWeight: 700, borderRadius: 6, cursor: "pointer",
            background: issue.enabled ? "#dcfce7" : "#fef3c7", color: issue.enabled ? "#166534" : "#92400e",
            border: `1px solid ${issue.enabled ? "#86efac" : "#fde68a"}`,
          }}
        >
          {issue.enabled ? "● Scheduled — click to pause" : "❚❚ Paused — click to resume"}
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16, marginBottom: 16 }}>

        {/* Issue editor */}
        <Card title='✍️ "From the Loemart team" note'>
          <form onSubmit={saveIssue} style={{ padding: 16, display: "grid", gap: 12 }}>
            <p style={{ margin: 0, fontSize: ".78rem", color: "var(--muted)" }}>
              Shown in a highlighted box inside the email. Every month has a <strong>built-in message</strong> that
              goes out automatically — write your own here to replace it for the selected month.
            </p>

            {/* What will actually be sent */}
            <div style={{
              padding: "10px 12px", borderRadius: 8, fontSize: ".78rem", lineHeight: 1.5,
              background: hasCustom ? "#eff6ff" : "#fffbeb",
              border: `1px solid ${hasCustom ? "#bfdbfe" : "#fde68a"}`,
              color: hasCustom ? "#1e3a8a" : "#78350f",
            }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                {hasCustom ? "✍️ Sending your custom note" : "🤖 Sending the built-in message"}
              </div>
              {!hasCustom && defaultNote && (
                <>
                  <div style={{ fontWeight: 700 }}>{defaultNote.headline}</div>
                  <div style={{ whiteSpace: "pre-line", marginTop: 2 }}>{defaultNote.message}</div>
                  {defaultNote.cta_label && (
                    <div style={{ marginTop: 4, opacity: .8 }}>Button: <strong>{defaultNote.cta_label}</strong> → {defaultNote.cta_url}</div>
                  )}
                  <button type="button" onClick={useDefault} className="btn"
                    style={{ marginTop: 8, padding: "6px 12px", fontSize: ".74rem", fontWeight: 700 }}>
                    Load into editor to customise
                  </button>
                </>
              )}
              {hasCustom && (
                <div style={{ opacity: .85 }}>
                  Clear the fields and save to fall back to the built-in message.
                </div>
              )}
            </div>
            <div>
              <label style={labelStyle}>Headline <span style={{ fontWeight: 400 }}>(≤120)</span></label>
              <input style={inputStyle} maxLength={120} value={issue.headline}
                onChange={(e) => setIssue({ ...issue, headline: e.target.value })}
                placeholder="e.g. Free delivery on all Market orders this month" />
            </div>
            <div>
              <label style={labelStyle}>Message <span style={{ fontWeight: 400 }}>(blank line = new paragraph)</span></label>
              <textarea style={{ ...inputStyle, minHeight: 110, resize: "vertical" }} maxLength={2000} value={issue.message}
                onChange={(e) => setIssue({ ...issue, message: e.target.value })}
                placeholder="What's new, what's coming, or a thank-you to the community…" />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 10 }}>
              <div>
                <label style={labelStyle}>Button label</label>
                <input style={inputStyle} maxLength={40} value={issue.cta_label}
                  onChange={(e) => setIssue({ ...issue, cta_label: e.target.value })} placeholder="Shop deals" />
              </div>
              <div>
                <label style={labelStyle}>Button link</label>
                <input style={inputStyle} value={issue.cta_url}
                  onChange={(e) => setIssue({ ...issue, cta_url: e.target.value })} placeholder="/deals or https://…" />
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="submit" disabled={savingIssue} className="btn b-primary" style={{ padding: "9px 18px", fontSize: ".82rem" }}>
                {savingIssue ? "Saving…" : "Save note"}
              </button>
              <button type="button" onClick={loadPreview} disabled={previewing} className="btn" style={{ padding: "9px 18px", fontSize: ".82rem" }}>
                {previewing ? "Rendering…" : "Preview email"}
              </button>
              {hasCustom && (
                <button type="button" onClick={clearCustom} disabled={savingIssue} className="btn"
                  style={{ padding: "9px 14px", fontSize: ".78rem", color: "#9f1239", marginLeft: "auto" }}>
                  Use built-in instead
                </button>
              )}
            </div>
            {issueMsg && <div style={noteStyle(issueMsg.ok)}>{issueMsg.text}</div>}
          </form>
        </Card>

        {/* Test + trigger */}
        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <Card title="🧪 Send a test">
            <form onSubmit={sendTest} style={{ padding: 16 }}>
              <p style={{ margin: "0 0 10px", fontSize: ".78rem", color: "var(--muted)" }}>
                Sends a real email for the selected month. If the address belongs to a user, their own stats are used.
              </p>
              <div style={{ display: "flex", gap: 8 }}>
                <input type="email" required value={testEmail} onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="you@loemart.com" style={{ ...inputStyle, flex: 1 }} />
                <button type="submit" disabled={sendingTest} className="btn b-primary" style={{ padding: "8px 16px", fontSize: ".82rem" }}>
                  {sendingTest ? "Sending…" : "Send test"}
                </button>
              </div>
              {testResult && (
                <div style={noteStyle(testResult.success)}>
                  {testResult.success ? `✅ Sent to ${testResult.targetEmail}` : `❌ ${testResult.error}`}
                </div>
              )}
            </form>
          </Card>

          <Card title="🚀 Send to everyone">
            <div style={{ padding: 16 }}>
              <p style={{ margin: "0 0 10px", fontSize: ".78rem", color: "var(--muted)" }}>
                The scheduler does this automatically on the 1st. Use this to send early, re-run after a failure,
                or send a limited batch. Users already logged for the month are skipped.
              </p>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
                <label style={{ ...labelStyle, margin: 0, whiteSpace: "nowrap" }}>Max users</label>
                <input type="number" min="1" value={limit} onChange={(e) => setLimit(e.target.value)}
                  placeholder="all" style={{ ...inputStyle, width: 110 }} />
              </div>
              <button type="button" onClick={trigger} disabled={triggering || stats.running} className="btn"
                style={{ background: "#000", color: "#fff", padding: "10px 20px", fontSize: ".82rem", fontWeight: 700, width: "100%", borderRadius: 6, cursor: "pointer" }}>
                {triggering ? "Starting…" : stats.running ? "Dispatch running…" : `Send ${months.find((m) => m.key === month)?.label.replace(/ \(.*\)$/, "")} roundup now`}
              </button>
              {!issue.enabled && (
                <p style={{ margin: "8px 0 0", fontSize: ".74rem", color: "#92400e" }}>
                  This month is paused — a manual send will still go out (force).
                </p>
              )}
              {triggerMsg && <div style={noteStyle(triggerMsg.ok)}>{triggerMsg.text}</div>}
            </div>
          </Card>
        </div>
      </div>

      {/* Preview */}
      {preview && (
        <Card title={`👁️ Preview — ${preview.month_label || month}`} actions={
          <button type="button" className="btn" style={{ fontSize: ".75rem" }} onClick={() => setPreview(null)}>Close</button>
        }>
          {preview.error ? (
            <div style={{ padding: 16 }}><div style={noteStyle(false)}>{preview.error}</div></div>
          ) : (
            <div style={{ padding: 16 }}>
              <p style={{ margin: "0 0 4px", fontSize: ".82rem" }}><strong>Subject:</strong> {preview.subject}</p>
              <p style={{ margin: "0 0 10px", fontSize: ".74rem", color: "var(--muted)" }}>
                Sample user: {preview.sample_user?.email} ({preview.sample_user?.kind}) ·
                {" "}{preview.content_summary?.top_market} market products · {preview.content_summary?.top_loemart} listings ·
                {" "}team note: {preview.content_summary?.note_source === "custom" ? "custom" : "built-in"}
              </p>
              <iframe title="Monthly roundup preview" srcDoc={preview.html}
                style={{ width: "100%", height: 900, border: "1px solid var(--border, #eee)", borderRadius: 8, background: "#f6f5f2" }} />
            </div>
          )}
        </Card>
      )}

      {/* History per month */}
      {Array.isArray(stats.months) && stats.months.length > 0 && (
        <Card title="📅 Month-by-month">
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".8rem" }}>
              <thead>
                <tr style={{ background: "var(--card2, #fafaf8)", borderBottom: "1px solid var(--border, #eee)", textAlign: "left" }}>
                  <th style={{ padding: "10px 14px" }}>Month</th>
                  <th style={{ padding: "10px 14px" }}>Sent</th>
                  <th style={{ padding: "10px 14px" }}>Failed</th>
                  <th style={{ padding: "10px 14px" }}>Last activity</th>
                </tr>
              </thead>
              <tbody>
                {stats.months.map((m) => (
                  <tr key={m.month_key} style={{ borderBottom: "1px solid var(--border, #f0f0f0)" }}>
                    <td style={{ padding: "10px 14px", fontFamily: "var(--mono)" }}>{m.month_key}</td>
                    <td style={{ padding: "10px 14px", color: "#15803d", fontWeight: 700 }}>{m.sent}</td>
                    <td style={{ padding: "10px 14px", color: m.failed ? "#be123c" : "inherit" }}>{m.failed}</td>
                    <td style={{ padding: "10px 14px", color: "var(--muted)" }}>{m.last_sent_at ? new Date(m.last_sent_at).toLocaleString() : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Logs */}
      <Card title="Recent dispatch logs">
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".8rem" }}>
            <thead>
              <tr style={{ background: "var(--card2, #fafaf8)", borderBottom: "1px solid var(--border, #eee)", textAlign: "left" }}>
                <th style={{ padding: "10px 14px" }}>Recipient</th>
                <th style={{ padding: "10px 14px" }}>Status</th>
                <th style={{ padding: "10px 14px" }}>Month</th>
                <th style={{ padding: "10px 14px" }}>Sent at</th>
                <th style={{ padding: "10px 14px" }}>Error</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan="5" style={{ padding: 20, textAlign: "center", color: "#aaa" }}>Loading…</td></tr>}
              {!loading && !logs.length && <tr><td colSpan="5" style={{ padding: 20, textAlign: "center", color: "#aaa" }}>No sends yet.</td></tr>}
              {logs.map((log) => (
                <tr key={log.id} style={{ borderBottom: "1px solid var(--border, #f0f0f0)" }}>
                  <td style={{ padding: "10px 14px", fontWeight: 600 }}>
                    {log.user_email || "Unknown"}
                    {log.user_name && <span style={{ color: "#aaa", fontWeight: 400, marginLeft: 6 }}>({log.user_name})</span>}
                  </td>
                  <td style={{ padding: "10px 14px" }}>
                    <span style={{
                      padding: "2px 8px", borderRadius: 999, fontSize: ".7rem", fontWeight: 700,
                      background: log.status === "sent" ? "#dcfce7" : "#ffe4e6", color: log.status === "sent" ? "#15803d" : "#be123c",
                    }}>{String(log.status || "pending").toUpperCase()}</span>
                  </td>
                  <td style={{ padding: "10px 14px", fontFamily: "var(--mono)", fontSize: ".72rem" }}>{log.month_key}</td>
                  <td style={{ padding: "10px 14px", color: "var(--muted)" }}>{log.sent_at ? new Date(log.sent_at).toLocaleString() : "—"}</td>
                  <td style={{ padding: "10px 14px", color: "#e11d48", fontSize: ".72rem" }}>{log.error_message || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
