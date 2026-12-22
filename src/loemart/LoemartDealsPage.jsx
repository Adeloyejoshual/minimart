/**
 * src/loemart/LoemartDealsPage.jsx
 * Route: /flash-sales  (standalone — the destination of every
 * FLASH SALE entry point: Testpage Flash Deals "See all", the
 * /loemart mobile flash rail + hero banner, and the desktop hero
 * "Shop Flash Sale" CTA. Regular "deals" links still go to /deals.)
 *
 * The destination of every "See all →" deals link (homepage Flash
 * Deals, P2P Cheap Deals section card, footer). Built in the
 * homepage design system (Testpage.css tokens) so the journey feels
 * continuous. The links themselves are unchanged — only the page
 * they land on is new.
 *
 * Feed: GET /api/homepage?section=deals  (server-side: price > 0
 * AND price <= 50000, returns discount_pct, is_p2p, ratings).
 * Falls back to real-discounted market products if that endpoint
 * fails, so the page never dead-ends.
 */

import { useState, useEffect, useCallback, useMemo, useRef, memo } from "react";
import { useNavigate } from "react-router-dom";

/* ── Components ──────────────────────────────────────────────── */
import Footer from "../components/Footer";
import BottomNav from "../components/BottomNav";

/* ── Icons (lucide-react 0.264 — all verified present) ───────── */
import {
  ArrowLeft,
  Search as SearchIcon,
  User,
  ShoppingBag,
  Zap,
  ArrowUp,
  Heart,
  MapPin,
  Star,
  Package,
  ChevronDown,
} from "lucide-react";

/* ── Data layer (shared with the homepage) ───────────────────── */
import {
  API,
  fetchProductsPage,
  formatPrice,
  calcDiscountPct,
  getWishlist,
  toggleWishlistStorage,
} from "./mobile/mobileHelpers";

/* ── Image resolution (shared with MasonryCard) ──────────────── */
import { getImageUrl } from "../components/MasonryCard";

/* ── Styles: design system first, page-specific second ───────── */
import "../styles/Testpage.css";
import "../styles/LoemartDealsPage.css";

/* ================================================================
   CONSTANTS
   ================================================================ */

const PAGE_SIZE = 40;

// Placeholder used when a deal has no resolvable image —
// same fallback as src/components/MasonryCard.jsx.
const PH = "https://placehold.co/600x500/e8e4dc/b0a89e?text=No+Image";

const ROUTES = {
  home: "/loemart",
  cart: "/cart",
  login: "/login",
  account: "/account",
  search: "/search",
  product: "/product",
  market: "/trending",
};

// TODO: Verify these keys match your real authentication system.
const AUTH_TOKEN_KEYS = [
  "token",
  "buyer_token",
  "auth_token",
  "access_token",
  "lm_token",
  "jwt",
];

const SORT_OPTIONS = [
  { value: "newest", label: "Newest", apiVal: "created_desc" },
  { value: "price_asc", label: "Price: Low to High", apiVal: "price_asc" },
  { value: "price_desc", label: "Price: High to Low", apiVal: "price_desc" },
  { value: "popular", label: "Most Popular", apiVal: "engagement_desc" },
];

/* ================================================================
   HELPERS
   ================================================================ */

function getAuthToken() {
  try {
    for (const key of AUTH_TOKEN_KEYS) {
      const v = localStorage.getItem(key);
      if (v) return v;
    }
  } catch {
    /* storage blocked */
  }
  return null;
}

function isLoggedIn() {
  return !!getAuthToken();
}

function extractProducts(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.products)) return data.products;
  if (Array.isArray(data?.deals)) return data.deals;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.data?.products)) return data.data.products;
  return [];
}

function dedupeById(list) {
  const seen = new Set();
  return list.filter((p) => {
    const key = String(p.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Normalise one deal. The server sends discount_pct and keeps the
 * list price inside attributes.original_price — both are honoured so
 * the discount badge always reflects the real list price.
 */
function normalizeDeal(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = raw.id ?? raw.product_id ?? raw._id ?? raw.uuid;
  if (id == null) return null;

  const price = Number(raw.price ?? raw.current_price ?? raw.amount ?? 0);
  const pct = Number(raw.discount_pct || 0);

  let oldPrice = Number(
    raw.attributes?.original_price ??
      raw.original_price ??
      raw.old_price ??
      raw.list_price ??
      raw.regular_price ??
      0
  );

  // Server gave a % but no list price → derive the list price from it.
  if (oldPrice <= price && pct > 0 && price > 0) {
    oldPrice = Math.round(price / (1 - pct / 100));
  }

  const rating = Number(raw.average_rating ?? raw.rating ?? 0);
  const reviews = Number(raw.reviews_count ?? raw.review_count ?? 0);

  return {
    id,
    title: raw.title ?? raw.name ?? raw.product_name ?? "Untitled Product",
    price,
    oldPrice: oldPrice > price ? oldPrice : 0,
    image: getImageUrl(raw),
    slug: raw.slug ?? raw.product_slug ?? String(id),
    rating: Number.isFinite(rating) && rating > 0 ? Math.min(rating, 5) : 0,
    reviews: Number.isFinite(reviews) && reviews > 0 ? reviews : 0,
    location:
      raw.location?.label ??
      [raw.location_city, raw.location_state].filter(Boolean).join(", ") ??
      "",
    isP2p: Boolean(raw.is_p2p),
    engagement: Number(raw.engagement_score ?? 0),
    created: raw.created_at ? Date.parse(raw.created_at) || 0 : 0,
  };
}

/* ================================================================
   PRESENTATIONAL COMPONENTS
   ================================================================ */

/* ── Star rating (pattern from MasonryCard / homepage) ───────── */
const StarRating = memo(function StarRating({ rating, count }) {
  const r = Number(rating) || 0;
  if (r <= 0) return null;
  const filled = Math.round(r);

  return (
    <div
      className="lm-pcard-rating"
      aria-label={`Rated ${r.toFixed(1)} out of 5`}
    >
      <span className="lm-stars" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star
            key={i}
            size={12}
            strokeWidth={2}
            className={i <= filled ? "on" : ""}
            fill={i <= filled ? "currentColor" : "none"}
          />
        ))}
      </span>
      <span className="lm-rating-num">{r.toFixed(1)}</span>
      {count > 0 && <span className="lm-rating-count">({count})</span>}
    </div>
  );
});

/* ── Deal card — same visual language as homepage product cards ─ */
const DealCard = memo(function DealCard({ product, onClick }) {
  const discount = calcDiscountPct(product.price, product.oldPrice) ?? 0;

  const [wished, setWished] = useState(() => {
    try {
      return getWishlist()
        .map(String)
        .includes(String(product.id));
    } catch {
      return false;
    }
  });

  const handleWish = useCallback(
    (e) => {
      e.stopPropagation();
      setWished(!!toggleWishlistStorage(product.id));
    },
    [product.id]
  );

  const priceLabel = `${formatPrice?.(product.price) ?? `₦${product.price}`}${
    discount > 0 ? ` (${discount}% off)` : ""
  }`;

  return (
    <article
      className="lm-pcard"
      role="button"
      tabIndex={0}
      onClick={() => onClick(product)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick(product);
        }
      }}
      aria-label={`${product.title}, ${priceLabel}`}
    >
      <div className="lm-pcard-img-wrap">
        <img
          className="lm-pcard-img"
          src={product.image || PH}
          alt={product.title}
          loading="lazy"
          decoding="async"
          onError={(e) => {
            const el = e.currentTarget;
            if (el.dataset.fallback) return;
            el.dataset.fallback = "1";
            el.src = PH;
          }}
        />
        {discount > 0 && <span className="lm-pcard-disc">-{discount}%</span>}
        <button
          type="button"
          className={`lm-pcard-heart${wished ? " on" : ""}`}
          onClick={handleWish}
          aria-pressed={wished}
          aria-label={
            wished
              ? `Remove ${product.title} from wishlist`
              : `Add ${product.title} to wishlist`
          }
        >
          <Heart size={15} fill={wished ? "currentColor" : "none"} />
        </button>
        {product.isP2p && (
          <span className="ld-p2p-chip" aria-label="Peer-to-peer listing">
            P2P
          </span>
        )}
        {product.location && (
          <span className="lm-pcard-loc">
            <MapPin size={10} aria-hidden="true" />
            {product.location}
          </span>
        )}
      </div>

      <div className="lm-pcard-body">
        <h3 className="lm-pcard-title">{product.title}</h3>
        <StarRating rating={product.rating} count={product.reviews} />
        <div className="lm-pcard-pricing">
          <span className="lm-pcard-price">
            {formatPrice?.(product.price) ?? `₦${product.price}`}
          </span>
          {product.oldPrice > 0 && (
            <span className="lm-pcard-old">
              {formatPrice?.(product.oldPrice) ?? `₦${product.oldPrice}`}
            </span>
          )}
        </div>
      </div>
    </article>
  );
});

/* ── Skeleton grid ───────────────────────────────────────────── */
function SkelGrid({ count = 12 }) {
  return (
    <div className="lm-pgrid" aria-busy="true" aria-label="Loading deals">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="lm-pcard lm-pcard--skeleton">
          <div className="lm-pcard-img-wrap lm-shimmer" />
          <div className="lm-pcard-body">
            <div
              className="lm-shimmer"
              style={{ height: 14, marginBottom: 8 }}
            />
            <div
              className="lm-shimmer"
              style={{ height: 14, width: "60%" }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Empty / error state ─────────────────────────────────────── */
function StateBlock({ Icon = Package, text, actionLabel, onAction }) {
  return (
    <div className="lm-empty" role={Icon === Package ? undefined : "alert"}>
      <span className="lm-empty-icon" aria-hidden="true">
        <Icon size={26} strokeWidth={1.8} />
      </span>
      <p>{text}</p>
      {actionLabel && (
        <button type="button" className="lm-ghost-btn" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/* ================================================================
   PAGE
   ================================================================ */

export default function LoemartDealsPage() {
  const navigate = useNavigate();

  /* ── state ──────────────────────────────────────────────── */
  const [items, setItems] = useState([]);
  const [source, setSource] = useState("deals"); // "deals" | "fallback"
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [sort, setSort] = useState("newest");
  const [searchQuery, setSearchQuery] = useState("");
  const [showScrollTop, setShowScrollTop] = useState(false);

  const itemsRef = useRef([]);

  /* ── feed URLs ──────────────────────────────────────────── */
  const buildDealsUrl = useCallback((pg = 0, sortVal = "newest") => {
    const params = new URLSearchParams({
      section: "deals",
      limit: String(PAGE_SIZE),
      page: String(pg),
    });
    const apiVal = SORT_OPTIONS.find((s) => s.value === sortVal)?.apiVal;
    if (apiVal && apiVal !== "created_desc") params.set("sort", apiVal);
    return `${API}/homepage?${params}`;
  }, []);

  /* ── apply a page of results ────────────────────────────── */
  const applyPage = useCallback((raw, dataHasMore, append) => {
    const normalized = raw.map(normalizeDeal).filter(Boolean);
    const merged = append
      ? dedupeById([...itemsRef.current, ...normalized])
      : dedupeById(normalized);
    itemsRef.current = merged;
    setItems(merged);
    setHasMore(
      typeof dataHasMore === "boolean"
        ? dataHasMore
        : raw.length >= PAGE_SIZE
    );
  }, []);

  /* ── initial / sorted load, with market-feed fallback ───── */
  const loadFeed = useCallback(
    async (sortVal = "newest") => {
      setLoading(true);
      setError(null);
      setPage(0);
      itemsRef.current = [];
      setItems([]);

      try {
        const res = await fetch(buildDealsUrl(0, sortVal));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setSource("deals");
        applyPage(extractProducts(data), data.hasMore ?? data.meta?.has_more, false);
      } catch (err) {
        // Fallback: real discounted products from the market feed,
        // so the page never dead-ends.
        try {
          const fbRaw = await fetchProductsPage?.(1, PAGE_SIZE);
          const fbArr = extractProducts(fbRaw);
          const discounted = fbArr
            .map(normalizeDeal)
            .filter((p) => p && p.oldPrice > p.price);
          if (!discounted.length) throw err;
          setSource("fallback");
          itemsRef.current = dedupeById(discounted);
          setItems(itemsRef.current);
          setHasMore(false);
        } catch (err2) {
          console.error("[LoemartDealsPage] load failed:", err2);
          setError("Could not load deals. Please try again.");
        }
      } finally {
        setLoading(false);
      }
    },
    [buildDealsUrl, applyPage]
  );

  /* ── load more (deals feed only) ────────────────────────── */
  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || source !== "deals") return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res = await fetch(buildDealsUrl(next, sort));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      applyPage(extractProducts(data), data.hasMore ?? data.meta?.has_more, true);
      setPage(next);
    } catch (err) {
      console.error("[LoemartDealsPage] loadMore:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, source, page, sort, buildDealsUrl, applyPage]);

  /* ── sort switch re-fetches from page 0 ─────────────────── */
  const switchSort = useCallback(
    (val) => {
      if (val === sort) return;
      setSort(val);
      loadFeed(val);
    },
    [sort, loadFeed]
  );

  /* ── mount ──────────────────────────────────────────────── */
  useEffect(() => {
    loadFeed("newest");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── scroll-to-top visibility ───────────────────────────── */
  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 600);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  /* ── client-side sort (idempotent for server-sorted pages) ─ */
  const display = useMemo(() => {
    const out = [...items];
    if (sort === "price_asc") out.sort((a, b) => a.price - b.price);
    else if (sort === "price_desc") out.sort((a, b) => b.price - a.price);
    else if (sort === "popular")
      out.sort((a, b) => b.engagement + b.reviews - (a.engagement + a.reviews));
    return out;
  }, [items, sort]);

  /* ── navigation ─────────────────────────────────────────── */
  const openProduct = useCallback(
    (product) => {
      // Same click-tracking + route the P2P page uses.
      fetch(`${API}/homepage/products/${product.id}/click`, {
        method: "POST",
        keepalive: true,
      }).catch(() => {});
      navigate(`${ROUTES.product}/${product.slug || product.id}`);
    },
    [navigate]
  );

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(
        `${ROUTES.search}?q=${encodeURIComponent(searchQuery.trim())}`
      );
    }
  };

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(ROUTES.home);
  };

  /* ================================================================
     RENDER
     ================================================================ */

  return (
    <div className="lm-test">
      {/* ──────── HEADER ──────── */}
      <header className="lm-header">
        <div className="lm-container lm-header-inner">
          <button
            className="ld-back"
            onClick={goBack}
            aria-label="Go back"
          >
            <ArrowLeft size={20} strokeWidth={2.3} />
          </button>

          <a
            className="lm-logo"
            href={ROUTES.home}
            onClick={(e) => {
              e.preventDefault();
              navigate(ROUTES.home);
            }}
            aria-label="Loemart home"
          >
            Loe<span>mart</span>
          </a>

          <form className="lm-search" role="search" onSubmit={handleSearch}>
            <span className="lm-search-ic" aria-hidden="true">
              <SearchIcon size={16} strokeWidth={2.5} />
            </span>
            <input
              type="search"
              placeholder="Search products, sellers, categories…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search Loemart"
            />
            <button type="submit">Search</button>
          </form>

          <div className="lm-header-actions">
            <button
              className="lm-hdr-btn"
              onClick={() =>
                navigate(isLoggedIn() ? ROUTES.account : ROUTES.login)
              }
              aria-label={isLoggedIn() ? "My account" : "Log in"}
            >
              <User size={18} strokeWidth={2.2} aria-hidden="true" />
              <span>{isLoggedIn() ? "Account" : "Log In"}</span>
            </button>
            <button
              className="lm-hdr-btn"
              onClick={() => navigate(ROUTES.cart)}
              aria-label="Cart"
            >
              <ShoppingBag size={18} strokeWidth={2.2} aria-hidden="true" />
              <span>Cart</span>
            </button>
          </div>
        </div>
      </header>

      {/* ──────── PAGE TITLE ──────── */}
      <section className="ld-hero">
        <div className="lm-container">
          <span className="lm-eyebrow">
            <Zap size={13} strokeWidth={2.4} aria-hidden="true" />
            Real discounts only
          </span>
          <h1>
            Cheap Deals. <em>Under ₦50,000.</em>
          </h1>
          <p>
            Genuine discounts from sellers across Loemart — sorted your
            way, with list prices you can trust.
          </p>
        </div>
      </section>

      {/* ──────── TOOLBAR + GRID ──────── */}
      <section className="lm-section ld-main">
        <div className="lm-container">
          <div className="ld-toolbar">
            <div className="ld-count" aria-live="polite">
              {!loading && !error && display.length > 0 && (
                <>
                  Showing <strong>{display.length}</strong>{" "}
                  {display.length === 1 ? "deal" : "deals"}
                  {source === "deals" && (
                    <span className="ld-under-chip">Under ₦50,000</span>
                  )}
                </>
              )}
            </div>

            {!loading && !error && display.length > 0 && (
              <label className="ld-sort">
                <span className="ld-sort-label">Sort</span>
                <select
                  value={sort}
                  onChange={(e) => switchSort(e.target.value)}
                  aria-label="Sort deals"
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} strokeWidth={2.3} aria-hidden="true" />
              </label>
            )}
          </div>

          {loading && <SkelGrid />}

          {!loading && error && (
            <StateBlock
              Icon={Zap}
              text={error}
              actionLabel="Try again"
              onAction={() => loadFeed(sort)}
            />
          )}

          {!loading && !error && display.length === 0 && (
            <StateBlock
              Icon={Package}
              text="No deals right now — check back soon, sellers add discounts daily."
              actionLabel="Browse Market"
              onAction={() => navigate(ROUTES.market)}
            />
          )}

          {!loading && !error && display.length > 0 && (
            <>
              <div className="lm-pgrid">
                {display.map((p) => (
                  <DealCard key={String(p.id)} product={p} onClick={openProduct} />
                ))}
              </div>

              {hasMore && source === "deals" && (
                <div className="ld-more">
                  <button
                    type="button"
                    className="ld-more-btn"
                    onClick={loadMore}
                    disabled={loadingMore}
                  >
                    {loadingMore ? "Loading…" : "Load more deals"}
                  </button>
                </div>
              )}

              {!hasMore && display.length > 0 && (
                <p className="ld-end">
                  You’ve seen all {display.length} deals
                </p>
              )}
            </>
          )}
        </div>
      </section>

      {/* ──────── FOOTER + PERSISTENT UI ──────── */}
      <Footer />

      <BottomNav />

      <button
        className={`lm-scroll-top${showScrollTop ? " visible" : ""}`}
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        aria-label="Scroll to top"
      >
        <ArrowUp size={20} strokeWidth={2.5} />
      </button>
    </div>
  );
}
