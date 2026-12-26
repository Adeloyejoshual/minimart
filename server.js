/**
 * server.js — v5.4
 * Loemart marketplace API, feeds, SSR and scheduled jobs.
 */

// Must stay first: loads .env before any other module reads process.env.
import "dotenv/config";

import express           from "express";
import cors              from "cors";
import helmet            from "helmet";
import rateLimit         from "express-rate-limit";
import path              from "path";
import http              from "http";
import crypto            from "crypto";
import { fileURLToPath } from "url";
import { Pool }          from "pg";

import { initSocket, getOnlineCount } from "./socket.js";

/* ── Payments + checkout ── */
import paymentRouter, { webhookRouter } from "./routes/payment.js";
import flwWebhookRouter                 from "./routes/webhooks/flutterwave.js";
import checkoutRouter                   from "./routes/checkout/index.js";
import checkoutWebhookRouter            from "./routes/checkout/webhook.js";
import buyerReceiptRouter               from "./routes/buyer/receipt.js";

/* ── Auth ── */
import authRouter           from "./routes/auth.routes.js";
import forgotPasswordRouter from "./routes/forgotPassword.js";
import resetPasswordRouter  from "./routes/resetPassword.js";
import sellerAuthRouter     from "./routes/sellerAuth.routes.js";

/* ── Seller ── */
import sellerOnboardingRouter    from "./routes/sellerOnboarding.routes.js";
import sellerOrderRouter         from "./routes/seller/order.js";
import sellerProductRouter       from "./routes/seller/product.js";
import sellerPayoutRouter        from "./routes/seller/payout.js";
import sellerSettingsRouter      from "./routes/seller/settings.js";
import sellerNotificationsRouter from "./routes/seller/notifications.js";
import sellerProfileRouter       from "./routes/sellerprofile.js";
import sellerDashboardRouter     from "./routes/dashboard.js";
import publicSellerRouter        from "./routes/publicSeller.routes.js";

/* ── Admin + internal ── */
import adminRouter          from "./routes/admin.js";
import adminDeliveryRouter  from "./routes/admin/delivery.js";
import deliveryHealthRouter from "./routes/internal/deliveryHealth.js";

/* ── Products ── */
import marketRouter        from "./routes/market/index.js";
import marketDetailRouter  from "./routes/marketDetail/index.js";
import productDetailRouter from "./routes/productDetail.js";
import cartRouter          from "./routes/cart/index.js";
import addProductRouter    from "./routes/addproduct.js";
import editProductRouter   from "./routes/editproduct.js";
import promotePlansRouter  from "./routes/promoteplans.js";

/* ── Users + messaging ── */
import userRouter          from "./routes/users.js";
import editProfileRouter   from "./routes/editProfile.js";
import messagesRouter      from "./routes/messages.js";
import conversationsRouter from "./routes/conversations.js";

/* ── Platform ── */
import searchRouter        from "./routes/search.js";
import searchHistoryRouter from "./routes/searchHistory.js";
import homepageRouter      from "./routes/homepage.js";
import notificationsRouter from "./routes/notifications.js";
import walletRouter        from "./routes/wallets.js";
import p2pRouter           from "./routes/p2p.js";
import verificationRouter  from "./routes/verification.js";
import couponsRouter       from "./routes/coupons.js";
import spinwheelRouter     from "./routes/spinwheel.js";
import referralRouter      from "./routes/referrals.js";
import leaderboardRouter   from "./routes/leaderboard.js";
import favoritesRouter     from "./routes/favorites.js";
import subscriptionRouter  from "./routes/subscription/index.js";
import settingsRouter      from "./routes/settings.js";
import unsubscribeRouter   from "./routes/unsubscribe.js";
import { ensureEmailPreferencesSchema } from "./services/emailPreferences.js";
import supportRouter       from "./routes/support.js";
import airtimeCouponRouter, { initSchema as initAirtimeSchema }
  from "./routes/airtimeCoupons.js";

/* ── SSR, sitemaps, feeds ── */
import ssrRouter            from "./routes/ssr.js";
import sitemapRouter        from "./routes/sitemap.js";
import googleShoppingRouter from "./routes/googleShopping.routes.js";
import productSitemapRouter from "./routes/productSitemap.routes.js";

/* ── Jobs + services ── */
import { startListingExpiryJob } from "./jobs/listingExpiry.js";
import { startCleanupJob }       from "./jobs/cleanupDeletedProducts.js";
import { autoConfirmDeliveries } from "./jobs/autoConfirmDeliveries.js";
import { initLeaderboardCron }   from "./services/leaderboardCron.js";
import { purgeDeletedAccounts }  from "./crons/purgeDeletedAccounts.js";
import { processInactiveUsers }  from "./services/inactiveUsers.js";
import { sendMonthlyCampaign, ensureMonthlyCampaignSchema } from "./services/monthlyCampaign.js";
import { sendWeeklyNewsletter, send4DayDealNewsletter }
  from "./services/pinterestNewsletter.js";
import {
  ensureMarketNewsletterSchema,
  sendWeeklyMarketNewsletter,
  send4DayMarketNewsletter,
} from "./services/marketNewsletter.js";
import { ensureDeliveryIntegrationSchema, startDeliveryIntegrationJob }
  from "./services/deliveryIntegration.js";

/* ════════════════ CONFIG ════════════════ */
const __dirname  = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const DIST_DIR   = path.join(__dirname, "dist");
const IS_PROD    = process.env.NODE_ENV === "production";
const PORT       = Number(process.env.PORT) || 5000;

const missing = ["COCKROACH_URI", "JWT_SECRET", "PAYSTACK_SECRET_KEY"]
  .filter((key) => !process.env[key]);

if (missing.length) {
  console.error(`❌ Missing env vars: ${missing.join(", ")}`);
  process.exit(1);
}

/* ════════════════ DATABASE ════════════════ */
export const pool = new Pool({
  connectionString            : process.env.COCKROACH_URI,
  ssl                         : { rejectUnauthorized: false },
  max                         : 15,
  min                         : 2,
  idleTimeoutMillis           : 30_000,
  connectionTimeoutMillis     : 5_000,
  keepAlive                   : true,
  keepAliveInitialDelayMillis : 10_000,
  application_name            : "loemart-server",
});

pool.on("error", (err) => console.error("🔥 [pool] idle client error:", err.message));

/* ════════════════ APP + SOCKET ════════════════ */
const app    = express();
const server = http.createServer(app);

app.set("trust proxy", 1);

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "*";
export const io = initSocket(server, CLIENT_ORIGIN);

/* ════════════════ CACHE ════════════════ */
const cache     = new Map();
const CACHE_TTL = 60_000;

export const setCache = (key, value, ttl = CACHE_TTL) =>
  cache.set(key, { value, expires: Date.now() + ttl });

export const getCache = (key) => {
  const item = cache.get(key);
  if (!item) return null;
  if (Date.now() > item.expires) {
    cache.delete(key);
    return null;
  }
  return item.value;
};

export const deleteCache = (key) => cache.delete(key);

export const clearCachePattern = (prefix) => {
  for (const key of cache.keys())
    if (key.startsWith(prefix)) cache.delete(key);
};

const cacheEviction = setInterval(() => {
  const now = Date.now();
  for (const [key, item] of cache)
    if (now > item.expires) cache.delete(key);
}, 60_000);
cacheEviction.unref();

/* ════════════════ SECURITY ════════════════ */
const envOrigins = CLIENT_ORIGIN.split(",")
  .map((s) => s.trim())
  .filter((s) => s && s !== "*");

const allowedOrigins = new Set([
  ...envOrigins,
  "https://www.loemart.com",
  "https://loemart.com",
  "https://loemart-delivery.onrender.com",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://localhost:4173",
]);

// Wildcard access is only honoured outside production.
const allowAnyOrigin = !IS_PROD && CLIENT_ORIGIN === "*";

const corsOptions = {
  origin(origin, cb) {
    if (!origin || allowAnyOrigin || allowedOrigins.has(origin)) return cb(null, true);
    console.warn("[CORS] blocked:", origin);
    cb(new Error(`CORS blocked: ${origin}`));
  },
  credentials    : true,
  methods        : ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders : ["Content-Type", "Authorization", "x-requested-with", "x-request-id"],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

app.use(helmet({
  contentSecurityPolicy     : false,
  crossOriginEmbedderPolicy : false,
  crossOriginOpenerPolicy   : { policy: "same-origin-allow-popups" },
  hsts: IS_PROD
    ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
    : false,
  referrerPolicy: { policy: "strict-origin-when-cross-origin" },
}));

app.use("/uploads", express.static(path.join(__dirname, "uploads"), { maxAge: "7d" }));

/* Request ID + logger (before webhooks so they are traced too) */
app.use((req, res, next) => {
  req.requestId = req.headers["x-request-id"] || crypto.randomUUID();
  res.setHeader("X-Request-Id", req.requestId);
  if (process.env.NODE_ENV !== "test")
    console.log(`${new Date().toISOString()} | ${req.method} ${req.originalUrl}`);
  next();
});

/* ════════════════ RATE LIMITERS ════════════════ */
// The default key is req.ip, which respects "trust proxy".
const createLimiter = (max, message) =>
  rateLimit({
    windowMs        : 60_000,
    max,
    standardHeaders : true,
    legacyHeaders   : false,
    handler         : (_req, res) => res.status(429).json({ success: false, message }),
  });

const globalLimiter  = createLimiter(IS_PROD ? 120 : 1_000, "Too many requests.");
const captureLimiter = createLimiter(30, "Too many requests.");
const uploadLimiter  = createLimiter(
  IS_PROD ? 20 : 200,
  "Too many upload requests. Please wait a moment."
);

/* ════════════════ WEBHOOKS (before body parsers) ════════════════ */
const rawBody = express.raw({ type: "*/*" });

const parseJson = (buffer) => {
  const raw = buffer?.toString?.() ?? "";
  try {
    return JSON.parse(raw);
  } catch {
    return { _raw: raw };
  }
};

app.use("/api/payment/webhook", rawBody, webhookRouter);

app.use(
  "/api/webhooks/flutterwave",
  rawBody,
  (req, _res, next) => {
    req.body = parseJson(req.body);
    if (req.body?._raw !== undefined) console.warn("[webhook/flw] body is not valid JSON");
    next();
  },
  flwWebhookRouter
);

app.use("/api/checkout/webhook/payment", rawBody, checkoutWebhookRouter);

/* Debug capture: off unless FLW_CAPTURE_ENABLED=true */
if (process.env.FLW_CAPTURE_ENABLED === "true") {
  app.post("/api/webhooks/flw-capture", captureLimiter, rawBody, async (req, res) => {
    const body = parseJson(req.body);
    const { authorization, cookie, "verif-hash": _hash, ...headers } = req.headers;

    try {
      await pool.query(
        `INSERT INTO market.webhook_logs (source, event, payload, headers, created_at)
         VALUES ('flw_capture', $1, $2, $3, NOW())`,
        [body?.event ?? "unknown", JSON.stringify(body), JSON.stringify(headers)]
      );
    } catch (err) {
      console.warn("[webhook/flw-capture] DB insert failed:", err.message);
    }
    res.status(200).json({ captured: true });
  });
}

/* ════════════════ PARSERS + GLOBAL LIMIT ════════════════ */
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(globalLimiter);
app.use("/api/messages/upload", uploadLimiter);

/* ════════════════ API ROUTES (order matters) ════════════════ */
const routes = [
  ["/api/payment",              paymentRouter],
  ["/api/checkout/orders",      buyerReceiptRouter],
  ["/api/checkout",             checkoutRouter],
  ["/api/auth",                 authRouter],
  ["/api/auth",                 forgotPasswordRouter],
  ["/api/auth",                 resetPasswordRouter],
  ["/api/seller-auth",          sellerAuthRouter],
  ["/api/seller-onboarding",    sellerOnboardingRouter],
  ["/api/seller/orders",        sellerOrderRouter],
  ["/api/seller/products",      sellerProductRouter],
  ["/api/seller/payout",        sellerPayoutRouter],
  ["/api/seller/settings",      sellerSettingsRouter],
  ["/api/seller/notifications", sellerNotificationsRouter],
  ["/api/seller",               sellerProfileRouter],
  ["/api/seller-dashboard",     sellerDashboardRouter],
  ["/api/internal/marketplace", deliveryHealthRouter],
  ["/api/admin/delivery",       adminDeliveryRouter],
  ["/api/admin",                adminRouter],
  ["/api/products",             marketRouter],
  ["/api/shop",                 marketDetailRouter],
  ["/api/cart",                 cartRouter],
  ["/api/addproduct",           addProductRouter],
  ["/api/addproduct",           editProductRouter],
  ["/api/product",              productDetailRouter],
  ["/api/promoteplans",         promotePlansRouter],
  ["/api/sellers",              publicSellerRouter],
  ["/api/stores",               publicSellerRouter],
  ["/api/users",                userRouter],
  ["/api/edit-profile",         editProfileRouter],
  ["/api/messages",             messagesRouter],
  ["/api/conversations",        conversationsRouter],
  ["/api/search/history",       searchHistoryRouter],
  ["/api/search",               searchRouter],
  ["/api/homepage",             homepageRouter],
  ["/api/notifications",        notificationsRouter],
  ["/api/v1/wallets",           walletRouter],
  ["/api/p2p",                  p2pRouter],
  ["/api/verification",         verificationRouter],
  ["/api/coupons",              couponsRouter],
  ["/api/spinwheel",            spinwheelRouter],
  ["/api/referrals",            referralRouter],
  ["/api/leaderboard",          leaderboardRouter],
  ["/api/favorites",            favoritesRouter],
  ["/api/airtime-coupons",      airtimeCouponRouter],
  ["/api/subscription",         subscriptionRouter],
  ["/api/settings",             settingsRouter],
  ["/api/unsubscribe",          unsubscribeRouter],
  ["/api/support",              supportRouter],
];

for (const [mountPath, router] of routes) app.use(mountPath, router);

/* ════════════════ HEALTH ════════════════ */
app.get("/api/health", async (_req, res) => {
  let ok = false;
  let latency = null;
  let error;

  try {
    const started = Date.now();
    await pool.query("SELECT 1");
    latency = Date.now() - started;
    ok = true;
  } catch (err) {
    console.error("[health] database:", err.message);
    error = IS_PROD ? "Database unavailable" : err.message;
  }

  res.status(ok ? 200 : 503).json({
    success   : ok,
    status    : ok ? "healthy" : "degraded",
    timestamp : new Date().toISOString(),
    database  : { ok, latency_ms: latency, error },
    process   : {
      uptime_s  : Math.floor(process.uptime()),
      memory_mb : Math.round(process.memoryUsage().rss / 1_048_576),
      node      : process.version,
    },
    cache        : { size: cache.size },
    online_users : getOnlineCount(),
  });
});

/* ════════════════ FEEDS, SITEMAPS, ROBOTS ════════════════ */
app.use(googleShoppingRouter); // /google-shopping-feed.xml
app.use(productSitemapRouter); // /sitemap-products.xml

app.get(["/sitemap.xml", "/sitemap-index.xml"], (_req, res) =>
  res.sendFile(path.join(PUBLIC_DIR, "sitemap-index.xml"))
);

app.get("/sitemaps/:file", (req, res) => {
  const file = path.basename(req.params.file);
  res.sendFile(path.join(PUBLIC_DIR, "sitemaps", file), (err) => {
    if (err && !res.headersSent)
      res.status(404).json({ success: false, message: "Sitemap not found" });
  });
});

app.get("/robots.txt", (_req, res) => res.sendFile(path.join(PUBLIC_DIR, "robots.txt")));

/* ════════════════ SSR + SPA (production) ════════════════ */
const notFound = (req, res) =>
  res.status(404).json({
    success : false,
    message : `Cannot ${req.method} ${req.originalUrl}`,
  });

if (IS_PROD) {
  app.use("/api", notFound);
  app.use(ssrRouter);
  app.use(sitemapRouter);
  app.use(express.static(DIST_DIR, {
    maxAge: "1d",
    setHeaders(res, filePath) {
      if (/\.html?$/i.test(filePath))
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    },
  }));
  app.get("*", (_req, res) => res.sendFile(path.join(DIST_DIR, "index.html")));
}

app.use(notFound);

/* ════════════════ ERROR HANDLER ════════════════ */
const UPLOAD_ERRORS = {
  LIMIT_FILE_SIZE       : "File too large",
  LIMIT_FILE_COUNT      : "Too many files",
  LIMIT_UNEXPECTED_FILE : "Unexpected file field",
};

const PG_ERRORS = {
  "23505" : [409, "Duplicate entry"],
  "23503" : [400, "Referenced record not found"],
  "23514" : [400, "Constraint violated"],
  "22P02" : [400, "Invalid input format"],
  "42P01" : [500, "Table not found — run migrations"],
  "42703" : [500, "Column not found — run migrations"],
};

app.use((err, req, res, next) => {
  const reqId = req.requestId ?? "unknown";
  console.error(`🔥 [${reqId}] ${err.message}`);
  if (!IS_PROD) console.error(err.stack);
  if (res.headersSent) return next(err);

  const send = (status, message) =>
    res.status(status).json({ success: false, message, reqId });

  if (UPLOAD_ERRORS[err.code]) return send(400, UPLOAD_ERRORS[err.code]);
  if (err.message?.startsWith("CORS")) return send(403, err.message);
  if (PG_ERRORS[err.code]) return send(...PG_ERRORS[err.code]);

  const status = err.status ?? err.statusCode ?? 500;
  return send(status, IS_PROD && status >= 500 ? "Internal server error" : err.message);
});

/* ════════════════ SHUTDOWN ════════════════ */
let shuttingDown = false;

function shutdown(reason, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[server] ${reason}: shutting down…`);
  clearInterval(cacheEviction);

  setTimeout(() => {
    console.error("[server] forced exit after 15s");
    process.exit(1);
  }, 15_000).unref();

  // Disconnects sockets and closes the HTTP server.
  io.close(async () => {
    try {
      await pool.end();
    } catch (err) {
      console.warn("[server] pool close:", err.message);
    }
    process.exit(exitCode);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT",  () => shutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
  console.error("[server] unhandled rejection:", reason);
  if (!IS_PROD) process.exit(1);
});

process.on("uncaughtException", (err) => {
  console.error("[server] uncaught exception:", err.stack || err.message);
  shutdown("uncaughtException", 1);
});

/* ════════════════ CRON ════════════════ */
const CRON_JOBS = [
  ["autoConfirmDeliveries", "0 * * * *",   autoConfirmDeliveries],
  ["purgeDeletedAccounts",  "0 2 * * *",   purgeDeletedAccounts],
  ["weeklyNewsletter",          "0 8 * * 1",   sendWeeklyNewsletter],
  // Deal Newsletter: calendar days 1, 5, 9 … 29.
  ["4DayDealNewsletter",        "0 9 */4 * *", send4DayDealNewsletter],
  // Market Newsletter has its own independent dispatch schedule and log table.
  ["4DayMarketNewsletter",      "0 10 */4 * *", send4DayMarketNewsletter],
  ["weeklyMarketNewsletter",    "0 10 * * 1",   sendWeeklyMarketNewsletter],
  ["inactiveUsers",             "0 9 * * *",   processInactiveUsers],
  // Monthly Roundup: 1st of the month 09:00; days 2–3 only catch users not yet logged.
  ["monthlyRoundup",            "0 9 1-3 * *", sendMonthlyCampaign],
];

async function startCronJobs() {
  let cron;
  try {
    ({ default: cron } = await import("node-cron"));
  } catch {
    console.warn("[cron] node-cron not installed — scheduled jobs disabled.");
    return;
  }

  for (const [name, schedule, job] of CRON_JOBS) {
    cron.schedule(
      schedule,
      async () => {
        console.log(`[cron] running ${name}`);
        try {
          await job();
        } catch (err) {
          console.error(`[cron] ${name}:`, err.message);
        }
      },
      { timezone: "UTC" }
    );
    console.log(`✅ [cron] ${name} → "${schedule}" UTC`);
  }
}

/* ════════════════ START ════════════════ */
async function start() {
  const { rows } = await pool.query("SELECT version()");
  console.log("✅ CockroachDB connected:", rows[0].version.split(" ")[0]);

  await ensureMarketNewsletterSchema();
  console.log("✅ [market-newsletter] independent dispatch log schema ready");

  try {
    await ensureEmailPreferencesSchema();
    console.log("✅ [email-preferences] unsubscribe schema ready");
  } catch (err) {
    console.error("⚠️  [email-preferences] schema init failed:", err.message);
  }

  try {
    await ensureMonthlyCampaignSchema();
    console.log("✅ [monthly-campaign] schema ready");
  } catch (err) {
    console.error("⚠️  [monthly-campaign] schema init failed:", err.message);
  }

  try {
    await initAirtimeSchema();
    console.log("✅ [airtime] schema ready");
  } catch (err) {
    console.error("[airtime] schema init failed:", err.message);
    if (IS_PROD) process.exit(1);
  }

  try {
    await ensureDeliveryIntegrationSchema();
    startDeliveryIntegrationJob();
  } catch (err) {
    console.error("[delivery] startup failed:", err.message);
    if (IS_PROD) process.exit(1);
  }

  startListingExpiryJob();
  startCleanupJob();
  initLeaderboardCron();
  await startCronJobs();

  server.listen(PORT, () =>
    console.log(
      `\n🚀 Loemart server | port=${PORT} | env=${process.env.NODE_ENV || "development"}`
    )
  );
}

start().catch((err) => {
  console.error("❌ Fatal startup error:", err.message);
  process.exit(1);
});

export default app;
