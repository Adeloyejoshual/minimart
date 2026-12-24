import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Smartphone,
  Shirt,
  Car,
  Home as HomeIcon,
  Sparkles,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import DesktopTopbar from "./desktop/DesktopTopbar";
import SearchMasonryCard from "./SearchMasonryCard";
import Footer from "../components/Footer";
import {
  API,
  getWishlist,
  toggleWishlistStorage,
} from "./mobile/mobileHelpers";
import "../styles/LoemartSearchPage.css";
import "../styles/LoemartDesktop.css";

/* ══════════════════════════════════════════════════════════════
   CategoryPageDesktop — /0/category on ≥1024px (Switched in
   CategoryPage.jsx exactly like HomePage/HomePageDesktop).
   Category-only browse: market endpoint only (public /api/search
   requires q ≥ 2), with slug-name resolution (PR #26) so
   /0/category?category=phones-tablets finds “Phones & Tablets”.
   Testpage tiles link here; category chips row under the hero.
══════════════════════════════════════════════════════════════ */

const ICONS = {
  "phones & tablets": Smartphone,
  electronics: Smartphone,
  fashion: Shirt,
  automotive: Car,
  "home & living": HomeIcon,
  "home & appliances": HomeIcon,
  default: Sparkles,
};

const normCat = (s) =>
  (s || "")
    .trim()
    .toLowerCase()
    .replace(/[\s&]+/g, "-")
    .replace(/[^a-z0-9-]/g, "");

function slugToLabel(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

const PAGE_SIZE = 40;

export default function CategoryPageDesktop() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const slug = (params.get("category") || "").trim();
  const label = useMemo(() => slugToLabel(slug), [slug]);

  const [cats, setCats] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [wishIds, setWishIds] = useState(() => new Set(getWishlist()));
  const catNamesRef = useState(() => new Map())[0]; // slug → API name cache

  /* known chips (slug = normCat(label)) */
  const chips = useMemo(() => {
    const known = [
      "Phones & Tablets",
      "Fashion",
      "Automotive",
      "Home & Living",
      "Electronics",
      "Beauty",
    ];
    const fromApi = cats
      .map((c) => (typeof c === "string" ? c : c?.name))
      .filter(Boolean)
      .filter((c) => !known.some((k) => normCat(k) === normCat(c)))
      .slice(0, 4);
    return [...known, ...fromApi];
  }, [cats]);

  useEffect(() => {
    let alive = true;
    fetch(`${API}/products/categories`)
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        const arr = Array.isArray(d?.data) ? d.data : [];
        setCats(arr);
        arr.forEach((c) => {
          const name = typeof c === "string" ? c : c?.name;
          if (name) catNamesRef.set(normCat(name), name);
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleWish = useCallback((pid) => {
    toggleWishlistStorage(String(pid));
    setWishIds(new Set(getWishlist().map(String)));
  }, []);

  const fetchWithTimeout = (url, opts = {}, ms = 12000) =>
    Promise.race([
      fetch(url, opts),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)),
    ]);

  const loadPage = useCallback(
    async (pageNum = 1) => {
      if (!slug) {
        setProducts([]);
        setTotal(0);
        setErr("");
        setHasMore(false);
        setPage(1);
        return;
      }
      setLoading(true);
      setErr("");
      try {
        const apiCat =
          catNamesRef.get(normCat(slug)) ||
          (cats.length
            ? cats
                .map((c) => (typeof c === "string" ? c : c?.name))
                .filter(Boolean)
                .find((c) => normCat(c) === normCat(slug))
            : null);
        const categoryQ = apiCat || `%${normCat(slug)}%`;
        const res = await fetchWithTimeout(
          `${API}/products?category=${encodeURIComponent(
            categoryQ
          )}&limit=${PAGE_SIZE}&page=${pageNum}`
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const arr = data?.data?.products ?? [];
        const pag = data?.data?.pagination ?? null;
        setProducts(arr);
        setTotal(pag?.total ?? arr.length);
        setHasMore(!!pag?.hasMore);
        setPage(pageNum);
      } catch (e) {
        setErr("Could not load this category. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [slug, cats] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    loadPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  return (
    <div className="lm-test lsp-page ld-page">
      <DesktopTopbar />

      <main className="lsp-main ld-main">
        <header className="ld-shero">
          <h1 className="ld-shero__title">
            {label || "Browse"} <em>Category</em>
          </h1>
          <p className="ld-shero__sub">
            Products from Loemart Market matching “{label}”. Pick another
            category below.
          </p>
        </header>

        {/* category chips */}
        <div className="ld-chips">
          {chips.map((c) => {
            const s = normCat(c);
            const Icon = ICONS[c.toLowerCase()] || ICONS.default;
            return (
              <button
                key={c}
                type="button"
                className={`ld-chip${s === normCat(slug) ? " active" : ""}`}
                onClick={() => navigate(`/0/category?category=${s}`)}
              >
                <span className="ld-chip__ic" aria-hidden="true">
                  <Icon size={15} />
                </span>
                {c}
              </button>
            );
          })}
        </div>

        {/* results bar */}
        <div className="ld-bar">
          <div className="ld-bar__count">
            {loading
              ? "Loading…"
              : err
              ? "Load failed"
              : total > 0
              ? `${total} result${total !== 1 ? "s" : ""} in “${label}”`
              : `No products in “${label}” yet.`}
          </div>
          <div className="ld-filters">
            {!loading && !err && products.length === 0 && (
              <button
                type="button"
                className="ld-clear"
                onClick={() => navigate("/0/search")}
              >
                Browse everything instead
              </button>
            )}
          </div>
        </div>

        {err && (
          <div className="ld-state ld-state--error" role="alert">
            {err}
            <br />
            <button type="button" onClick={() => loadPage(1)}>
              Retry
            </button>
          </div>
        )}

        {(loading || products.length > 0) && (
          <div className="lsp-grid">
            {loading && products.length === 0
              ? Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="ld-sk" />
                ))
              : products.map((p) => (
                  <SearchMasonryCard
                    key={p.id}
                    product={{ ...p, _market: true }}
                    isWished={wishIds.has(String(p.id))}
                    onWishlist={toggleWish}
                    onCartUpdate={() =>
                      window.dispatchEvent(new Event("cart-updated"))
                    }
                  />
                ))}
          </div>
        )}

        {/* pagination */}
        {!loading && !err && (page > 1 || hasMore) && (
          <div className="ld-pagination">
            {page > 1 && (
              <button type="button" onClick={() => loadPage(page - 1)}>
                <ChevronLeft size={16} aria-hidden="true" /> Prev
              </button>
            )}
            <span>Page {page}</span>
            {hasMore && (
              <button type="button" onClick={() => loadPage(page + 1)}>
                Next <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {!loading && !err && total > 0 && (
          <div style={{ textAlign: "center", marginTop: 26 }}>
            <button
              type="button"
              className="ld-clear"
              onClick={() => navigate("/0/search")}
            >
              Search both marketplaces <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
