import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Search, Zap, ChevronLeft, ChevronRight } from "lucide-react";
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
   SearchPageDesktop — /0/search on ≥1024px (Switched in
   SearchPage.jsx exactly like HomePage/HomePageDesktop).
   One MIXED grid over both marketplaces (standing directive):
   - P2P public /api/search
   - Loemart Market GET /api/products
   Sorted by relevance (public) or popularity (market). Category
   filters match name/shortDescription/seller on both sides.
   Recent-searches lives in DesktopTopbar (same contract as mobile).
══════════════════════════════════════════════════════════════ */
export default function SearchPageDesktop() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const q = (params.get("q") || "").trim();
  const [sortVal, setSortVal] = useState(params.get("sort") || "relevance");
  const [minPrice, setMinPrice] = useState(params.get("min") || "");
  const [maxPrice, setMaxPrice] = useState(params.get("max") || "");

  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [total, setTotal] = useState(0);

  /* pagination — server-side per marketplace (mirrors mobile page) */
  const [page, setPage] = useState(1);
  const [mktPage, setMktPage] = useState(1);
  const [mktHasMore, setMktHasMore] = useState(false);
  const [publicTotal, setPublicTotal] = useState(0);
  const [mktTotal, setMktTotal] = useState(0);
  const [mktLoaded, setMktLoaded] = useState(false);
  const PAGE_SIZE = 40;

  const [wishIds, setWishIds] = useState(() => new Set(getWishlist()));
  const seenMktRef = useRef(new Set());

  /* keep URL in sync (q already comes from DesktopTopbar's submit) */
  useEffect(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (sortVal) next.set("sort", sortVal);
        else next.delete("sort");
        if (minPrice) next.set("min", minPrice);
        else next.delete("min");
        if (maxPrice) next.set("max", maxPrice);
        else next.delete("max");
        return next;
      },
      { replace: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortVal, minPrice, maxPrice]);

  /* wishlist — localStorage contract (same as mobile pages) */

  const toggleWish = useCallback((pid) => {
    toggleWishlistStorage(String(pid));
    setWishIds(new Set(getWishlist().map(String)));
  }, []);

  const normCat = (s) =>
    (s || "").trim().toLowerCase().replace(/[\s&]+/g, "-").replace(/[^a-z0-9-]/g, "");

  const fetchWithTimeout = (url, opts = {}, ms = 10000) =>
    Promise.race([
      fetch(url, opts),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)),
    ]);

  /* ══ THE MIXED SEARCH ══════════════════════════════════════ */
  const loadPage = useCallback(
    async (pageNum = 1, prevResults = []) => {
      if (!q || q.length < 2) {
        setResults([]);
        setTotal(0);
        setErr("");
        setPublicTotal(0);
        setMktTotal(0);
        setMktHasMore(false);
        setMktLoaded(false);
        setPage(1);
        setMktPage(1);
        return;
      }

      setLoading(true);
      setErr("");

      const lowerQ = q.toLowerCase();
      const catQ = normCat(q);

      const publicPromise = fetchWithTimeout(
        `/api/search?q=${encodeURIComponent(q)}&limit=${PAGE_SIZE}&offset=${
          (pageNum - 1) * PAGE_SIZE
        }`,
        {},
        12000
      )
        .then((r) => {
          if (!r.ok) throw new Error(`Public search HTTP ${r.status}`);
          return r.json();
        })
        .catch((e) => {
          console.warn("P2P public search failed:", e.message);
          return { items: [], total: 0, error: true };
        });

      const marketPromise = pageNum === 1
        ? (async () => {
            try {
              const catRes = await fetchWithTimeout(`${API}/products/categories`);
              const catData = await catRes.json();
              const cats = Array.isArray(catData?.data)
                ? catData.data
                    .map((c) => (typeof c === "string" ? c : c?.name))
                    .filter(Boolean)
                    .sort((a, b) => b.length - a.length)
                : [];
              const match = cats.find((c) => normCat(c) === catQ);
              if (!match) return { products: [], pagination: null };
              const pr = await fetchWithTimeout(
                `${API}/products?category=${encodeURIComponent(
                  match
                )}&limit=${PAGE_SIZE}&page=1&sort=${encodeURIComponent(
                  sortVal === "relevance" ? "popularity" : sortVal
                )}${minPrice ? `&minPrice=${minPrice}` : ""}${
                  maxPrice ? `&maxPrice=${maxPrice}` : ""
                }`
              );
              if (!pr.ok) return { products: [], pagination: null };
              const pd = await pr.json();
              return {
                products: pd?.data?.products ?? [],
                pagination: pd?.data?.pagination ?? null,
              };
            } catch (e) {
              console.warn("Marketplace search failed:", e.message);
              return { products: [], pagination: null };
            }
          })()
        : (async () => {
            const pr = await fetchWithTimeout(
              `${API}/products?limit=${PAGE_SIZE}&page=${pageNum}&sort=${encodeURIComponent(
                sortVal === "relevance" ? "popularity" : sortVal
              )}&minPrice=${encodeURIComponent(
                lowerQ.replace(/[^0-9]/g, "") || "0"
              )}&maxPrice=${encodeURIComponent(
                lowerQ.replace(/[^0-9]/g, "") || "999999999"
              )}`
            );
            if (!pr.ok) return { products: [], pagination: null };
            const pd = await pr.json();
            return {
              products: pd?.data?.products ?? [],
              pagination: pd?.data?.pagination ?? null,
            };
          })();

      const [pub, mkt] = await Promise.all([publicPromise, marketPromise]);
      if (!q) return;

      const publicItems = pub.items ?? [];

      const marketItems = (mkt.products ?? [])
        .filter((p) => {
          const title = (p.title || p.name || "").toLowerCase();
          const seller = (p.seller_name || "").toLowerCase();
          const cat = (p.category || "").toLowerCase();
          return (
            title.includes(lowerQ) || seller.includes(lowerQ) || cat.includes(lowerQ)
          );
        })
        .map((p) => ({ ...p, _market: true }));

      /* public → market → popularity/relevance ranking */
      const ranked = [
        ...publicItems.map((item, idx) => ({ ...item, _rank: idx })),
        ...marketItems.map((item, idx) => ({ ...item, _rank: 50 + idx })),
      ].sort((a, b) => a._rank - b._rank);
      ranked.forEach((r) => delete r._rank);

      setResults(ranked);
      setTotal(ranked.length);
      setPublicTotal(publicItems.length);
      setMktTotal(mkt.pagination?.total ?? marketItems.length);
      setMktHasMore(!!mkt.pagination?.hasMore);
      setMktLoaded(pageNum === 1);
      setPage(pageNum);
      setMktPage(pageNum);

      if (pub.error && marketItems.length === 0 && publicItems.length === 0) {
        setErr("Search failed on both marketplaces. Please try again.");
      } else {
        setErr("");
      }
      setLoading(false);
    },
    [q, sortVal, minPrice, maxPrice]
  );

  useEffect(() => {
    loadPage(1, []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, sortVal]);

  const loadMore = async () => {
    if (!mktHasMore || loading) return;
    const nextPage = page + 1;

    const lowerQ = q.toLowerCase();
    const catQ = normCat(q);

    try {
      const catRes = await fetchWithTimeout(`${API}/products/categories`);
      const catData = await catRes.json();
      const cats = Array.isArray(catData?.data)
        ? catData.data
            .map((c) => (typeof c === "string" ? c : c?.name))
            .filter(Boolean)
            .sort((a, b) => b.length - a.length)
        : [];
      const match = cats.find((c) => normCat(c) === catQ);

      const url = match
        ? `${API}/products?category=${encodeURIComponent(match)}&limit=${PAGE_SIZE}&page=${nextPage}&sort=${encodeURIComponent(
            sortVal === "relevance" ? "popularity" : sortVal
          )}`
        : `${API}/products?limit=${PAGE_SIZE}&page=${nextPage}&sort=${encodeURIComponent(
            sortVal === "relevance" ? "popularity" : sortVal
          )}&minPrice=${encodeURIComponent(
            lowerQ.replace(/[^0-9]/g, "") || "0"
          )}&maxPrice=${encodeURIComponent(
            lowerQ.replace(/[^0-9]/g, "") || "999999999"
          )}`;

      const res = await fetchWithTimeout(url);
      if (!res.ok) return;
      const pd = await res.json();
      const newProducts = pd?.data?.products ?? [];
      const pagination = pd?.data?.pagination ?? null;

      const seen = seenMktRef.current;
      const fresh = newProducts
        .filter((p) => !seen.has(p.id))
        .map((p) => ({ ...p, _market: true }));
      fresh.forEach((p) => seen.add(p.id));

      setResults((prev) => [...prev, ...fresh]);
      setTotal((prev) => prev + fresh.length);
      setMktHasMore(!!pagination?.hasMore);
      setMktPage(nextPage);
      setPage(nextPage);
    } catch (e) {
      console.warn("Load more failed:", e.message);
    }
  };

  /* add-to-cart lives inside SearchMasonryCard (same as mobile);
     it dispatches cart-updated, which DesktopTopbar listens to. */

  const hasQuery = q.length >= 2;

  return (
    <div className="lm-test lsp-page ld-page">
      <DesktopTopbar />

      <main className="lsp-main ld-main">
        <header className="ld-shero">
          <h1 className="ld-shero__title">
            {hasQuery ? (
              <>
                Results for <em>“{q}”</em>
              </>
            ) : (
              <>
                Search <em>Loemart</em>
              </>
            )}
          </h1>
          <p className="ld-shero__sub">
            {hasQuery
              ? "One mixed list from both marketplaces — the public P2P feed and Loemart Market, ranked by relevance."
              : "Search both marketplaces at once — type at least 2 characters in the search bar above."}
          </p>
        </header>

        {/* sort / price — desktop bar */}
        <div className="ld-bar">
          <div className="ld-bar__count">
            {hasQuery
              ? loading
                ? "Searching…"
                : err
                ? "Search failed"
                : total > 0
                ? `${total} result${total !== 1 ? "s" : ""} in total`
                : "No results"
              : " "}
          </div>
          <div className="ld-filters">
            <label>
              Sort by
              <select
                value={sortVal}
                onChange={(e) => setSortVal(e.target.value)}
                aria-label="Sort results"
              >
                <option value="relevance">Relevance</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="newest">Newest</option>
              </select>
            </label>
            <div className="ld-price">
              <input
                type="number"
                inputMode="numeric"
                placeholder="₦ Min"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                aria-label="Minimum price"
              />
              <span>–</span>
              <input
                type="number"
                inputMode="numeric"
                placeholder="₦ Max"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                aria-label="Maximum price"
              />
              <button
                type="button"
                onClick={() => loadPage(1, [])}
                aria-label="Apply price filter"
              >
                Apply
              </button>
            </div>
            {(minPrice || maxPrice) && (
              <button
                type="button"
                className="ld-clear"
                onClick={() => {
                  setMinPrice("");
                  setMaxPrice("");
                }}
              >
                Clear price
              </button>
            )}
          </div>
        </div>

        {err && (
          <div className="ld-state ld-state--error" role="alert">
            {err}
            <br />
            <button type="button" onClick={() => loadPage(1, [])}>
              Try again
            </button>
          </div>
        )}

        {!hasQuery && (
          <div className="ld-state">
            <Search size={34} aria-hidden="true" />
            <p style={{ margin: "10px 0 4px" }}>
              Type at least 2 characters to search — your recent searches are in
              the bar above.
            </p>
          </div>
        )}

        {hasQuery && !loading && !err && results.length === 0 && (
          <div className="ld-state">
            <Zap size={34} aria-hidden="true" />
            <p style={{ margin: "10px 0 4px" }}>
              No results found for “{q}”. Try different keywords.
            </p>
          </div>
        )}

        {(loading || results.length > 0) && (
          <div className="lsp-grid">
            {loading && results.length === 0
              ? Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="ld-sk" />
                ))
              : results.map((item) => (
                  <SearchMasonryCard
                    key={`${item._market ? "mkt" : "pub"}-${item.id}`}
                    product={item}
                    isWished={wishIds.has(String(item.id))}
                    onWishlist={toggleWish}
                    onCartUpdate={() =>
                      window.dispatchEvent(new Event("cart-updated"))
                    }
                  />
                ))}
          </div>
        )}

        {/* per-marketplace pagination */}
        {hasQuery && !loading && !err && mktHasMore && (
          <div className="ld-pagination">
            {page > 1 && (
              <button type="button" onClick={() => loadPage(page - 1)}>
                <ChevronLeft size={16} aria-hidden="true" /> Prev
              </button>
            )}
            <span>
              Page {page}
              {mktTotal > 0
                ? ` · public ${publicTotal} + market ${mktTotal}`
                : ""}
            </span>
            {mktHasMore && (
              <button type="button" onClick={loadMore}>
                Next <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {hasQuery && !loading && !err && page > 1 && !mktHasMore && (
          <div className="ld-pagination">
            <button
              type="button"
              onClick={() => {
                setResults([]);
                setPage(1);
                loadPage(1, []);
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Back to first page
            </button>
            <span>
              Page {page}
              {mktTotal > 0
                ? ` · public ${publicTotal} + market ${mktTotal}`
                : ""}
            </span>
            <button
              type="button"
              onClick={() => {
                setResults([]);
                setPage(1);
                loadPage(1, []);
              }}
            >
              First page <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
