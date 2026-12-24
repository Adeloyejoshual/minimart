/**
 * src/loemart/LoemartFeaturedPage.jsx
 * Route: /featured  (standalone — destination of the "See all →"
 * button on the homepage "Featured on Loemart Market" section;
 * that button previously went to /trending, a differently-titled
 * page. Regular market links still go to /trending.)
 *
 * Built in the homepage design system (Testpage.css tokens) so the
 * journey feels continuous with the rest of /loemart.
 *
 * Feed: server-side featured flag first — GET /api/products
 * ?featured=true (market.products, p.is_featured = true) — so the
 * page shows genuinely featured stock. If no featured rows exist
 * (or the call fails) it descends to the full market catalog, the
 * same fallback the homepage section uses ("Popular on Loemart
 * Market right now"), then to fetchProductsPage's endpoint chain,
 * so the page never dead-ends. Cards render with the loemart
 * mobile MasonryCard (cart stepper, SVG ratings, rotating promo
 * badges); the default view is mixed.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";

/* ── Components ──────────────────────────────────────────────── */
import Footer from "../components/Footer";
import BottomNav from "../components/BottomNav";

/* ── Icons (lucide-react 0.264 — all verified present) ───────── */
import {
  ArrowLeft,
  Search as SearchIcon,
  User,
  ShoppingBasket,
  Star,
  ArrowUp,
  Package,
  ChevronDown,
} from "lucide-react";

/* ── Data layer (market catalog + shared helpers) ────────────── */
import {
  API,
  CART_KEY,
  fetchProductsPage,
  mixProducts,
  getWishlist,
  toggleWishlistStorage,
} from "./mobile/mobileHelpers";

/* ── loemart product card (cart stepper, SVG ratings, rotating
     promo badges) — the same card the mobile homepage uses ───── */
import MasonryCard from "./mobile/MasonryCard";

/* ── Image resolution helper (shared with MasonryCard) ───────── */
import { getImageUrl } from "../components/MasonryCard";

/* ── Styles: design system first; the ld-* page band styles are
     shared with LoemartDealsPage (same visual language) ──────── */
import "../styles/Testpage.css";
import "../styles/LoemartDealsPage.css";

/* ================================================================
   CONSTANTS
   ================================================================ */

const PAGE_SIZE = 40;

const ROUTES = {
  home: "/loemart",
  cart: "/shop/cart",
  login: "/auth",
  account: "/profile",
  search: "/search",
  market: "/trending",
};

// TODO: Verify these keys match your real authentication system.
// marketplace_token is the key App.jsx writes the buyer session to
// (checked first, like HomePageMobile); legacy keys are fallbacks.
const AUTH_TOKEN_KEYS = [
  "marketplace_token",
  "token",
  "buyer_token",
  "auth_token",
  "access_token",
  "lm_token",
  "lm-token",
  "jwt",
];

/* apiVal = sort key of the market catalog (routes/market SORT_MAP) */
const SORT_OPTIONS = [
  { value: "newest", label: "Newest", apiVal: "newest" },
  { value: "price_asc", label: "Price: Low to High", apiVal: "price_asc" },
  { value: "price_desc", label: "Price: High to Low", apiVal: "price_desc" },
  { value: "popular", label: "Most Popular", apiVal: "views" },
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

function readGuestCount() {
  try {
    const items = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    return Array.isArray(items)
      ? items.reduce((s, i) => s + (Number(i.qty) || 1), 0)
      : 0;
  } catch {
    return 0;
  }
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
 * Normalise one market product for the loemart mobile MasonryCard.
 * Keeps the real list price (attributes.original_price) so the
 * card's discount pill only ever shows a genuine markdown, and
 * maps the market feed's flat seller/location columns onto the
 * shapes the card reads.
 */
function normalizeProduct(raw) {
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
  const listPrice = oldPrice > price ? oldPrice : 0;

  const reviews = Number(raw.reviews_count ?? raw.review_count ?? 0);
  const engagement =
    Number(raw.engagement_score || 0) ||
    Number(raw.view_count || 0) + Number(raw.save_count || 0);

  const locLabel =
    typeof raw.location === "string" && raw.location
      ? raw.location
      : [raw.location_city ?? raw.location?.city,
          raw.location_state ?? raw.location?.state]
          .filter(Boolean)
          .join(", ");

  return {
    ...raw,
    id,
    title: raw.title ?? raw.name ?? raw.product_name ?? "Untitled Product",
    price,
    slug: raw.slug ?? raw.product_slug ?? String(id),
    image: getImageUrl(raw),
    // List price — top-level (mobile card) + attributes.
    original_price: listPrice,
    attributes: { ...(raw.attributes || {}), original_price: listPrice },
    // Location label for the card's 📍 line.
    location: locLabel,
    location_city: raw.location_city ?? raw.location?.city ?? "",
    location_state: raw.location_state ?? raw.location?.state ?? "",
    // Seller → card's VerifiedSeller line.
    seller:
      raw.seller ??
      (raw.seller_name !== undefined || raw.seller_verified !== undefined
        ? {
            name: raw.seller_name,
            verified: Boolean(raw.seller_verified ?? raw.verified),
            avatar: raw.seller_avatar,
          }
        : undefined),
    // Flat fields the toolbar / sort still reads.
    oldPrice: listPrice,
    reviews: Number.isFinite(reviews) && reviews > 0 ? reviews : 0,
    engagement,
  };
}

/* ================================================================
   PRESENTATIONAL COMPONENTS
   ================================================================ */

/* ── Skeleton grid ───────────────────────────────────────────── */
function SkelGrid({ count = 12 }) {
  return (
    <div className="lm-pgrid" aria-busy="true" aria-label="Loading products">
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

export default function LoemartFeaturedPage() {
  const navigate = useNavigate();

  /* ── state ──────────────────────────────────────────────── */
  const [items, setItems] = useState([]);
  // "featured" | "market" | "market-alt" — drives the hero subtitle
  const [source, setSource] = useState("featured");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [sort, setSort] = useState("newest");
  const [searchQuery, setSearchQuery] = useState("");
  const [showScrollTop, setShowScrollTop] = useState(false);

  /* ── header cart count (server when logged in, guest mm_cart otherwise) ─ */
  const [cartCount, setCartCount] = useState(0);

  const refreshCart = useCallback(async () => {
    const token = getAuthToken();
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      const res = await fetch(`${API}/cart`, {
        headers,
        credentials: "include",
      });
      if (!res.ok) {
        setCartCount(readGuestCount());
        return;
      }
      const data = await res.json();
      const items = data?.items ?? data?.data?.items ?? data?.cart ?? [];
      setCartCount(
        Array.isArray(items)
          ? items.reduce(
              (s, i) => s + (Number(i.qty) || Number(i.quantity) || 1),
              0
            )
          : 0
      );
    } catch {
      setCartCount(readGuestCount());
    }
  }, []);

  useEffect(() => {
    refreshCart();
    const onCart = () => {
      if (getAuthToken()) refreshCart();
      else setCartCount(readGuestCount());
    };
    window.addEventListener("cart-updated", onCart);
    return () => window.removeEventListener("cart-updated", onCart);
  }, [refreshCart]);

  /* ── wishlist (localStorage-backed) ─────────────────────── */
  const [wishedIds, setWishedIds] = useState(() => {
    try {
      return new Set(getWishlist().map(String));
    } catch {
      return new Set();
    }
  });

  const handleWishlist = useCallback((product) => {
    const key = String(product?.id ?? "");
    const added = !!toggleWishlistStorage(product?.id);
    setWishedIds((prev) => {
      const next = new Set(prev);
      if (added) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const itemsRef = useRef([]);
  const feedModeRef = useRef(null); // "featured" | "market" | "market-alt"

  /* ── featured-first feed with graceful descent ────────────
     Tier 1: /api/products?featured=true (p.is_featured = true).
       Empty on page 1 just means no featured rows yet → descend.
     Tier 2: the full market catalog (same as the homepage
       section's "Popular on Loemart Market right now" fallback).
     Tier 3: mobileHelpers' endpoint chain (mount-path quirks).
     The first tier that returns page 1 locks, so pagination never
     mixes tiers. ─────────────────────────────────────────── */
  const fetchFeaturedPage = useCallback(async (pg, sortVal) => {
    const apiVal =
      SORT_OPTIONS.find((s) => s.value === sortVal)?.apiVal || "newest";
    const locked = feedModeRef.current;
    let lastErr = null;

    const call = async (extra) => {
      const params = new URLSearchParams({
        page: String(pg),
        limit: String(PAGE_SIZE),
      });
      if (apiVal !== "newest") params.set("sort", apiVal);
      Object.entries(extra).forEach(([k, v]) => params.set(k, v));
      const res = await fetch(`${API}/products?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const raw = extractProducts(json);
      if (!Array.isArray(raw)) throw new Error("bad payload");
      return {
        raw,
        hasMore: json?.data?.pagination?.hasMore ?? raw.length >= PAGE_SIZE,
      };
    };

    // Tier 1 — server-side featured flag.
    if (locked === null || locked === "featured") {
      try {
        const r = await call({ featured: "true" });
        if (r.raw.length > 0 || pg > 1) {
          feedModeRef.current = "featured";
          return { ...r, mode: "featured" };
        }
        // Valid empty on page 1 → fall through to the full catalog.
      } catch (err) {
        lastErr = err;
      }
    }

    // Tier 2 — full market catalog.
    if (locked === null || locked === "market") {
      try {
        const r = await call({});
        feedModeRef.current = "market";
        return { ...r, mode: "market" };
      } catch (err) {
        lastErr = err;
      }
    }

    // Tier 3 — same catalog via mobileHelpers' endpoint chain.
    const fb = await fetchProductsPage(pg, PAGE_SIZE, apiVal);
    const raw = extractProducts(fb);
    if (pg === 1 && !raw.length) {
      throw lastErr || new Error("market feed unavailable");
    }
    feedModeRef.current = "market-alt";
    return { raw, hasMore: Boolean(fb?.hasMore), mode: "market-alt" };
  }, []);

  /* ── apply a page of results (default view is mixed) ─────── */
  const applyPage = useCallback((raw, dataHasMore, append, sortVal = "newest") => {
    const normalized = raw.map(normalizeProduct).filter(Boolean);
    // Mix the default "newest" view like the homepage rails;
    // explicit price/popular sorts keep the server's order.
    const ordered =
      sortVal === "newest" ? mixProducts(normalized) : normalized;
    const merged = append
      ? dedupeById([...itemsRef.current, ...ordered])
      : dedupeById(ordered);
    itemsRef.current = merged;
    setItems(merged);
    setHasMore(
      typeof dataHasMore === "boolean"
        ? dataHasMore
        : raw.length >= PAGE_SIZE
    );
  }, []);

  /* ── initial / sorted load ──────────────────────────────── */
  const loadFeed = useCallback(
    async (sortVal = "newest") => {
      setLoading(true);
      setError(null);
      setPage(1);
      itemsRef.current = [];
      feedModeRef.current = null; // retry the featured tier on sort switch
      setItems([]);

      try {
        const { raw, hasMore: more, mode } = await fetchFeaturedPage(1, sortVal);
        setSource(mode);
        applyPage(raw, more, false, sortVal);
      } catch (err) {
        console.error("[LoemartFeaturedPage] load failed:", err);
        setError("Could not load products. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [fetchFeaturedPage, applyPage]
  );

  /* ── load more (market pagination) ──────────────────────── */
  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const { raw, hasMore: more } = await fetchFeaturedPage(next, sort);
      applyPage(raw, more, true, sort);
      setPage(next);
    } catch (err) {
      console.error("[LoemartFeaturedPage] loadMore:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore, page, sort, fetchFeaturedPage, applyPage]);

  /* ── sort switch re-fetches from page 1 ─────────────────── */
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
    <div className="lm-test lm-test--with-bn">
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
              aria-label={isLoggedIn() ? "Profile" : "Login or register"}
            >
              <User size={18} strokeWidth={2.2} aria-hidden="true" />
              <span>{isLoggedIn() ? "Profile" : "Login or Register"}</span>
            </button>
            <button
              className="lm-hdr-btn lm-cart-btn-wrap"
              onClick={() => navigate(ROUTES.cart)}
              aria-label={`Cart, ${cartCount} items`}
            >
              <ShoppingBasket size={18} strokeWidth={2.2} aria-hidden="true" />
              <span>Cart</span>
              {cartCount > 0 && (
                <span className="lm-cart-count">{cartCount}</span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ──────── PAGE TITLE ──────── */}
      <section className="ld-hero">
        <div className="lm-container">
          <span className="lm-eyebrow">
            <Star size={13} strokeWidth={2.4} aria-hidden="true" />
            From top sellers
          </span>
          <h1>
            Featured on <em>Loemart Market.</em>
          </h1>
          <p>
            {source === "featured"
              ? "Handpicked products from top sellers — sorted your way, with list prices you can trust."
              : "Popular on Loemart Market right now — sorted your way, with list prices you can trust."}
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
                  {display.length === 1 ? "product" : "products"}
                </>
              )}
            </div>

            {!loading && !error && display.length > 0 && (
              <label className="ld-sort">
                <span className="ld-sort-label">Sort</span>
                <select
                  value={sort}
                  onChange={(e) => switchSort(e.target.value)}
                  aria-label="Sort products"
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
              Icon={Star}
              text={error}
              actionLabel="Try again"
              onAction={() => loadFeed(sort)}
            />
          )}

          {!loading && !error && display.length === 0 && (
            <StateBlock
              Icon={Package}
              text="No featured picks right now — check back soon, sellers feature stock daily."
              actionLabel="Browse Market"
              onAction={() => navigate(ROUTES.market)}
            />
          )}

          {!loading && !error && display.length > 0 && (
            <>
              <div className="lm-pgrid">
                {display.map((p) => (
                  <MasonryCard
                    key={String(p.id)}
                    product={p}
                    isWished={wishedIds.has(String(p.id))}
                    onWishlist={() => handleWishlist(p)}
                  />
                ))}
              </div>

              {hasMore && (
                <div className="ld-more">
                  <button
                    type="button"
                    className="ld-more-btn"
                    onClick={loadMore}
                    disabled={loadingMore}
                  >
                    {loadingMore ? "Loading…" : "Load more products"}
                  </button>
                </div>
              )}

              {!hasMore && display.length > 0 && (
                <p className="ld-end">
                  You’ve seen all {display.length} products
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
