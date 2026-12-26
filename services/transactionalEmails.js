// ════════════════════════════════════════════════════════════
// FILE: services/transactionalEmails.js
// ════════════════════════════════════════════════════════════
//
// Transactional emails for events that previously only wrote an
// in-app notification (or nothing at all).
//
// Every sender here:
//   • is safe to call fire-and-forget (never throws, logs on failure)
//   • looks up names / emails itself when given only ids
//   • returns the Resend result or null
//
// Groups:
//   Billing   — promotion paid, subscription active / cancelled /
//               auto-renew / admin changes, withdrawal settled
//   Security  — password changed, email changed, new device login,
//               account deletion scheduled / restored
//   Listings  — listing published / renewed / restored
//   Social    — chat message & offer digest, offer decision,
//               new review, new follower, referral, spin prize,
//               leaderboard prize paid
//   Market    — low stock, dispute opened (seller)
// ════════════════════════════════════════════════════════════

import { pool } from "../config/db.js";
import { tpl }  from "./notificationService.js";

const {
  sendEmail, layout, h1, h2, p, small, btn, infoRow, alertBox,
  amountBox, esc, fmtAmount, BRAND, APP_URL, SUPPORT,
} = tpl;

const TAG = "[transactionalEmails]";

/* ─────────────────────────────────────────────────────────────
   Helpers
───────────────────────────────────────────────────────────── */
const fmtDate = (d) => {
  if (!d) return "";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
};

const fmtDateTime = (d = new Date()) =>
  new Date(d).toLocaleString("en-NG", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos",
  }) + " (WAT)";

const safe = async (label, fn) => {
  try { return await fn(); }
  catch (err) { console.warn(`${TAG} ${label} failed:`, err.message); return null; }
};

/* Look up a user's name + email. Tries public.users then market.users. */
async function getUser(userId, prefer = "public") {
  if (!userId) return null;
  const order = prefer === "market"
    ? ["market.users", "public.users"]
    : ["public.users", "market.users"];
  for (const table of order) {
    try {
      const { rows: [u] } = await pool.query(
        `SELECT id, name, email, COALESCE(store_name, NULL) AS store_name FROM ${table} WHERE id = $1`,
        [userId]
      );
      if (u) return u;
    } catch {
      /* table / column may not exist in this schema — try the other */
      try {
        const { rows: [u] } = await pool.query(
          `SELECT id, name, email FROM ${table} WHERE id = $1`, [userId]
        );
        if (u) return u;
      } catch { /* ignore */ }
    }
  }
  return null;
}

async function getProductTitle(productId, table = "public.products") {
  if (!productId) return null;
  const col = table === "market.products" ? "name" : "title";
  try {
    const { rows: [r] } = await pool.query(
      `SELECT ${col} AS title FROM ${table} WHERE id = $1`, [productId]
    );
    return r?.title ?? null;
  } catch { return null; }
}

const send = (label, opts) => safe(label, () => sendEmail(opts));

/* ═════════════════════════════════════════════════════════════
   BILLING
═════════════════════════════════════════════════════════════ */

/**
 * Seller paid for (or was granted) a listing promotion.
 */
export async function sendPromotionActiveEmail({
  sellerId, to, name, productId, productTitle, planName, amount,
  activeUntil, needsVerification = false, reference,
}) {
  return safe("promotionActive", async () => {
    const user  = (!to || !name) ? await getUser(sellerId) : null;
    const email = to   ?? user?.email;
    const who   = name ?? user?.name;
    if (!email) return null;
    const title = productTitle ?? (await getProductTitle(productId)) ?? "your listing";
    const paid  = Number(amount) > 0;

    return sendEmail({
      to: email,
      subject: paid
        ? `Receipt: ${planName} promotion for "${title}"`
        : `Promotion active: "${title}"`,
      html: layout({
        title: "Promotion Active",
        preheader: `"${title}" is now promoted with the ${planName} plan.`,
        body: `
          ${h1("Your listing is now promoted 🚀")}
          ${p(`Hi ${esc(who || "there")},`)}
          ${p(`<strong>${esc(title)}</strong> is now boosted with the <strong>${esc(planName)}</strong> plan and will appear higher in search and on the homepage.`)}
          ${paid ? amountBox(amount, "Amount paid", "success") : ""}
          ${infoRow("Plan", esc(planName))}
          ${activeUntil ? infoRow("Promoted until", fmtDate(activeUntil)) : ""}
          ${reference ? infoRow("Reference", esc(reference)) : ""}
          ${needsVerification
            ? alertBox("warning", "Your identity is not verified yet, so this promotion runs for a limited period. Verify your identity to make it permanent.")
            : ""}
          ${btn(needsVerification ? `${APP_URL}/verification` : `${APP_URL}/dashboard`, needsVerification ? "Verify My Identity" : "View My Listings")}
          ${paid ? small(`This email is your payment receipt. Keep it for your records.`) : ""}
        `,
      }),
      text: [
        `Hi ${who || "there"},`,
        `"${title}" is now promoted with the ${planName} plan.`,
        paid ? `Amount paid: ${fmtAmount(amount)}` : "",
        activeUntil ? `Promoted until: ${fmtDate(activeUntil)}` : "",
        reference ? `Reference: ${reference}` : "",
      ].filter(Boolean).join("\n"),
    });
  });
}

/**
 * Subscription activated / renewed (user payment or admin grant).
 */
export async function sendSubscriptionActiveEmail({
  userId, to, name, planName, billingCycle, amount, expiresAt, reference,
  grantedByAdmin = false, listingsLifted = 0,
}) {
  return safe("subscriptionActive", async () => {
    const user  = (!to || !name) ? await getUser(userId) : null;
    const email = to   ?? user?.email;
    const who   = name ?? user?.name;
    if (!email) return null;
    const paid = Number(amount) > 0;

    return sendEmail({
      to: email,
      subject: `${planName} subscription active${expiresAt ? ` until ${fmtDate(expiresAt)}` : ""}`,
      html: layout({
        title: "Subscription Active",
        preheader: `Your ${planName} plan is now active.`,
        body: `
          ${h1(`Welcome to ${esc(planName)} 🎉`)}
          ${p(`Hi ${esc(who || "there")},`)}
          ${p(grantedByAdmin
            ? `Our team has activated the <strong>${esc(planName)}</strong> plan on your account.`
            : `Your payment was successful and the <strong>${esc(planName)}</strong> plan is now active on your account.`)}
          ${paid ? amountBox(amount, "Amount paid", "success") : ""}
          ${infoRow("Plan", esc(planName))}
          ${billingCycle ? infoRow("Billing cycle", esc(billingCycle)) : ""}
          ${expiresAt ? infoRow(grantedByAdmin ? "Valid until" : "Renews / expires", fmtDate(expiresAt)) : ""}
          ${reference ? infoRow("Reference", esc(reference)) : ""}
          ${Number(listingsLifted) > 0
            ? alertBox("success", `${listingsLifted} of your limited listings ${listingsLifted === 1 ? "has" : "have"} been made permanent.`)
            : ""}
          ${btn(`${APP_URL}/dashboard`, "Open Dashboard")}
          ${paid ? small("This email is your payment receipt.") : ""}
        `,
      }),
      text: [
        `Hi ${who || "there"},`,
        `Your ${planName} subscription is now active.`,
        paid ? `Amount paid: ${fmtAmount(amount)}` : "",
        expiresAt ? `Valid until: ${fmtDate(expiresAt)}` : "",
        reference ? `Reference: ${reference}` : "",
      ].filter(Boolean).join("\n"),
    });
  });
}

/**
 * Subscription status change: cancelled, auto-renew on/off, extended,
 * suspended, reactivated, refunded.
 */
export async function sendSubscriptionChangeEmail({
  userId, to, name, change, planName, expiresAt, reason, amount, byAdmin = false,
}) {
  return safe(`subscription:${change}`, async () => {
    const user  = (!to || !name) ? await getUser(userId) : null;
    const email = to   ?? user?.email;
    const who   = name ?? user?.name;
    if (!email) return null;
    const plan = esc(planName || "subscription");
    const until = expiresAt ? fmtDate(expiresAt) : null;

    const COPY = {
      cancelled:      { title: "Subscription Cancelled",      tone: "warning", text: `Auto-renewal for your <strong>${plan}</strong> plan has been turned off${byAdmin ? " by our team" : ""}. You keep full access${until ? ` until <strong>${until}</strong>` : " until the end of your current period"}, after which your account returns to the free plan.` },
      auto_renew_off: { title: "Auto-renew Turned Off",       tone: "warning", text: `Auto-renew is now <strong>off</strong> for your <strong>${plan}</strong> plan. Your plan will not be charged again and will end${until ? ` on <strong>${until}</strong>` : " at the end of the current period"}.` },
      auto_renew_on:  { title: "Auto-renew Turned On",        tone: "success", text: `Auto-renew is now <strong>on</strong> for your <strong>${plan}</strong> plan. It will renew automatically${until ? ` on <strong>${until}</strong>` : ""} so your listings never pause.` },
      extended:       { title: "Subscription Extended",       tone: "success", text: `Good news — your <strong>${plan}</strong> plan has been extended${until ? ` and now runs until <strong>${until}</strong>` : ""}.` },
      suspended:      { title: "Subscription Suspended",      tone: "error",   text: `Your <strong>${plan}</strong> plan has been suspended by our team. Premium features are paused until this is resolved.` },
      reactivated:    { title: "Subscription Reactivated",    tone: "success", text: `Your <strong>${plan}</strong> plan has been reactivated${until ? ` and is valid until <strong>${until}</strong>` : ""}.` },
      refunded:       { title: "Subscription Payment Refunded", tone: "info",  text: `A refund${amount ? ` of <strong>${fmtAmount(amount)}</strong>` : ""} has been issued for your <strong>${plan}</strong> payment. Depending on your bank it can take 3–10 business days to appear.` },
      plan_changed:   { title: "Plan Changed",                tone: "info",    text: `Your subscription has been changed to the <strong>${plan}</strong> plan${until ? ` (valid until <strong>${until}</strong>)` : ""}.` },
      renewal_reminder: { title: "Your subscription is ending soon", tone: "warning", text: `Your <strong>${plan}</strong> plan ${until ? `ends on <strong>${until}</strong>` : "is ending soon"}. Renew now so your listings stay live and your premium features don't pause.` },
    };
    const c = COPY[change] ?? { title: "Subscription Updated", tone: "info", text: `Your <strong>${plan}</strong> subscription was updated.` };

    return sendEmail({
      to: email,
      subject: `${c.title} — ${planName || BRAND}`,
      html: layout({
        title: c.title,
        body: `
          ${h1(c.title)}
          ${p(`Hi ${esc(who || "there")},`)}
          ${p(c.text)}
          ${reason ? alertBox(c.tone, `<strong>Reason:</strong> ${esc(reason)}`) : ""}
          ${change === "cancelled" || change === "auto_renew_off"
            ? p(`Changed your mind? You can turn auto-renew back on any time from your subscription settings.`)
            : ""}
          ${btn(`${APP_URL}/seller/subscription`, "Manage Subscription")}
          ${small(`Didn't make this change? Contact <a href="mailto:${SUPPORT}">${SUPPORT}</a> right away.`)}
        `,
      }),
      text: [
        `Hi ${who || "there"},`,
        `${c.title}: ${planName || "your subscription"}.`,
        until ? `Valid until: ${until}` : "",
        reason ? `Reason: ${reason}` : "",
      ].filter(Boolean).join("\n"),
    });
  });
}

/**
 * Withdrawal finally settled by the bank (Flutterwave webhook).
 * Looks up the vendor's store + owner email from the withdrawal id.
 */
export async function sendWithdrawalSettledEmail({ withdrawalId, status, reason }) {
  return safe("withdrawalSettled", async () => {
    const { rows: [wd] } = await pool.query(
      `SELECT wr.amount, wr.net_amount, wr.fee, wr.tx_ref, wr.bank_name, wr.account_number,
              v.store_name, mu.email AS seller_email
       FROM   market.vendor_withdrawal_requests wr
       JOIN   market.vendors v  ON v.id  = wr.vendor_id
       JOIN   market.users   mu ON mu.id = v.user_id
       WHERE  wr.id = $1`,
      [withdrawalId]
    );
    if (!wd?.seller_email) return null;
    const ok = status === "success";

    return sendEmail({
      to: wd.seller_email,
      subject: ok
        ? `₦ Payout sent — ${fmtAmount(wd.net_amount ?? wd.amount)} is on its way to your bank`
        : `Payout failed — ${fmtAmount(wd.amount)} returned to your wallet`,
      html: layout({
        title: ok ? "Payout Sent" : "Payout Failed",
        body: `
          ${h1(ok ? "Your payout has been sent 💸" : "Your payout could not be completed")}
          ${p(`Hi ${esc(wd.store_name || "there")},`)}
          ${p(ok
            ? `Your bank has confirmed the transfer. The money should already be in your account or arrive within a few minutes.`
            : `The bank rejected the transfer. The full amount has been returned to your available wallet balance so you can try again.`)}
          ${amountBox(ok ? (wd.net_amount ?? wd.amount) : wd.amount, ok ? "Amount sent" : "Amount returned", ok ? "success" : "danger")}
          ${wd.fee && Number(wd.fee) > 0 && ok ? infoRow("Fee", fmtAmount(wd.fee)) : ""}
          ${wd.bank_name ? infoRow("Bank", esc(wd.bank_name)) : ""}
          ${wd.account_number ? infoRow("Account", `••••${String(wd.account_number).slice(-4)}`) : ""}
          ${wd.tx_ref ? infoRow("Reference", esc(wd.tx_ref)) : ""}
          ${!ok && reason ? alertBox("error", `<strong>Bank message:</strong> ${esc(reason)}`) : ""}
          ${!ok ? alertBox("info", "Please double-check your bank name and account number in Payout Settings before trying again.") : ""}
          ${btn(`${APP_URL}/seller/dashboard/payouts`, "View Wallet")}
        `,
      }),
      text: [
        `Hi ${wd.store_name || "there"},`,
        ok ? `Payout of ${fmtAmount(wd.net_amount ?? wd.amount)} sent to your bank.` : `Payout of ${fmtAmount(wd.amount)} failed and was returned to your wallet.`,
        reason && !ok ? `Bank message: ${reason}` : "",
        wd.tx_ref ? `Reference: ${wd.tx_ref}` : "",
      ].filter(Boolean).join("\n"),
    });
  });
}

/* ═════════════════════════════════════════════════════════════
   SECURITY
═════════════════════════════════════════════════════════════ */

export async function sendPasswordChangedAlert({ userId, to, name, ip, device, via = "settings" }) {
  return safe("passwordChanged", async () => {
    const user  = (!to || !name) ? await getUser(userId, via === "seller" ? "market" : "public") : null;
    const email = to   ?? user?.email;
    const who   = name ?? user?.name;
    if (!email) return null;

    return sendEmail({
      to: email,
      subject: `Your ${BRAND} password was changed`,
      html: layout({
        title: "Password Changed",
        body: `
          ${h1("Your password was changed")}
          ${p(`Hi ${esc(who || "there")},`)}
          ${p(via === "reset"
            ? `Your ${BRAND} password was just reset using a reset code sent to this email address.`
            : `Your ${BRAND} password was just changed from your account settings. All other devices have been signed out.`)}
          ${infoRow("When", fmtDateTime())}
          ${ip ? infoRow("IP address", esc(ip)) : ""}
          ${device ? infoRow("Device", esc(device)) : ""}
          ${alertBox("warning", `<strong>Wasn't you?</strong> Reset your password immediately and contact <a href="mailto:${SUPPORT}">${SUPPORT}</a>.`)}
          ${btn(`${APP_URL}/forgot-password`, "Secure My Account")}
        `,
      }),
      text: `Hi ${who || "there"},\nYour ${BRAND} password was changed on ${fmtDateTime()}${ip ? ` from IP ${ip}` : ""}.\nIf this wasn't you, reset your password immediately and contact ${SUPPORT}.`,
    });
  });
}

/**
 * Email address changed. Emails BOTH the old address (security alert)
 * and the new one (confirmation / verify prompt).
 */
export async function sendEmailChangedAlerts({ name, oldEmail, newEmail, ip }) {
  return safe("emailChanged", async () => {
    const who = esc(name || "there");
    const jobs = [];

    if (oldEmail) {
      jobs.push(sendEmail({
        to: oldEmail,
        subject: `Your ${BRAND} email address was changed`,
        html: layout({
          title: "Email Address Changed",
          body: `
            ${h1("Your email address was changed")}
            ${p(`Hi ${who},`)}
            ${p(`The email on your ${BRAND} account was changed from <strong>${esc(oldEmail)}</strong> to <strong>${esc(newEmail)}</strong>.`)}
            ${infoRow("When", fmtDateTime())}
            ${ip ? infoRow("IP address", esc(ip)) : ""}
            ${alertBox("warning", `<strong>Wasn't you?</strong> Contact <a href="mailto:${SUPPORT}">${SUPPORT}</a> immediately so we can secure your account. This address will no longer receive account emails.`)}
          `,
        }),
        text: `Hi ${name || "there"},\nThe email on your ${BRAND} account was changed from ${oldEmail} to ${newEmail} on ${fmtDateTime()}.\nIf this wasn't you, contact ${SUPPORT} immediately.`,
      }));
    }

    if (newEmail) {
      jobs.push(sendEmail({
        to: newEmail,
        subject: `Confirm your new ${BRAND} email address`,
        html: layout({
          title: "New Email Address",
          body: `
            ${h1("This is now your login email")}
            ${p(`Hi ${who},`)}
            ${p(`<strong>${esc(newEmail)}</strong> is now the email address on your ${BRAND} account. Please verify it to keep receiving order updates and security alerts.`)}
            ${btn(`${APP_URL}/settings`, "Verify Email Address")}
          `,
        }),
        text: `Hi ${name || "there"},\n${newEmail} is now the email on your ${BRAND} account. Please verify it from Settings.`,
      }));
    }

    const results = await Promise.allSettled(jobs);
    return results.map((r) => (r.status === "fulfilled" ? r.value : null));
  });
}

/**
 * Login from a device we have not seen for this user before.
 * Uses user_sessions (device_name + device_type + ip prefix).
 * Users with NO recorded sessions are treated as "known" so existing
 * users are not spammed on the first login after this ships.
 */
export async function maybeSendNewDeviceLoginEmail({ userId, to, name, req }) {
  return safe("newDeviceLogin", async () => {
    if (!userId || !req) return null;
    const ua  = req.headers?.["user-agent"] ?? "";
    const ip  = (req.headers?.["x-forwarded-for"]?.split(",")[0] ?? req.ip ?? "").trim();
    const device = describeDevice(ua);

    let rows = [];
    try {
      ({ rows } = await pool.query(
        `SELECT device_name, device_type, ip_address
         FROM user_sessions
         WHERE user_id = $1
         ORDER BY last_active DESC
         LIMIT 50`,
        [userId]
      ));
    } catch { return null; /* no sessions table */ }

    if (!rows.length) return null;                       // first recorded session → don't alert
    const known = rows.some((s) =>
      (s.device_name && s.device_name === device.name && s.device_type === device.type) ||
      (s.ip_address && ip && s.ip_address === ip)
    );
    if (known) return null;

    const user  = (!to || !name) ? await getUser(userId) : null;
    const email = to   ?? user?.email;
    const who   = name ?? user?.name;
    if (!email) return null;

    return sendEmail({
      to: email,
      subject: `New sign-in to your ${BRAND} account`,
      html: layout({
        title: "New Sign-in",
        body: `
          ${h1("New sign-in detected")}
          ${p(`Hi ${esc(who || "there")},`)}
          ${p(`Your ${BRAND} account was just signed in to from a device we haven't seen before.`)}
          ${infoRow("Device", esc(device.label))}
          ${ip ? infoRow("IP address", esc(ip)) : ""}
          ${infoRow("When", fmtDateTime())}
          ${alertBox("warning", `<strong>Wasn't you?</strong> Change your password now and sign out of all devices from Settings → Sessions.`)}
          ${btn(`${APP_URL}/settings`, "Review Account Activity")}
        `,
      }),
      text: `Hi ${who || "there"},\nNew sign-in to your ${BRAND} account from ${device.label}${ip ? ` (IP ${ip})` : ""} on ${fmtDateTime()}.\nIf this wasn't you, change your password now.`,
    });
  });
}

function describeDevice(ua = "") {
  const s = String(ua);
  const type =
    /iPad|Tablet/i.test(s) ? "tablet" :
    /Mobi|Android|iPhone/i.test(s) ? "mobile" : "desktop";
  const os =
    /iPhone|iPad/i.test(s) ? "iOS" :
    /Android/i.test(s) ? "Android" :
    /Windows/i.test(s) ? "Windows" :
    /Mac OS/i.test(s) ? "macOS" :
    /Linux/i.test(s) ? "Linux" : "Unknown OS";
  const browser =
    /Edg\//i.test(s) ? "Edge" :
    /OPR\/|Opera/i.test(s) ? "Opera" :
    /Chrome\//i.test(s) ? "Chrome" :
    /Safari\//i.test(s) ? "Safari" :
    /Firefox\//i.test(s) ? "Firefox" : "Browser";
  const name = `${browser} on ${os}`;
  return { type, name, label: `${name} (${type})` };
}

export async function sendAccountDeletionScheduledEmail({ to, name, scheduledAt, graceDays }) {
  if (!to) return null;
  return send("deletionScheduled", {
    to,
    subject: `Your ${BRAND} account will be deleted on ${fmtDate(scheduledAt)}`,
    html: layout({
      title: "Account Deletion Scheduled",
      body: `
        ${h1("We're sorry to see you go")}
        ${p(`Hi ${esc(name || "there")},`)}
        ${p(`You asked us to delete your ${BRAND} account. Your listings are now hidden and your account is scheduled for permanent deletion.`)}
        ${infoRow("Deletion date", fmtDate(scheduledAt))}
        ${infoRow("Grace period", `${graceDays} days`)}
        ${alertBox("info", `<strong>Changed your mind?</strong> Simply sign in before ${fmtDate(scheduledAt)} and choose <em>Restore account</em>. Everything will be exactly as you left it.`)}
        ${btn(`${APP_URL}/auth`, "Restore My Account")}
        ${small(`Didn't request this? Contact <a href="mailto:${SUPPORT}">${SUPPORT}</a> immediately.`)}
      `,
    }),
    text: `Hi ${name || "there"},\nYour ${BRAND} account is scheduled for deletion on ${fmtDate(scheduledAt)} (${graceDays}-day grace period). Sign in before then to restore it.`,
  });
}

export async function sendAccountRestoredEmail({ to, name }) {
  if (!to) return null;
  return send("accountRestored", {
    to,
    subject: `Welcome back to ${BRAND}!`,
    html: layout({
      title: "Account Restored",
      body: `
        ${h1("Your account has been restored 🎉")}
        ${p(`Hi ${esc(name || "there")},`)}
        ${p(`The scheduled deletion has been cancelled and your ${BRAND} account is fully active again. Your listings have been returned to drafts — review and republish the ones you want live.`)}
        ${btn(`${APP_URL}/dashboard`, "Go to Dashboard")}
      `,
    }),
    text: `Hi ${name || "there"},\nYour ${BRAND} account has been restored. Your listings are back in drafts — republish the ones you want live.`,
  });
}

/* ═════════════════════════════════════════════════════════════
   LISTINGS (Loemart classifieds)
═════════════════════════════════════════════════════════════ */

/**
 * event: "published" | "renewed" | "restored" | "trial_published"
 */
export async function sendListingLifecycleEmail({
  sellerId, to, name, productId, title, event, activeUntil, days, renewalsLeft, trialRemaining,
}) {
  return safe(`listing:${event}`, async () => {
    const user  = (!to || !name) ? await getUser(sellerId) : null;
    const email = to   ?? user?.email;
    const who   = name ?? user?.name;
    if (!email) return null;
    const t = esc(title || (await getProductTitle(productId)) || "Your listing");
    const until = activeUntil ? fmtDate(activeUntil) : null;

    const COPY = {
      published:       { subject: `"${title}" is live on ${BRAND}`,                 title: "Your listing is live! 🎉", text: `<strong>${t}</strong> is now live${days ? ` for ${days} days` : ""} and buyers can see it right now.`, cta: ["View Listing", `${APP_URL}/dashboard`] },
      trial_published: { subject: `"${title}" is live — ${trialRemaining ?? 0} trial listing(s) left`, title: "Your trial listing is live", text: `<strong>${t}</strong> is live${days ? ` for ${days} days` : ""}. You have <strong>${trialRemaining ?? 0}</strong> free trial listing(s) remaining — verify your identity to keep posting without limits.`, cta: ["Verify My Identity", `${APP_URL}/verification`] },
      renewed:         { subject: `"${title}" renewed`,                             title: "Listing renewed ✓",       text: `<strong>${t}</strong> has been renewed${days ? ` for ${days} more days` : ""}${until ? ` and now runs until <strong>${until}</strong>` : ""}.`, cta: ["View My Listings", `${APP_URL}/dashboard`] },
      restored:        { subject: `"${title}" restored to drafts`,                  title: "Listing restored",        text: `<strong>${t}</strong> has been restored and saved to your drafts. Publish it again whenever you're ready.`, cta: ["Open Drafts", `${APP_URL}/dashboard`] },
    };
    const c = COPY[event] ?? COPY.published;

    return sendEmail({
      to: email,
      subject: c.subject,
      html: layout({
        title: c.title,
        body: `
          ${h1(c.title)}
          ${p(`Hi ${esc(who || "there")},`)}
          ${p(c.text)}
          ${until && event !== "restored" ? infoRow("Active until", until) : ""}
          ${renewalsLeft === 0
            ? alertBox("warning", "That was your last free renewal for this listing. Subscribe for unlimited renewals.")
            : Number.isInteger(renewalsLeft) && renewalsLeft <= 2
              ? alertBox("info", `${renewalsLeft} renewal${renewalsLeft === 1 ? "" : "s"} left for this listing.`)
              : ""}
          ${event === "published" || event === "renewed"
            ? p(`<strong>Tip:</strong> Promoted listings get up to 5× more views. <a href="${APP_URL}/dashboard">Boost this listing →</a>`)
            : ""}
          ${btn(c.cta[1], c.cta[0])}
        `,
      }),
      text: [
        `Hi ${who || "there"},`,
        c.text.replace(/<[^>]+>/g, ""),
        until ? `Active until: ${until}` : "",
      ].filter(Boolean).join("\n"),
    });
  });
}

/* ═════════════════════════════════════════════════════════════
   SOCIAL / CHAT
═════════════════════════════════════════════════════════════ */

/**
 * New chat message or offer. Digest rules:
 *   • skip if recipient is online (heartbeat within 5 min)
 *   • skip if recipient already has an OLDER unread message in this
 *     thread (they were emailed for that one — don't email per message)
 */
export async function maybeSendChatMessageEmail({ threadId, senderId, messageId, messageType, preview, offer }) {
  return safe("chatMessage", async () => {
    const { rows: [t] } = await pool.query(
      `SELECT t.buyer_id, t.seller_id, t.product_id, p.title AS product_title
       FROM   public.chat_threads t
       LEFT JOIN public.products p ON p.id = t.product_id
       WHERE  t.id = $1`,
      [threadId]
    );
    if (!t) return null;
    const recipientId = t.buyer_id === senderId ? t.seller_id : t.buyer_id;
    if (!recipientId) return null;

    /* recipient online? */
    const { rows: [r] } = await pool.query(
      `SELECT name, email, is_online, last_login FROM public.users WHERE id = $1`,
      [recipientId]
    );
    if (!r?.email) return null;
    if (r.is_online && r.last_login && Date.now() - new Date(r.last_login).getTime() < 5 * 60_000) return null;

    /* already has an older unread message in this thread? */
    const { rows: [u] } = await pool.query(
      `SELECT COUNT(*)::int AS n
       FROM   public.chat_messages m
       LEFT JOIN public.chat_read_receipts rr ON rr.thread_id = m.thread_id AND rr.user_id = $2
       WHERE  m.thread_id = $1
         AND  m.sender_id = $3
         AND  m.id <> $4
         AND  m.deleted = false
         AND  (rr.last_read_at IS NULL OR m.created_at > rr.last_read_at)`,
      [threadId, recipientId, senderId, messageId]
    );
    if ((u?.n ?? 0) > 0) return null;

    const sender = await getUser(senderId);
    const from   = esc(sender?.name || "Someone");
    const about  = t.product_title ? ` about <strong>${esc(t.product_title)}</strong>` : "";
    const isOffer = messageType === "offer" && offer?.amount;
    const link   = `${APP_URL}/messages/${threadId}`;

    return sendEmail({
      to: r.email,
      subject: isOffer
        ? `${sender?.name || "A buyer"} made an offer of ${fmtAmount(offer.amount)}${t.product_title ? ` on "${t.product_title}"` : ""}`
        : `New message from ${sender?.name || "a Loemart user"}${t.product_title ? ` about "${t.product_title}"` : ""}`,
      html: layout({
        title: isOffer ? "New Offer" : "New Message",
        preheader: preview ? String(preview).slice(0, 120) : undefined,
        body: `
          ${h1(isOffer ? "You've received an offer 💬" : "You have a new message 💬")}
          ${p(`Hi ${esc(r.name || "there")},`)}
          ${p(`<strong>${from}</strong> sent you a ${isOffer ? "price offer" : "message"}${about}.`)}
          ${isOffer ? amountBox(offer.amount, "Offer", "orange") : ""}
          ${isOffer && offer.original_price ? infoRow("Listed price", fmtAmount(offer.original_price)) : ""}
          ${preview && !isOffer ? alertBox("info", esc(String(preview).slice(0, 300))) : ""}
          ${isOffer && offer.note ? alertBox("info", `<strong>Note:</strong> ${esc(String(offer.note).slice(0, 300))}`) : ""}
          ${btn(link, isOffer ? "Respond to Offer" : "Reply Now")}
          ${small("Replying quickly makes buyers far more likely to complete the deal. You won't get another email for this conversation until you've read it.")}
        `,
      }),
      text: `Hi ${r.name || "there"},\n${sender?.name || "Someone"} sent you a ${isOffer ? `price offer of ${fmtAmount(offer.amount)}` : "message"}${t.product_title ? ` about "${t.product_title}"` : ""}.\n${preview ? `"${String(preview).slice(0, 300)}"\n` : ""}Reply: ${link}`,
    });
  });
}

/**
 * Offer accepted / declined / countered → notify the person who made it.
 */
export async function sendOfferDecisionEmail({ messageId, actorId, status }) {
  return safe("offerDecision", async () => {
    const { rows: [m] } = await pool.query(
      `SELECT m.sender_id, m.thread_id, m.offer_amount, m.offer_product_title,
              t.product_id, p.title AS product_title
       FROM   public.chat_messages m
       JOIN   public.chat_threads  t ON t.id = m.thread_id
       LEFT JOIN public.products   p ON p.id = t.product_id
       WHERE  m.id = $1`,
      [messageId]
    );
    if (!m || m.sender_id === actorId) return null;
    const offerer = await getUser(m.sender_id);
    const actor   = await getUser(actorId);
    if (!offerer?.email) return null;

    const title = m.product_title || m.offer_product_title || "the item";
    const COPY = {
      accepted:  { h: "Your offer was accepted! 🎉", tone: "success", text: `<strong>${esc(actor?.name || "The seller")}</strong> accepted your offer of <strong>${fmtAmount(m.offer_amount)}</strong> for <strong>${esc(title)}</strong>. Message them now to arrange payment and pickup/delivery.` },
      declined:  { h: "Your offer was declined",     tone: "warning", text: `<strong>${esc(actor?.name || "The seller")}</strong> declined your offer of <strong>${fmtAmount(m.offer_amount)}</strong> for <strong>${esc(title)}</strong>. You can send a new offer or chat to negotiate.` },
      countered: { h: "You've got a counter-offer",   tone: "info",    text: `<strong>${esc(actor?.name || "The seller")}</strong> countered your offer of <strong>${fmtAmount(m.offer_amount)}</strong> for <strong>${esc(title)}</strong>. Open the chat to see their price.` },
    };
    const c = COPY[status] ?? COPY.declined;
    const link = `${APP_URL}/messages/${m.thread_id}`;

    return sendEmail({
      to: offerer.email,
      subject: `${c.h.replace(/[!🎉]/g, "").trim()} — ${title}`,
      html: layout({
        title: c.h,
        body: `
          ${h1(c.h)}
          ${p(`Hi ${esc(offerer.name || "there")},`)}
          ${p(c.text)}
          ${btn(link, "Open Conversation")}
          ${status === "accepted" ? alertBox("warning", "Stay safe: meet in a public place or use Loemart Express delivery, and never pay outside the platform for Market orders.") : ""}
        `,
      }),
      text: `Hi ${offerer.name || "there"},\n${c.text.replace(/<[^>]+>/g, "")}\n${link}`,
    });
  });
}

/**
 * New review on a product → seller.
 * table: "public.products" (Loemart) | "market.products" (Market)
 */
export async function sendNewReviewEmail({ productId, reviewerId, rating, comment, table = "public.products" }) {
  return safe("newReview", async () => {
    const isMarket = table === "market.products";
    const { rows: [pr] } = await pool.query(
      isMarket
        ? `SELECT p.name AS title, p.user_id AS seller_id, u.name AS seller_name, u.email AS seller_email
           FROM market.products p LEFT JOIN market.users u ON u.id = p.user_id WHERE p.id = $1`
        : `SELECT p.title, p.user_id AS seller_id, u.name AS seller_name, u.email AS seller_email
           FROM public.products p LEFT JOIN public.users u ON u.id = p.user_id WHERE p.id = $1`,
      [productId]
    );
    if (!pr?.seller_email || pr.seller_id === reviewerId) return null;
    const reviewer = await getUser(reviewerId, isMarket ? "market" : "public");
    const stars = "★".repeat(Math.max(0, Math.min(5, Number(rating) || 0))) + "☆".repeat(5 - Math.max(0, Math.min(5, Number(rating) || 0)));
    const good  = Number(rating) >= 4;
    const link  = isMarket ? `${APP_URL}/seller/dashboard/products` : `${APP_URL}/dashboard`;

    return sendEmail({
      to: pr.seller_email,
      subject: `${stars} New ${rating}-star review on "${pr.title}"`,
      html: layout({
        title: "New Review",
        body: `
          ${h1(good ? "You got a great review! ⭐" : "You received a new review")}
          ${p(`Hi ${esc(pr.seller_name || "there")},`)}
          ${p(`<strong>${esc(reviewer?.name || "A customer")}</strong> left a <strong>${Number(rating)}-star</strong> review on <strong>${esc(pr.title)}</strong>.`)}
          <div style="font-size:28px;color:#F59E0B;letter-spacing:4px;text-align:center;margin:12px 0;">${stars}</div>
          ${comment ? alertBox(good ? "success" : "warning", `"${esc(String(comment).slice(0, 500))}"`) : ""}
          ${!good ? p("A quick, polite reply often turns an unhappy customer into a loyal one. Consider reaching out to resolve the issue.") : ""}
          ${btn(link, "View Product")}
        `,
      }),
      text: `Hi ${pr.seller_name || "there"},\n${reviewer?.name || "A customer"} left a ${rating}-star review on "${pr.title}".${comment ? `\n"${comment}"` : ""}\n${link}`,
    });
  });
}

export async function sendNewFollowerEmail({ sellerId, followerId }) {
  return safe("newFollower", async () => {
    const [seller, follower] = await Promise.all([getUser(sellerId), getUser(followerId)]);
    if (!seller?.email || !follower) return null;
    const { rows: [c] } = await pool.query(
      "SELECT COUNT(*)::int AS n FROM public.seller_follows WHERE seller_id = $1", [sellerId]
    ).catch(() => ({ rows: [{ n: null }] }));

    return sendEmail({
      to: seller.email,
      subject: `${follower.name || "Someone"} started following your store`,
      html: layout({
        title: "New Follower",
        body: `
          ${h1("You have a new follower 👋")}
          ${p(`Hi ${esc(seller.name || "there")},`)}
          ${p(`<strong>${esc(follower.name || "A Loemart user")}</strong> is now following ${seller.store_name ? `<strong>${esc(seller.store_name)}</strong>` : "your store"}. They'll see your new listings first.`)}
          ${c?.n != null ? infoRow("Total followers", String(c.n)) : ""}
          ${p("Keep them engaged — post a new listing or refresh your prices this week.")}
          ${btn(`${APP_URL}/dashboard`, "Post a New Listing")}
        `,
      }),
      text: `Hi ${seller.name || "there"},\n${follower.name || "Someone"} started following your store on ${BRAND}.`,
    });
  });
}

/**
 * Referral events for the INVITER.
 * event: "signed_up" | "rewarded"
 */
export async function sendReferralEmail({ inviterId, refereeId, event, rewardValue }) {
  return safe(`referral:${event}`, async () => {
    const [inviter, referee] = await Promise.all([getUser(inviterId), getUser(refereeId)]);
    if (!inviter?.email) return null;
    const friend = esc(referee?.name?.split(" ")[0] || "Your friend");
    const rewarded = event === "rewarded";

    return sendEmail({
      to: inviter.email,
      subject: rewarded
        ? `🎁 You earned ${rewardValue ?? 1} bonus spin${Number(rewardValue) === 1 ? "" : "s"} — ${friend} got verified`
        : `${friend} joined ${BRAND} with your link`,
      html: layout({
        title: rewarded ? "Referral Reward" : "Referral Signed Up",
        body: `
          ${h1(rewarded ? "Your referral reward is here 🎁" : "Your invite worked! 🙌")}
          ${p(`Hi ${esc(inviter.name || "there")},`)}
          ${p(rewarded
            ? `<strong>${friend}</strong> verified their account, so we've added <strong>${rewardValue ?? 1} bonus spin${Number(rewardValue) === 1 ? "" : "s"}</strong> to your Spin & Win wheel.`
            : `<strong>${friend}</strong> just signed up using your referral link. Once they verify their account you'll receive your bonus spin.`)}
          ${btn(rewarded ? `${APP_URL}/spin` : `${APP_URL}/invitation`, rewarded ? "Spin Now" : "Invite More Friends")}
        `,
      }),
      text: `Hi ${inviter.name || "there"},\n${rewarded ? `${referee?.name || "Your friend"} got verified — you earned ${rewardValue ?? 1} bonus spin(s).` : `${referee?.name || "Your friend"} joined ${BRAND} with your link.`}`,
    });
  });
}

export async function sendSpinPrizeEmail({ userId, label, type, value, couponCode, expiresAt }) {
  return safe("spinPrize", async () => {
    const user = await getUser(userId);
    if (!user?.email) return null;
    const isAirtime = type === "airtime";

    return sendEmail({
      to: user.email,
      subject: `🎉 You won ${label} on Spin & Win!`,
      html: layout({
        title: "You Won!",
        body: `
          ${h1("Congratulations — you won! 🎡")}
          ${p(`Hi ${esc(user.name || "there")},`)}
          ${p(`The wheel landed on <strong>${esc(label)}</strong>.`)}
          ${isAirtime
            ? amountBox(value, "Airtime prize", "success")
            : couponCode
              ? `<div style="text-align:center;margin:16px 0;"><div style="display:inline-block;padding:12px 24px;border:2px dashed #F68B1E;border-radius:10px;font-family:monospace;font-size:22px;font-weight:700;letter-spacing:3px;color:#9A3412;background:#FFF5EB;">${esc(couponCode)}</div></div>`
              : ""}
          ${isAirtime
            ? p(couponCode
                ? `Your airtime coupon <strong>${esc(couponCode)}</strong> is in your Airtime Coupons tab — redeem it to any Nigerian number.`
                : "We'll credit your airtime shortly.")
            : p(`Use this code at checkout${expiresAt ? ` before <strong>${fmtDate(expiresAt)}</strong>` : ""}.`)}
          ${btn(isAirtime ? `${APP_URL}/airtime-coupons` : `${APP_URL}/`, isAirtime ? "Redeem Airtime" : "Shop Now")}
          ${small("Come back tomorrow for another free spin!")}
        `,
      }),
      text: `Hi ${user.name || "there"},\nYou won ${label} on Spin & Win!${couponCode ? ` Code: ${couponCode}` : ""}${expiresAt ? ` (valid until ${fmtDate(expiresAt)})` : ""}`,
    });
  });
}

export async function sendLeaderboardRewardStatusEmail({ winnerId, status, notes }) {
  return safe("leaderboardReward", async () => {
    const { rows: [w] } = await pool.query(
      `SELECT lw.user_id, lw.rank, lw.period_type, lw.period_key, lw.reward_amount, u.name, u.email
       FROM leaderboard_winners lw JOIN public.users u ON u.id = lw.user_id WHERE lw.id = $1`,
      [winnerId]
    );
    if (!w?.email) return null;
    const paid = status === "paid";
    const failed = status === "failed";
    if (!paid && !failed) return null;
    const period = `${w.period_type} leaderboard (${w.period_key})`;

    return sendEmail({
      to: w.email,
      subject: paid ? `💸 Your ${fmtAmount(w.reward_amount)} prize has been sent` : `We couldn't send your leaderboard prize`,
      html: layout({
        title: paid ? "Prize Sent" : "Prize Payment Issue",
        body: `
          ${h1(paid ? "Your prize is on its way! 🏆" : "Action needed for your prize")}
          ${p(`Hi ${esc(w.name || "there")},`)}
          ${p(paid
            ? `Your reward for finishing <strong>#${w.rank}</strong> on the ${esc(period)} has been processed.`
            : `We tried to pay your <strong>#${w.rank}</strong> reward for the ${esc(period)} but the payment failed.`)}
          ${amountBox(w.reward_amount, "Prize", paid ? "success" : "danger")}
          ${notes ? alertBox(paid ? "info" : "warning", esc(notes)) : ""}
          ${failed ? p(`Please check your payout details and reply to this email or contact <a href="mailto:${SUPPORT}">${SUPPORT}</a> so we can resend it.`) : ""}
          ${btn(`${APP_URL}/leaderboard`, "View Leaderboard")}
        `,
      }),
      text: `Hi ${w.name || "there"},\n${paid ? `Your ${fmtAmount(w.reward_amount)} prize for #${w.rank} on the ${period} has been sent.` : `Payment of your ${fmtAmount(w.reward_amount)} prize failed. Contact ${SUPPORT}.`}${notes ? `\n${notes}` : ""}`,
    });
  });
}

/* ═════════════════════════════════════════════════════════════
   MARKET
═════════════════════════════════════════════════════════════ */

/**
 * Low / out of stock after an order. `items`: [{ name, variantName, stock }]
 */
export async function sendLowStockEmail({ sellerId, items }) {
  return safe("lowStock", async () => {
    if (!items?.length) return null;
    const seller = await getUser(sellerId, "market");
    if (!seller?.email) return null;
    const out = items.filter((i) => Number(i.stock) <= 0);
    const low = items.filter((i) => Number(i.stock) > 0);

    const rowsHtml = items.map((i) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #F0F0F0;font-size:14px;">${esc(i.name)}${i.variantName ? ` <span style="color:#6A6A6A;">(${esc(i.variantName)})</span>` : ""}</td>
        <td style="padding:8px 0;border-bottom:1px solid #F0F0F0;font-size:14px;text-align:right;font-weight:700;color:${Number(i.stock) <= 0 ? "#DC2626" : "#F59E0B"};">${Number(i.stock) <= 0 ? "OUT OF STOCK" : `${i.stock} left`}</td>
      </tr>`).join("");

    return sendEmail({
      to: seller.email,
      subject: out.length
        ? `⚠️ ${out.length} product${out.length === 1 ? " is" : "s are"} out of stock`
        : `Low stock: ${low.length} product${low.length === 1 ? "" : "s"} running out`,
      html: layout({
        title: "Stock Alert",
        body: `
          ${h1(out.length ? "You're out of stock" : "Running low on stock")}
          ${p(`Hi ${esc(seller.store_name || seller.name || "there")},`)}
          ${p("A recent order brought these products down to critical stock levels. Out-of-stock items can't be purchased until you restock.")}
          <table style="width:100%;border-collapse:collapse;margin:8px 0 16px;">${rowsHtml}</table>
          ${btn(`${APP_URL}/seller/dashboard/products`, "Update Stock")}
        `,
      }),
      text: `Hi ${seller.store_name || seller.name || "there"},\nStock alert:\n${items.map((i) => `- ${i.name}${i.variantName ? ` (${i.variantName})` : ""}: ${Number(i.stock) <= 0 ? "OUT OF STOCK" : `${i.stock} left`}`).join("\n")}`,
    });
  });
}

/**
 * A buyer opened a dispute → email the seller (and confirm to buyer).
 */
export async function sendDisputeOpenedEmails({ disputeId }) {
  return safe("disputeOpened", async () => {
    const { rows: [d] } = await pool.query(
      `SELECT d.dispute_number, d.order_id, d.dispute_type, d.description, d.buyer_id, d.seller_id,
              b.name AS buyer_name, b.email AS buyer_email,
              COALESCE(s.name, ms.name) AS seller_name, COALESCE(s.email, ms.email) AS seller_email
       FROM public.disputes d
       LEFT JOIN public.users b  ON b.id  = d.buyer_id
       LEFT JOIN public.users s  ON s.id  = d.seller_id
       LEFT JOIN market.users ms ON ms.id = d.seller_id
       WHERE d.id = $1`,
      [disputeId]
    );
    if (!d) return null;
    const type = esc(String(d.dispute_type || "issue").replace(/_/g, " "));
    const jobs = [];

    if (d.seller_email) {
      jobs.push(sendEmail({
        to: d.seller_email,
        subject: `Dispute ${d.dispute_number} opened on order ${d.order_id} — respond within 14 days`,
        html: layout({
          title: "Dispute Opened",
          body: `
            ${h1("A buyer has opened a dispute")}
            ${p(`Hi ${esc(d.seller_name || "there")},`)}
            ${p(`<strong>${esc(d.buyer_name || "A buyer")}</strong> opened a dispute on order <strong>${esc(d.order_id)}</strong>.`)}
            ${infoRow("Dispute", esc(d.dispute_number))}
            ${infoRow("Type", type)}
            ${d.description ? alertBox("warning", `<strong>Buyer says:</strong> ${esc(String(d.description).slice(0, 600))}`) : ""}
            ${alertBox("error", "You have <strong>14 days</strong> to respond. Disputes without a seller response are usually resolved in the buyer's favour, and the order amount stays on hold until it's closed.")}
            ${btn(`${APP_URL}/support/disputes/${disputeId}`, "Respond to Dispute")}
          `,
        }),
        text: `Hi ${d.seller_name || "there"},\n${d.buyer_name || "A buyer"} opened dispute ${d.dispute_number} on order ${d.order_id} (${type}). Respond within 14 days: ${APP_URL}/support/disputes/${disputeId}`,
      }));
    }

    if (d.buyer_email) {
      jobs.push(sendEmail({
        to: d.buyer_email,
        subject: `Dispute ${d.dispute_number} received`,
        html: layout({
          title: "Dispute Received",
          body: `
            ${h1("We've received your dispute")}
            ${p(`Hi ${esc(d.buyer_name || "there")},`)}
            ${p(`Your dispute <strong>${esc(d.dispute_number)}</strong> on order <strong>${esc(d.order_id)}</strong> has been filed and the seller has been notified.`)}
            ${infoRow("Type", type)}
            ${alertBox("info", "The seller has 14 days to respond. If you can't reach an agreement, Loemart support will step in and decide. We'll email you at every step.")}
            ${btn(`${APP_URL}/support/disputes/${disputeId}`, "View Dispute")}
          `,
        }),
        text: `Hi ${d.buyer_name || "there"},\nYour dispute ${d.dispute_number} on order ${d.order_id} has been filed. The seller has 14 days to respond.`,
      }));
    }

    const results = await Promise.allSettled(jobs);
    return results.map((r) => (r.status === "fulfilled" ? r.value : null));
  });
}
