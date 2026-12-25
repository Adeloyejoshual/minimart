#!/usr/bin/env node
/**
 * scripts/check-delivery-schema.js
 *
 * Verifies that CockroachDB has every table/column the admin delivery flow
 * (routes/admin/delivery.js) touches, and prints additive SQL for anything
 * that is missing.
 *
 * Usage:
 *   node scripts/check-delivery-schema.js          # report only
 *   node scripts/check-delivery-schema.js --fix    # apply the additive fixes
 *
 * Reads COCKROACH_URI (or DATABASE_URL) from the environment / .env.
 */

import dotenv from "dotenv";
import pg from "pg";

dotenv.config();

const { Pool } = pg;
const uri = process.env.COCKROACH_URI || process.env.DATABASE_URL;

if (!uri) {
  console.error("✖ Set COCKROACH_URI (or DATABASE_URL) before running this script.");
  process.exit(1);
}

const APPLY = process.argv.includes("--fix");

/* Table → { column: SQL type used when creating/adding } */
const REQUIRED = {
  orders: {
    id:                  "UUID",
    status:              "TEXT",
    tracking_id:         "TEXT",
    order_group_id:      "UUID",
    shipped_at:          "TIMESTAMPTZ",
    out_for_delivery_at: "TIMESTAMPTZ",
    delivered_at:        "TIMESTAMPTZ",
    failed_delivery_at:  "TIMESTAMPTZ",
    cancellation_reason: "TEXT",
    updated_at:          "TIMESTAMPTZ DEFAULT now()",
  },
  order_groups: {
    id:     "UUID",
    status: "TEXT",
  },
  order_status_history: {
    id:              "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    order_id:        "UUID",
    order_group_id:  "UUID",
    from_status:     "TEXT",
    to_status:       "TEXT",
    changed_by:      "UUID",
    changed_by_role: "TEXT",
    note:            "TEXT",
    created_at:      "TIMESTAMPTZ DEFAULT now()",
  },
  delivery_confirmations: {
    id:                  "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    order_id:            "UUID NOT NULL UNIQUE",
    auto_confirm_at:     "TIMESTAMPTZ",
    confirmed_at:        "TIMESTAMPTZ",
    receipt_confirmed_by:"TEXT",
    dispute_raised:      "BOOLEAN DEFAULT false",
    created_at:          "TIMESTAMPTZ DEFAULT now()",
    updated_at:          "TIMESTAMPTZ DEFAULT now()",
  },
  order_dispatches: {
    id:                  "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    order_id:            "UUID NOT NULL UNIQUE",
    order_group_id:      "UUID",
    agent_id:            "UUID",
    dispatch_code:       "TEXT",
    status:              "TEXT DEFAULT 'pending'",
    delivery_address:    "TEXT",
    pickup_scheduled_at: "TIMESTAMPTZ",
    pickup_confirmed_at: "TIMESTAMPTZ",
    out_for_delivery_at: "TIMESTAMPTZ",
    estimated_at:        "TIMESTAMPTZ",
    delivered_at:        "TIMESTAMPTZ",
    failed_at:           "TIMESTAMPTZ",
    failure_reason:      "TEXT",
    attempt_count:       "INT DEFAULT 0",
    recipient_name:      "TEXT",
    delivery_photo_url:  "TEXT",
    delivery_notes:      "TEXT",
    created_at:          "TIMESTAMPTZ DEFAULT now()",
    updated_at:          "TIMESTAMPTZ DEFAULT now()",
  },
  delivery_agents: {
    id:           "UUID PRIMARY KEY DEFAULT gen_random_uuid()",
    name:         "TEXT",
    phone:        "TEXT",
    vehicle_type: "TEXT",
    zone:         "TEXT",
    is_active:    "BOOLEAN DEFAULT true",
    created_at:   "TIMESTAMPTZ DEFAULT now()",
  },
};

/* Tables that this flow needs a UNIQUE(order_id) on for ON CONFLICT (order_id) */
const NEEDS_UNIQUE_ORDER_ID = ["delivery_confirmations", "order_dispatches"];

const pool = new Pool({ connectionString: uri, ssl: { rejectUnauthorized: false }, max: 2 });

async function main() {
  const fixes = [];
  let problems = 0;

  const { rows: colRows } = await pool.query(
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = ANY($1)`,
    [Object.keys(REQUIRED)]
  );

  const existing = {};
  for (const r of colRows) {
    (existing[r.table_name] ??= new Set()).add(r.column_name);
  }

  for (const [table, cols] of Object.entries(REQUIRED)) {
    const have = existing[table];
    if (!have) {
      problems++;
      console.log(`✖ table public.${table} is MISSING`);
      const defs = Object.entries(cols).map(([c, t]) => `  ${c} ${t}`).join(",\n");
      fixes.push(`CREATE TABLE IF NOT EXISTS public.${table} (\n${defs}\n);`);
      continue;
    }
    const missing = Object.keys(cols).filter((c) => !have.has(c));
    if (!missing.length) {
      console.log(`✔ ${table} — all ${Object.keys(cols).length} required columns present`);
    } else {
      problems += missing.length;
      console.log(`✖ ${table} — missing columns: ${missing.join(", ")}`);
      for (const c of missing) {
        // Strip PRIMARY KEY/UNIQUE from ALTER ADD COLUMN; handled separately below.
        const type = cols[c].replace(/\s*(PRIMARY KEY|UNIQUE)\s*/gi, " ").trim();
        fixes.push(`ALTER TABLE public.${table} ADD COLUMN IF NOT EXISTS ${c} ${type};`);
      }
    }

    // Legacy mistake: changed_by_id instead of changed_by
    if (table === "order_status_history" && have.has("changed_by_id") && !have.has("changed_by")) {
      console.log("  ↳ found legacy column changed_by_id — app writes to changed_by");
      fixes.push(`ALTER TABLE public.order_status_history RENAME COLUMN changed_by_id TO changed_by;`);
    }
  }

  /* UNIQUE(order_id) checks — required for ON CONFLICT (order_id) upserts */
  const { rows: uniq } = await pool.query(
    `SELECT tc.table_name
     FROM information_schema.table_constraints tc
     JOIN information_schema.key_column_usage kcu
       ON kcu.constraint_name = tc.constraint_name
      AND kcu.table_schema    = tc.table_schema
     WHERE tc.table_schema = 'public'
       AND tc.constraint_type IN ('UNIQUE', 'PRIMARY KEY')
       AND kcu.column_name = 'order_id'
       AND tc.table_name = ANY($1)`,
    [NEEDS_UNIQUE_ORDER_ID]
  );
  const uniqTables = new Set(uniq.map((r) => r.table_name));
  for (const t of NEEDS_UNIQUE_ORDER_ID) {
    if (!existing[t]) continue; // table missing → CREATE above already includes UNIQUE
    if (uniqTables.has(t)) {
      console.log(`✔ ${t}.order_id has a UNIQUE constraint (ON CONFLICT will work)`);
    } else {
      problems++;
      console.log(`✖ ${t}.order_id has NO UNIQUE constraint — ON CONFLICT (order_id) will fail`);
      fixes.push(`CREATE UNIQUE INDEX IF NOT EXISTS ${t}_order_id_key ON public.${t} (order_id);`);
    }
  }

  /* Orders currently eligible for the Delivered button */
  const { rows: [counts] } = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'shipped')          AS shipped,
       COUNT(*) FILTER (WHERE status = 'out_for_delivery') AS out_for_delivery,
       COUNT(*) FILTER (WHERE status = 'delivered')        AS delivered
     FROM public.orders`
  );
  console.log(
    `\nℹ orders: shipped=${counts.shipped} out_for_delivery=${counts.out_for_delivery} delivered=${counts.delivered}`
  );

  if (!fixes.length) {
    console.log("\n✅ Schema looks good for the admin delivery flow.");
    return;
  }

  console.log(`\n${problems} problem(s). Suggested SQL:\n`);
  console.log(fixes.join("\n"));

  if (APPLY) {
    console.log("\nApplying fixes…");
    for (const sql of fixes) {
      try {
        await pool.query(sql);
        console.log("  ✔", sql.split("\n")[0]);
      } catch (err) {
        console.log("  ✖", sql.split("\n")[0], "→", err.message);
      }
    }
    console.log("\nDone. Re-run without --fix to verify.");
  } else {
    console.log("\nRe-run with --fix to apply these statements.");
  }
}

main()
  .catch((err) => {
    console.error("✖ check failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
