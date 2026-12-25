/**
 * services/emailDelivery.js
 *
 * One robust transactional-email sender shared by the order notification
 * services (shipped / delivered / received / failed).
 *
 *   deliverEmail({ to, subject, html, text, tag })
 *     → { to, ok: true,  id }                 // accepted by Resend
 *     → { to, ok: false, error, skipped? }    // never throws
 *
 * Features:
 *   • validates recipient
 *   • retries transient failures (network, 429, 5xx) with back-off
 *   • per-attempt timeout so a hung request cannot stall a route
 *   • never throws — callers always get a result they can surface to the UI
 *
 * Helpers:
 *   withTimeout(promise, ms, fallback)  — bound how long a route waits
 *   summarizeEmails(result)             — human sentence for toasts/logs
 */

const FROM = process.env.EMAIL_FROM || "Loemart <no-reply@loemart.com>";

const MAX_ATTEMPTS   = 3;
const ATTEMPT_MS     = 15_000;
const BACKOFF_MS     = [0, 800, 2_000];
const EMAIL_RE       = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let _resend = null;
async function getResend() {
  if (_resend) return _resend;
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  const { Resend } = await import("resend");
  _resend = new Resend(key);
  return _resend;
}

function isTransient(err) {
  const msg  = String(err?.message ?? err ?? "").toLowerCase();
  const code = err?.statusCode ?? err?.status;
  if (code === 429 || (code >= 500 && code < 600)) return true;
  return /timeout|timed out|econnreset|enotfound|eai_again|socket hang up|network|fetch failed|rate limit/.test(msg);
}

function timeout(ms, label) {
  return new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
  );
}

export async function deliverEmail({ to, subject, html, text, tag = "email" }) {
  const recipient = typeof to === "string" ? to.trim() : "";

  if (!recipient) {
    return { to: null, ok: false, skipped: true, error: "no recipient email on file" };
  }
  if (!EMAIL_RE.test(recipient)) {
    return { to: recipient, ok: false, skipped: true, error: `invalid email address "${recipient}"` };
  }

  const client = await getResend().catch((err) => {
    console.error(`[emailDelivery] Resend init failed:`, err.message);
    return null;
  });
  if (!client) {
    const error = process.env.RESEND_API_KEY
      ? "email provider could not be initialised"
      : "RESEND_API_KEY is not set on the server";
    console.warn(`[emailDelivery] ${tag} → ${recipient} skipped: ${error}`);
    return { to: recipient, ok: false, error };
  }

  const plainText = text ?? String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  let lastError = "unknown error";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (BACKOFF_MS[attempt - 1]) {
      await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt - 1]));
    }

    try {
      const { data, error } = await Promise.race([
        client.emails.send({ from: FROM, to: recipient, subject, html, text: plainText }),
        timeout(ATTEMPT_MS, `${tag} send`),
      ]);

      if (error) {
        lastError = error.message || JSON.stringify(error);
        const transient = isTransient(error);
        console.warn(`[emailDelivery] ${tag} → ${recipient} attempt ${attempt} rejected: ${lastError}`);
        if (!transient) break;        // bad address / domain not verified → no point retrying
        continue;
      }

      console.log(`[emailDelivery] ✅ ${tag} → ${recipient} | id=${data?.id ?? "?"} | attempt ${attempt}`);
      return { to: recipient, ok: true, id: data?.id ?? null };

    } catch (err) {
      lastError = err.message;
      console.warn(`[emailDelivery] ${tag} → ${recipient} attempt ${attempt} failed: ${lastError}`);
      if (!isTransient(err)) break;
    }
  }

  console.error(`[emailDelivery] ❌ ${tag} → ${recipient} gave up: ${lastError}`);
  return { to: recipient, ok: false, error: lastError };
}

/* ── Bound how long a route waits for notifications ─────────── */
export function withTimeout(promise, ms, fallback) {
  let timer;
  const guard = new Promise((resolve) => {
    timer = setTimeout(() => resolve(typeof fallback === "function" ? fallback() : fallback), ms);
  });
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    guard,
  ]);
}

/* ── Human summary for toasts / API messages ────────────────── */
/**
 * @param {object} result  { emails: { buyer?: r, seller?: r, dispatch?: r }, error? }
 * @returns {string}  e.g. "Email sent to buyer (a@x.com) and seller (b@y.com)"
 */
export function summarizeEmails(result) {
  if (!result)        return "Email status unknown";
  if (result.pending) return "Emails are still sending in the background";
  if (result.error && !result.emails) return `Emails not sent: ${result.error}`;

  const entries = Object.entries(result.emails ?? {}).filter(([, r]) => r);
  if (!entries.length) return "No email recipients found for this order";

  const sent   = entries.filter(([, r]) => r.ok);
  const failed = entries.filter(([, r]) => !r.ok && !r.skipped);
  const skipped= entries.filter(([, r]) => r.skipped);

  const fmt = ([who, r]) => `${who}${r.to ? ` (${r.to})` : ""}`;
  const parts = [];
  if (sent.length)   parts.push(`Email sent to ${sent.map(fmt).join(" and ")}`);
  if (failed.length) parts.push(`email to ${failed.map(fmt).join(", ")} FAILED: ${failed[0][1].error}`);
  if (skipped.length)parts.push(`${skipped.map(([w]) => w).join(", ")} skipped (${skipped[0][1].error})`);
  return parts.join("; ");
}
