import express from "express";
import { pool } from "../config/db.js";
import { authenticateBuyer } from "../middleware/auth.js";

/* ══════════════════════════════════════════════════════════════
   SEARCH HISTORY  —  /api/search/history

   CockroachDB table (created automatically on first use; also safe
   to run manually):

     CREATE TABLE IF NOT EXISTS public.search_history (
       id         UUID        NOT NULL DEFAULT gen_random_uuid(),
       buyer_id   UUID        NOT NULL,
       query      TEXT        NOT NULL,
       created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
       CONSTRAINT search_history_pkey PRIMARY KEY (id),
       CONSTRAINT search_history_buyer_query_unique UNIQUE (buyer_id, query)
     );
     CREATE INDEX IF NOT EXISTS idx_search_history_buyer_recent
       ON public.search_history (buyer_id, created_at DESC);

   Design notes:
   - one row per (buyer, query) — re-searching bumps created_at
     (upsert), so the list is always "distinct recent searches".
   - per-buyer trim keeps the latest 50 rows.
   - guests never hit this API — the frontend keeps their history
     in localStorage (lm-search-history).
══════════════════════════════════════════════════════════════ */

const router = express.Router();

/* ── ensure table (module load + lazy retry per request) ─────── */
let tablesReady = null;

function ensureTables() {
  if (!tablesReady) {
    tablesReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.search_history (
          id         UUID        NOT NULL DEFAULT gen_random_uuid(),
          buyer_id   UUID        NOT NULL,
          query      TEXT        NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          CONSTRAINT search_history_pkey PRIMARY KEY (id),
          CONSTRAINT search_history_buyer_query_unique UNIQUE (buyer_id, query)
        )
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_search_history_buyer_recent
          ON public.search_history (buyer_id, created_at DESC)
      `);
    })().catch((err) => {
      tablesReady = null; // allow retry on the next request
      throw err;
    });
  }
  return tablesReady;
}

ensureTables().catch((err) => {
  console.error("[search-history] ensureTables failed:", err.message);
});

/* wrap handlers so the table exists before the query runs */
const withTables = (handler) => async (req, res, next) => {
  try {
    await ensureTables();
  } catch (err) {
    console.error("[search-history] ensureTables failed:", err.message);
    return res
      .status(500)
      .json({ success: false, message: "Search history unavailable" });
  }
  return handler(req, res, next);
};

/* ══════════════════════════════════════════════════════════════
   GET /api/search/history  →  buyer's recent searches (newest first)
══════════════════════════════════════════════════════════════ */
router.get(
  "/",
  authenticateBuyer,
  withTables(async (req, res) => {
    try {
      const { rows } = await pool.query(
        `SELECT query, created_at
           FROM public.search_history
          WHERE buyer_id = $1
          ORDER BY created_at DESC
          LIMIT 10`,
        [req.user.id]
      );
      return res.json({ success: true, history: rows });
    } catch (err) {
      console.error("[search-history] GET error:", err.message);
      return res
        .status(500)
        .json({ success: false, message: "Failed to load search history" });
    }
  })
);

/* ══════════════════════════════════════════════════════════════
   POST /api/search/history  →  record a search (upsert + trim)
══════════════════════════════════════════════════════════════ */
router.post(
  "/",
  authenticateBuyer,
  withTables(async (req, res) => {
    try {
      const query = String(req.body?.query || "")
        .trim()
        .replace(/\s+/g, " ");

      if (query.length < 2) {
        return res.status(400).json({
          success: false,
          message: "Query too short (min 2 chars)",
        });
      }
      if (query.length > 120) {
        return res.status(400).json({
          success: false,
          message: "Query too long (max 120 chars)",
        });
      }

      // one row per (buyer, query) — re-search bumps it to the top
      await pool.query(
        `INSERT INTO public.search_history (buyer_id, query)
         VALUES ($1, $2)
         ON CONFLICT (buyer_id, query)
         DO UPDATE SET created_at = now()`,
        [req.user.id, query]
      );

      // keep only the latest 50 rows per buyer
      await pool.query(
        `WITH keep AS (
           SELECT id
             FROM public.search_history
            WHERE buyer_id = $1
            ORDER BY created_at DESC
            LIMIT 50
         )
         DELETE FROM public.search_history
          WHERE buyer_id = $1
            AND id NOT IN (SELECT id FROM keep)`,
        [req.user.id]
      );

      return res.json({ success: true });
    } catch (err) {
      console.error("[search-history] POST error:", err.message);
      return res
        .status(500)
        .json({ success: false, message: "Failed to record search" });
    }
  })
);

/* ══════════════════════════════════════════════════════════════
   DELETE /api/search/history  →  clear the buyer's history
══════════════════════════════════════════════════════════════ */
router.delete(
  "/",
  authenticateBuyer,
  withTables(async (req, res) => {
    try {
      await pool.query(
        `DELETE FROM public.search_history WHERE buyer_id = $1`,
        [req.user.id]
      );
      return res.json({ success: true });
    } catch (err) {
      console.error("[search-history] DELETE error:", err.message);
      return res
        .status(500)
        .json({ success: false, message: "Failed to clear search history" });
    }
  })
);

export default router;
