import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Search as SearchIcon,
  User,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  Clock,
  Smartphone,
  Monitor,
  Headphones,
  Shirt,
  Home as HomeIcon,
  ShoppingBasket,
  Sparkles,
  Car,
} from "lucide-react";
import SearchMasonryCard from "./SearchMasonryCard";
import Footer from "../components/Footer";
import {
  API,
  CART_KEY,
  addToSearchHistory,
  clearSearchHistory,
  getSearchHistory,
  getWishlist,
  toggleWishlistStorage,
} from "./mobile/mobileHelpers";
import "../styles/Testpage.css";
import "../styles/LoemartDealsPage.css";
import "../styles/LoemartSearchPage.css";
import "../styles/LoemartCategoryPage.css";

const PAGE_SIZE = 24;

const ROUTES = {
  home: "/loemart",
  cart: "/shop/cart",
  login: "/auth",
  account: "/profile",
  search: "/0/search",
  category: "/0/category",
};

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

const SORTS = [
  { value: "relevance", label: "Relevance" },
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
];

/* The eight Explore Categories tiles — same slugs the Testpage
   section uses, so URLs stay identical across both pages. */
const CATEGORIES = [
  { Icon: Smartphone, label: "Phones & Tablets", slug: "phones" },
  { Icon: Monitor, label: "Computers", slug: "computers" },
  { Icon: Headphones, label: "Electronics", slug: "electronics" },
  { Icon: Shirt, label: "Fashion", slug: "fashion" },
  { Icon: HomeIcon, label: "Home & Living", slug: "home" },
  { Icon: ShoppingBasket, label: "Groceries", slug: "groceries" },
  { Icon: Sparkles, label: "Beauty", slug: "beauty" },
  { Icon: Car, label: "Automotive", slug: "automotive" },
];

/* ── slug → real market category name (substring-tolerant) ────
   Same matching rules the old /search?category= page used. */
const normCat = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const matchCategory = (names, param) => {
  const p = normCat(param);
  if (!p) return null;
  for (const n of names || []) {
    const nn = normCat(n);
    if (
      nn === p ||
      nn.startsWith(`${p} `) ||
      nn.includes(` ${p} `) ||
      p.startsWith(`${nn} `) ||
      p.includes(` ${nn} `)
    ) {
      return n;
    }
  }
  return null;
};

/* Market row → the shared card's shape (source flag `_market` kept) */
const normalizeMarketRow = (raw) => {
  if (!raw || typeof raw !== "object") return null;
  const id = raw.id ?? raw.product_id ?? raw._id ?? raw.uuid;
  if (id == null) return null;
  const price = Number(raw.price ?? 0);
  const orig = Number(
    raw.original_price ?? raw.attributes?.original_price ?? 0
  );
  return {
    ...raw,
    _market: true,
    id,
    title: raw.title ?? raw.name ?? "Untitled Product",
    price,
    original_price: orig,
    attributes: { ...(raw.attributes || {}), original_price: orig },
    location_city: raw.location_city ?? raw.city ?? raw.location?.city ?? null,
    location_state:
      raw.location_state ?? raw.state ?? raw.location?.state ?? null,
    images:
      Array.isArray(raw.images) && raw.images.length
        ? raw.images
        : raw.image || raw.main_image || raw.thumbnail_url
        ? [{ url: raw.image ?? raw.main_image ?? raw.thumbnail_url }]
        : [],
    slug: raw.slug ?? String(id),
  };
};

/* ══════════════════════════════════════════════════════════════
   Explore Categories — /0/category?category=slug
   The new category page the Testpage's Explore Categories tiles
   open. One category at a time from the Loemart Market catalog
   (/api/products?category=…), rendered with the same header,
   search bar + recent-searches dropdown, filters and card grid
   as /0/search. (src/pages/SearchPage.jsx — the previous
   /search?category= page — is intentionally left untouched.)
══════════════════════════════════════════════════════════════ */
export default function CategoryPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const category = (searchParams.get("category") || "").trim();
  const sort = searchParams.get("sort") || "relevance";
  const minPriceParam = searchParams.get("min_price") || "";
  const maxPriceParam = searchParams.get("max_price") || "";

  const activeCat = CATEGORIES.find((c) => c.slug === category) || null;
  const categoryLabel = activeCat
    ? activeCat.label
    : category.replace(/[-_]+/g, " ");

  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(0);
  const [products, setProducts] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [cartCount, setCartCount] = useState(0);
  const [wishedIds, setWishedIds] = useState(
    () => new Set((getWishlist() || []).map(String))
  );
  const [minDraft, setMinDraft] = useState(minPriceParam);
  const [maxDraft, setMaxDraft] = useState(maxPriceParam);
  const abortRef = useRef(null);
  const catNamesRef = useRef(null); // slug → name resolution cache

  /* ── search history (localStorage always; DB when logged in) ─ */
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState([]);
  const historyCloseRef = useRef(null);
  const searchInputRef = useRef(null);

  /* new category / sort / price → back to page 1 */
  useEffect(() => {
    setPage(0);
  }, [category, sort, minPriceParam, maxPriceParam]);

  useEffect(() => {
    setMinDraft(minPriceParam);
    setMaxDraft(maxPriceParam);
  }, [minPriceParam, maxPriceParam]);

  /* ── header cart count (server when logged in, guest mm_cart otherwise) ── */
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

  /* ── category fetch: resolve slug → real name, then browse ── */
  const fetchResults = useCallback(async () => {
    if (!category) {
      setProducts([]);
      setMeta(null);
      setError(null);
      return;
    }
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    const signal = abortRef.current.signal;
    setLoading(true);
    setError(null);

    try {
      // 1) Resolve slug → real category name (once per session).
      if (catNamesRef.current == null) {
        try {
          const cr = await fetch(`${API}/products/categories`, { signal });
          const cj = await cr.json();
          const arr = Array.isArray(cj?.data) ? cj.data : [];
          catNamesRef.current = arr
            .map((x) =>
              typeof x === "string" ? x : x?.name || x?.category || ""
            )
            .filter(Boolean);
        } catch (e) {
          if (e.name === "AbortError") throw e;
          catNamesRef.current = [];
        }
      }

      const hit = matchCategory(catNamesRef.current, category);
      const cat = hit || `%${normCat(category)}%`;

      // 2) Market products for that category.
      const params = new URLSearchParams({
        page: String(page + 1), // market paging is 1-based
        limit: String(PAGE_SIZE),
        category: cat,
      });
      if (sort && sort !== "relevance") params.set("sort", sort);
      if (minPriceParam) params.set("minPrice", minPriceParam);
      if (maxPriceParam) params.set("maxPrice", maxPriceParam);

      const res = await fetch(`${API}/products?${params}`, { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const rows = Array.isArray(json?.data?.products)
        ? json.data.products
        : [];
      const pag = json?.data?.pagination || {};
      setProducts(rows.map(normalizeMarketRow).filter(Boolean));
      setMeta({
        total: typeof pag.total === "number" ? pag.total : rows.length,
        has_more: pag.hasMore === true,
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message);
        setProducts([]);
        setMeta(null);
      }
    } finally {
      setLoading(false);
    }
  }, [category, page, sort, minPriceParam, maxPriceParam]);

  useEffect(() => {
    fetchResults();
    return () => abortRef.current?.abort();
  }, [fetchResults]);

  /* ── interactions ─────────────────────────────────────────── */
  const handleHeaderSearch = (e) => {
    e.preventDefault();
    const t = searchQuery.trim();
    if (!t) return;
    addToSearchHistory(t);
    setHistoryOpen(false);
    navigate(`${ROUTES.search}?q=${encodeURIComponent(t)}`);
  };

  const pickCategory = (slug) => {
    const next = new URLSearchParams(searchParams);
    next.set("category", slug);
    setSearchParams(next);
  };

  /* ── history dropdown ─────────────────────────────────────── */
  const loadHistory = useCallback(async () => {
    const local = getSearchHistory();
    if (!isLoggedIn()) {
      setHistoryItems(local);
      return;
    }
    try {
      const token = getAuthToken();
      const res = await fetch(`${API}/search/history`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("history");
      const data = await res.json();
      const remote = (Array.isArray(data?.history) ? data.history : [])
        .map((h) => (typeof h === "string" ? h : h?.query))
        .filter(Boolean);
      const seen = new Set(remote.map((s) => s.toLowerCase()));
      setHistoryItems(
        [...remote, ...local.filter((s) => !seen.has(s.toLowerCase()))].slice(
          0,
          10
        )
      );
    } catch {
      setHistoryItems(local);
    }
  }, []);

  /* shared open path: cancels the pending blur-close, refreshes the
     list and shows the panel — used by focus AND by clicks anywhere
     on the bar (the icon/padding are spans and don't focus the input) */
  const openHistory = useCallback(() => {
    if (historyCloseRef.current) {
      clearTimeout(historyCloseRef.current);
      historyCloseRef.current = null;
    }
    loadHistory();
    setHistoryOpen(true);
  }, [loadHistory]);

  const pickHistory = (term) => {
    setHistoryOpen(false);
    setSearchQuery(term);
    navigate(`${ROUTES.search}?q=${encodeURIComponent(term)}`);
  };

  const clearAllHistory = () => {
    clearSearchHistory();
    setHistoryItems([]);
    if (isLoggedIn()) {
      const token = getAuthToken();
      fetch(`${API}/search/history`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }).catch(() => {});
    }
  };

  /* warm the list before the first focus (instant dropdown) and
     cancel any pending blur-close on unmount */
  useEffect(() => {
    loadHistory();
    return () => {
      if (historyCloseRef.current) clearTimeout(historyCloseRef.current);
    };
  }, [loadHistory]);

  /* Surface recent searches as soon as the page opens, and dismiss
     the panel on any click outside the search bar. */
  useEffect(() => {
    setHistoryOpen(true);
    const onDocDown = (e) => {
      if (!e.target?.closest?.(".lsp-search-wrap")) setHistoryOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeSort = (e) => {
    const next = new URLSearchParams(searchParams);
    const v = e.target.value;
    if (v && v !== "relevance") next.set("sort", v);
    else next.delete("sort");
    setSearchParams(next);
  };

  const applyPrices = (e) => {
    e.preventDefault();
    const next = new URLSearchParams(searchParams);
    const mn = minDraft.trim();
    const mx = maxDraft.trim();
    if (mn) next.set("min_price", mn);
    else next.delete("min_price");
    if (mx) next.set("max_price", mx);
    else next.delete("max_price");
    setSearchParams(next);
  };

  const clearFilters = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("min_price");
    next.delete("max_price");
    next.delete("sort");
    setSearchParams(next);
  };

  const toggleWish = useCallback((product) => {
    const added = !!toggleWishlistStorage(product?.id);
    const key = String(product?.id);
    setWishedIds((prev) => {
      const next = new Set(prev);
      if (added) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const turnPage = (delta) => {
    setPage((p) => Math.max(0, p + delta));
  };

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(ROUTES.home);
  };

  const hasFilters =
    !!minPriceParam || !!maxPriceParam || sort !== "relevance";

  /* dropdown list: filter by what's being typed, always have a shell
     to render (empty state) so focusing the bar always shows something */
  const historyNeedle = searchQuery.trim().toLowerCase();
  const shownHistory = historyNeedle
    ? historyItems.filter((s) => s.toLowerCase().includes(historyNeedle))
    : historyItems;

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

          {/* Search lives once, in the page bar below — this header
              keeps only navigation (logo / profile / cart). */}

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
              <ShoppingBag size={18} strokeWidth={2.2} aria-hidden="true" />
              <span>Cart</span>
              {cartCount > 0 && (
                <span className="lm-cart-count">{cartCount}</span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ──────── MAIN ──────── */}
      <main className="lsp-main">
        <h1 className="lsp-h1">
          Explore <span>Categories</span>
        </h1>
        <p className="lsp-sub">Browse by what you're looking for.</p>

        <div
          className="lsp-search-wrap"
          onMouseDown={(e) => {
            const tag = e.target.tagName;
            // The icon and padding are spans — clicking them wouldn't
            // focus the input, so focus it (and open recent searches)
            // for any non-input/button click on the bar.
            if (tag === "INPUT" || tag === "BUTTON") return;
            e.preventDefault();
            searchInputRef.current?.focus();
            openHistory();
          }}
        >
          <form className="lsp-search" onSubmit={handleHeaderSearch}>
            <span className="lsp-search-ic" aria-hidden="true">
              <SearchIcon size={18} strokeWidth={2.5} />
            </span>
            <input
              ref={searchInputRef}
              type="search"
              placeholder="Search both marketplaces…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={openHistory}
              onBlur={() => {
                historyCloseRef.current = setTimeout(
                  () => setHistoryOpen(false),
                  160
                );
              }}
              aria-label="Search both marketplaces"
            />
            <button type="submit">Search</button>
          </form>

          {historyOpen && (
            <div className="lsp-history" aria-label="Recent searches">
              <div className="lsp-history__head">
                <span>
                  <Clock size={13} aria-hidden="true" /> Recent searches
                </span>
                {historyItems.length > 0 && (
                  <button type="button" onClick={clearAllHistory}>
                    Clear
                  </button>
                )}
              </div>
              {shownHistory.length === 0 ? (
                <p className="lsp-history__empty">
                  {historyItems.length === 0
                    ? "No recent searches yet — what you search will show up here."
                    : "No recent searches match what you've typed."}
                </p>
              ) : (
                shownHistory.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="lsp-history__item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickHistory(term)}
                  >
                    <Clock size={13} aria-hidden="true" />
                    <span>{term}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* ── the eight categories, always one tap away ── */}
        <div className="lcp-chips">
          {CATEGORIES.map(({ Icon, label, slug }) => (
            <button
              key={slug}
              type="button"
              className={`lcp-chip${slug === category ? " lcp-chip--active" : ""}`}
              onClick={() => pickCategory(slug)}
              aria-pressed={slug === category}
              aria-label={`Browse ${label}`}
            >
              <span className="lcp-chip__ic" aria-hidden="true">
                <Icon size={17} strokeWidth={1.9} />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="lsp-bar">
          <span className="lsp-count">
            {loading
              ? "Loading…"
              : meta
              ? `${meta.total.toLocaleString()} result${
                  meta.total === 1 ? "" : "s"
                }${categoryLabel ? ` in “${categoryLabel}”` : ""}`
              : ""}
          </span>
          <div className="lsp-filters">
            <label>
              Sort
              <select value={sort} onChange={changeSort}>
                {SORTS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <form className="lsp-price" onSubmit={applyPrices}>
              <input
                type="number"
                min="0"
                placeholder="Min ₦"
                value={minDraft}
                onChange={(e) => setMinDraft(e.target.value)}
                aria-label="Minimum price"
              />
              <span>–</span>
              <input
                type="number"
                min="0"
                placeholder="Max ₦"
                value={maxDraft}
                onChange={(e) => setMaxDraft(e.target.value)}
                aria-label="Maximum price"
              />
              <button type="submit">Apply</button>
            </form>
            {hasFilters && (
              <button
                type="button"
                className="lsp-clear"
                onClick={clearFilters}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {loading && (
          <div className="lsp-state" role="status">
            {categoryLabel
              ? `Loading ${categoryLabel}…`
              : "Loading products…"}
          </div>
        )}

        {!loading && error && (
          <div className="lsp-state lsp-state--error" role="alert">
            <p>{error}</p>
            <button type="button" onClick={fetchResults}>
              Retry
            </button>
          </div>
        )}

        {!loading && !error && !category && (
          <div className="lsp-state">
            Choose a category above to start browsing.
          </div>
        )}

        {!loading && !error && category && meta && meta.total === 0 && (
          <div className="lsp-state">
            No products in “{categoryLabel}” yet.
          </div>
        )}

        {!loading && !error && products.length > 0 && (
          <>
            <div className="lsp-grid">
              {products.map((p) => (
                <SearchMasonryCard
                  key={`m:${p.id}`}
                  product={p}
                  isWished={wishedIds.has(String(p.id))}
                  onWishlist={toggleWish}
                  onCartUpdate={refreshCart}
                />
              ))}
            </div>

            <nav className="lsp-pagination" aria-label="Pagination">
              <button
                type="button"
                onClick={() => turnPage(-1)}
                disabled={page === 0}
              >
                <ChevronLeft size={16} aria-hidden="true" /> Previous
              </button>
              <span>Page {page + 1}</span>
              <button
                type="button"
                onClick={() => turnPage(1)}
                disabled={!meta?.has_more}
              >
                Next <ChevronRight size={16} aria-hidden="true" />
              </button>
            </nav>
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
