/**
 * src/pages/chat/ReportModal.jsx
 *
 * Report a seller from within a chat thread.
 * Steps: pick reason → add details → success
 */
import { useState, useCallback, memo } from "react";
import { Icon }   from "./icons";
import axios      from "axios";
import { authH }  from "./constants";

/* ═══════════════════════════════════════════════════════════════
   ENV + API
═══════════════════════════════════════════════════════════════ */
const API = `${import.meta.env.VITE_API_BASE_URL}/api`;

/* ═══════════════════════════════════════════════════════════════
   CONSTANTS
═══════════════════════════════════════════════════════════════ */
const REASONS = [
  { id: "scam",                  label: "Scam / Fraud",          desc: "Fake products, payment fraud, or deceptive listing",    icon: "💸" },
  { id: "fake_payment",          label: "Fake Payment Proof",    desc: "Sent false payment screenshot or receipt",              icon: "🧾" },
  { id: "harassment",            label: "Harassment",            desc: "Abusive, threatening, or offensive messages",           icon: "🚨" },
  { id: "threats",               label: "Threats",               desc: "Physical threats or intimidation",                      icon: "⚠️" },
  { id: "spam",                  label: "Spam",                  desc: "Unsolicited messages or irrelevant content",            icon: "🗑️" },
  { id: "inappropriate_content", label: "Inappropriate Content", desc: "Offensive images or illegal material",                  icon: "🔞" },
  { id: "other",                 label: "Other",                 desc: "Something else not listed above",                       icon: "📋" },
];

/** Placeholder text per reason */
const PLACEHOLDERS = {
  scam:       "e.g. They sent a fake payment screenshot and disappeared…",
  harassment: "e.g. They sent threatening messages after I declined…",
  default:    "Describe what happened in detail…",
};
const getPlaceholder = (reasonId) =>
  PLACEHOLDERS[reasonId] ?? PLACEHOLDERS.default;

/** Checklist shown under the reason, so reports carry useful facts */
const REASON_TIPS = {
  scam:            ["The amount and date", "What was promised and what you received"],
  fake_payment:    ["The amount and date on the receipt", "Whether the money reached your account"],
  harassment:      ["What was said and when", "Whether it happened more than once"],
  threats:         ["What was threatened and when", "Any place or person mentioned"],
  spam:            ["What the unwanted messages said", "How often they arrived"],
  inappropriate_content: ["What the content showed", "Where and when you saw it"],
  other:           ["What happened, in a few sentences"],
};

/** Serious reasons need enough detail for the review team to act */
const MIN_DETAILS = { scam: 20, fake_payment: 20, harassment: 20, threats: 20 };
const EVIDENCE_COUNT = 10;

/* ═══════════════════════════════════════════════════════════════
   COMPONENT
═══════════════════════════════════════════════════════════════ */
function ReportModal({ threadId, userId, otherUserId, otherUserName, onClose, onSuccess }) {
  const [step,        setStep]        = useState("pick");  // pick | details | done
  const [reason,      setReason]      = useState(null);
  const [details,     setDetails]     = useState("");
  const [includeChat, setIncludeChat] = useState(true);
  const [alsoBlock,   setAlsoBlock]   = useState(false);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState("");
  const [blockNote,   setBlockNote]   = useState("");

  const selectedReason = REASONS.find((r) => r.id === reason);
  const minLen   = MIN_DETAILS[reason] ?? 0;
  const detailsLen = details.trim().length;
  const tips     = REASON_TIPS[reason] ?? REASON_TIPS.other;

  // ── Handlers ──────────────────────────────────────────────
  const handleReasonSelect = useCallback((id) => {
    setReason(id);
    setStep("details");
  }, []);

  const handleBack = useCallback(() => {
    setStep("pick");
    setError("");
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!reason || loading) return;

    if (detailsLen < minLen) {
      setError(`Please add at least ${minLen} characters so the review team has enough context.`);
      return;
    }

    setLoading(true);
    setError("");

    try {
      await axios.post(
        `${API}/conversations/${threadId}/report`,
        { reason, details: details.trim(), userId, includeEvidence: includeChat },
        { headers: authH() }
      );

      // Optional block — the report is already filed, so a failure here is non-fatal
      if (alsoBlock && otherUserId) {
        try {
          await axios.post(
            `${API}/settings/blocked-users`,
            { user_id: otherUserId },
            { headers: authH() }
          );
          setBlockNote(`${otherUserName || "This seller"} is blocked too.`);
        } catch {
          setBlockNote("The report was sent, but blocking failed. Try again from the chat menu.");
        }
      }

      setStep("done");
    } catch (err) {
      if (err.response?.status === 409) {
        setError("You already have a report under review for this chat.");
      } else {
        setError(
          err.response?.data?.message ||
          "Failed to submit report. Please try again."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [reason, details, detailsLen, minLen, threadId, userId, includeChat, alsoBlock,
      otherUserId, otherUserName, loading]);

  const handleDone = useCallback(() => {
    onSuccess?.();
    onClose();
  }, [onSuccess, onClose]);

  // ── Render ────────────────────────────────────────────────
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-sheet report-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-handle" />

        {/* ══════════════════════════════════════════════
            STEP 1 — Pick Reason
        ══════════════════════════════════════════════ */}
        {step === "pick" && (
          <>
            <div className="report-header">
              <div className="report-header-icon">🚩</div>
              <div>
                <div className="report-title">Report Seller</div>
                <div className="report-subtitle">
                  What's the issue with{" "}
                  <strong>{otherUserName}</strong>?
                </div>
              </div>
              <button className="modal-close" onClick={onClose} aria-label="Close">
                {Icon.close}
              </button>
            </div>

            <div className="report-reasons">
              {REASONS.map((r) => (
                <button
                  key={r.id}
                  className="report-reason-btn"
                  onClick={() => handleReasonSelect(r.id)}
                >
                  <span className="report-reason-icon">{r.icon}</span>
                  <div className="report-reason-text">
                    <div className="report-reason-label">{r.label}</div>
                    <div className="report-reason-desc">{r.desc}</div>
                  </div>
                  <span className="report-reason-arrow">›</span>
                </button>
              ))}
            </div>

            <p className="report-note">
              Reports are reviewed within 24–48 hours.
              False reports may result in account action.
            </p>
          </>
        )}

        {/* ══════════════════════════════════════════════
            STEP 2 — Add Details
        ══════════════════════════════════════════════ */}
        {step === "details" && (
          <>
            <div className="report-header">
              <button className="report-back-btn" onClick={handleBack} aria-label="Back">
                {Icon.back}
              </button>
              <div>
                <div className="report-title">Add Details</div>
                <div className="report-subtitle">
                  {selectedReason?.icon} {selectedReason?.label}
                </div>
              </div>
              <button className="modal-close" onClick={onClose} aria-label="Close">
                {Icon.close}
              </button>
            </div>

            {/* Selected reason card */}
            <div className="report-selected-card">
              <span className="report-selected-icon">
                {selectedReason?.icon}
              </span>
              <div>
                <div className="report-selected-label">
                  {selectedReason?.label}
                </div>
                <div className="report-selected-desc">
                  {selectedReason?.desc}
                </div>
              </div>
            </div>

            {/* What to include */}
            <ul className="report-tips">
              {tips.map((t) => <li key={t}>{t}</li>)}
            </ul>

            <div className="modal-field">
              <label className="modal-label">
                Additional details{" "}
                {minLen
                  ? <span className="report-required">(at least {minLen} characters)</span>
                  : <span className="modal-optional">(optional)</span>}
              </label>
              <textarea
                className="modal-textarea report-textarea"
                rows={4}
                maxLength={1000}
                placeholder={getPlaceholder(reason)}
                value={details}
                onChange={(e) => { setDetails(e.target.value); setError(""); }}
                autoFocus
              />
              <div className="report-char-count">
                {minLen > 0 && detailsLen < minLen
                  ? `${minLen - detailsLen} more to go · `
                  : ""}
                {details.length} / 1000
              </div>
            </div>

            {/* Options */}
            <label className="report-check">
              <input
                type="checkbox"
                checked={includeChat}
                onChange={(e) => setIncludeChat(e.target.checked)}
              />
              <span>
                Include the last {EVIDENCE_COUNT} chat messages as evidence
              </span>
            </label>

            {otherUserId && (
              <label className="report-check">
                <input
                  type="checkbox"
                  checked={alsoBlock}
                  onChange={(e) => setAlsoBlock(e.target.checked)}
                />
                <span>Also block {otherUserName || "this seller"}</span>
              </label>
            )}

            {/* Error */}
            {error && (
              <div className="report-error">
                {Icon.warn} {error}
              </div>
            )}

            <div className="report-warning-box">
              <span>⚠️</span>
              <div>
                <strong>This conversation will be preserved</strong> for
                review. Our team will investigate and take action within
                24–48 hours.
              </div>
            </div>

            <div className="modal-actions">
              <button className="modal-cancel" onClick={handleBack}>
                Back
              </button>
              <button
                className="report-submit-btn"
                onClick={handleSubmit}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="mini-spinner" />
                    Submitting…
                  </>
                ) : (
                  "Submit Report"
                )}
              </button>
            </div>
          </>
        )}

        {/* ══════════════════════════════════════════════
            STEP 3 — Success (stays until the user closes it)
        ══════════════════════════════════════════════ */}
        {step === "done" && (
          <div className="report-success">
            <div className="report-success-icon">✅</div>
            <div className="report-success-title">Report Submitted</div>
            <div className="report-success-body">
              Thank you for keeping Loemart safe.
              Our team will review this conversation within{" "}
              <strong>24–48 hours</strong>.
            </div>
            {blockNote && <div className="report-success-note">{blockNote}</div>}
            <div className="report-success-note">
              You'll receive a notification when the review is complete.
            </div>
            <div className="modal-actions">
              <button className="report-submit-btn" onClick={handleDone}>
                Done
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

export default memo(ReportModal);
