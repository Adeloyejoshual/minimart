import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Zap,
  Star,
  TrendingUp,
  Search,
  Tag,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  Clock,
  ArrowRight,
  Shield,
  Truck,
  CheckCircle2,
} from "lucide-react";
import SearchMasonryCard from "../loemart/SearchMasonryCard";
import Footer from "../components/Footer";
import {
  fetchProductsPage,
  fetchCategories,
  getMidnightWATTimeLeft,
  partitionAdminProductSections,
  getWishlist,
  toggleWishlistStorage,
} from "../loemart/mobile/mobileHelpers";
import "../styles/LoemartSearchPage.css";
import "../styles/LoemartDesktop.css";
import "../styles/MinimartDesktop.css";

/* ══════════════════════════════════════════════════════════════
   MinimartPageDesktop — /minimart on ≥1024px (Switched in
   MinimartPage.jsx exactly like HomePage/HomePageDesktop).
   Professional market home: the site-wide DesktopHeader (rendered by
   App's SiteHeader — no second header here), hero with live
   flash countdown, Flash / Sponsored / Trending sections, and a
   tabbed+chipped catalog with block paging (30×3, same data layer
   as the mobile page: fetchProductsPage + admin section partition).
   Cards = SearchMasonryCard with _market:true (white/orange market
   cards, add-to-cart kept). See-all links switch catalog tabs
   in-page instead of jumping to the mobile-styled /m/search.
══════════════════════════════════════════════════════════════ */

const PAGE_LIMIT = 30;
const PAGES_PER_BLOCK = 3;
const SORT_MODE = "random";

const makeSeed = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

const productKey = (p) =>
  String(p?.id ?? p?.product_id ?? p?._id ?? p?.slug ?? "");

function mergeUnique(prev, incoming) {
  const seen = new Set(prev.map(productKey));
  const out = [...prev];
  for (const item of incoming) {
    const k = productKey(item);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

const SECTION_TABS = [
  { id: "all", label: "All products" },
  { id: "flash", label: "Flash Sale" },
  { id: "sponsored", label: "Sponsored" },
  { id: "trending", label: "Trending" },
];

export default function MinimartPageDesktop() {
  const navigate = useNavigate();

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState("All");
  const [catalogSection, setCatalogSection] = useState("all");
  const [loading, setLoading] = useState(true);
  const [timeLeft, setTimeLeft] = useState({
    hours: "00",
    minutes: "00",
    seconds: "00",
  });

  const [blockIndex, setBlockIndex] = useState(0);
  const [totalProducts, setTotalProducts] = useState(null);
  const [pagesLoaded, setPagesLoaded] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [wishIds, setWishIds] = useState(() => new Set(getWishlist()));

  const nextPageRef = useRef(1);
  const seedRef = useRef(makeSeed());
  const loadingRef = useRef(false);
  const blocksCacheRef = useRef({});
  const apiCategoriesRef = useRef(false);
  const productsRef = useRef([]);

  const canAutoLoad =
    hasMore && pagesLoaded > 0 && pagesLoaded < PAGES_PER_BLOCK && !loading;
  const blockEnded = pagesLoaded >= PAGES_PER_BLOCK || !hasMore;
  const totalBlocks =
    totalProducts != null
      ? Math.max(1, Math.ceil(totalProducts / (PAGE_LIMIT * PAGES_PER_BLOCK)))
      : null;

  /* keep a ref of products for async callbacks */
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  /* flash-sale countdown to midnight WAT */
  useEffect(() => {
    const tick = () => setTimeLeft(getMidnightWATTimeLeft());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  /* cache the current block so Previous is instant */
  useEffect(() => {
    if (loading || products.length === 0) return;
    blocksCacheRef.current[blockIndex] = {
      products,
      pagesLoaded,
      hasMore,
      nextPage: nextPageRef.current,
    };
  }, [products, pagesLoaded, hasMore, loading, blockIndex]);

  const absorbCategories = useCallback((items) => {
    if (apiCategoriesRef.current) return;
    const found = items
      .map((p) => p.category || p.category_name)
      .filter(Boolean);
    if (!found.length) return;
    setCategories((prev) => Array.from(new Set([...prev, ...found])));
  }, []);

  /* load a block (its first 30 products) */
  const loadBlock = useCallback(
    async (b) => {
      window.scrollTo({ top: 0, behavior: "auto" });
      setBlockIndex(b);

      const cached = blocksCacheRef.current[b];
      if (cached?.products?.length > 0) {
        setProducts(cached.products);
        setPagesLoaded(cached.pagesLoaded);
        setHasMore(cached.hasMore);
        nextPageRef.current = cached.nextPage;
        setLoading(false);
        return;
      }

      setProducts([]);
      setPagesLoaded(0);
      setHasMore(true);
      setLoading(true);
      loadingRef.current = true;

      const firstApiPage = b * PAGES_PER_BLOCK + 1;
      nextPageRef.current = firstApiPage;

      try {
        const result = await fetchProductsPage(
          firstApiPage,
          PAGE_LIMIT,
          SORT_MODE,
          seedRef.current
        );
        const incoming = Array.isArray(result?.products) ? result.products : [];

        if (incoming.length === 0) {
          setHasMore(false);
        } else {
          setProducts(mergeUnique([], incoming));
          nextPageRef.current = firstApiPage + 1;
          setPagesLoaded(1);
          setHasMore(result.hasMore);
          if (result.total != null) setTotalProducts(result.total);
          absorbCategories(incoming);
        }
      } catch (err) {
        console.error("Failed to load block:", err);
        setHasMore(false);
      } finally {
        loadingRef.current = false;
        setLoading(false);
      }
    },
    [absorbCategories]
  );

  /* initial load — categories first, then block 0 */
  useEffect(() => {
    let isMounted = true;

    (async () => {
      const apiCategories = await fetchCategories().catch(() => []);
      if (!isMounted) return;
      if (apiCategories?.length > 0) {
        apiCategoriesRef.current = true;
        setCategories(apiCategories);
      }
    })();

    loadBlock(0);

    return () => {
      isMounted = false;
    };
  }, [loadBlock]);

  /* load the next 30 (Load-more button replaces the mobile sentinel) */
  const loadNextApiPage = useCallback(async () => {
    if (loadingRef.current || !hasMore || pagesLoaded >= PAGES_PER_BLOCK)
      return;

    loadingRef.current = true;
    setLoadingMore(true);

    const pageToFetch = nextPageRef.current;

    try {
      const result = await fetchProductsPage(
        pageToFetch,
        PAGE_LIMIT,
        SORT_MODE,
        seedRef.current
      );
      const incoming = Array.isArray(result?.products) ? result.products : [];

      if (incoming.length === 0) {
        setHasMore(false);
      } else {
        const merged = mergeUnique(productsRef.current, incoming);

        if (merged.length === productsRef.current.length) {
          setHasMore(false);
        } else {
          productsRef.current = merged;
          setProducts(merged);
          absorbCategories(incoming);
          nextPageRef.current = pageToFetch + 1;
          setPagesLoaded((n) => n + 1);
          setHasMore(result.hasMore);
        }
      }

      if (result?.total != null) setTotalProducts(result.total);
    } catch (err) {
      console.error("Failed to load more products:", err);
      setHasMore(false);
    } finally {
      setLoadingMore(false);
      loadingRef.current = false;
    }
  }, [hasMore, pagesLoaded, absorbCategories]);

  /* ── pager ── */
  const goNextPage = () => {
    if (loadingRef.current || loadingMore || !hasMore) return;
    loadBlock(blockIndex + 1);
  };

  const goPrevPage = () => {
    if (loadingRef.current || loadingMore || blockIndex === 0) return;
    loadBlock(blockIndex - 1);
  };

  /* ── wishlist (localStorage contract, same as mobile pages) ── */
  const toggleWish = useCallback((pid) => {
    toggleWishlistStorage(String(pid));
    setWishIds(new Set(getWishlist().map(String)));
  }, []);

  const card = (p) => (
    <SearchMasonryCard
      key={productKey(p)}
      product={{ ...p, _market: true }}
      isWished={wishIds.has(productKey(p))}
      onWishlist={toggleWish}
      onCartUpdate={() => window.dispatchEvent(new Event("cart-updated"))}
    />
  );

  /* ── derived data ── */
  const sections = useMemo(
    () => partitionAdminProductSections(products),
    [products]
  );
  const catalogPool = sections?.all?.length ? sections.all : products;

  const sectionPool =
    catalogSection === "all"
      ? catalogPool
      : sections[catalogSection] ?? catalogPool;

  const displayedCatalog = useMemo(
    () =>
      activeCategory === "All"
        ? sectionPool
        : sectionPool.filter(
            (p) => (p.category || p.category_name) === activeCategory
          ),
    [sectionPool, activeCategory] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const flash = (sections.flash || []).slice(0, 10);
  const sponsored = (sections.sponsored || []).slice(0, 8);
  const trending = (sections.trending || []).slice(0, 8);

  const showPager =
    !loading && !loadingMore && products.length > 0 && blockEnded;
  const showEmptyPager =
    !loading && !loadingMore && products.length === 0 && blockIndex > 0;

  const jumpToCatalog = (sectionId) => () => {
    setCatalogSection(sectionId);
    document
      .getElementById("mm-catalog")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const Section = ({ title, icon, tone, sub, onSeeAll, children }) => (
    <section className="ld-section">
      <div className="ld-section__head">
        <div>
          <h2 className="ld-section__title mm-d-title">
            <span className={`mm-d-title__ic mm-d-title__ic--${tone}`}>
              {icon}
            </span>
            {title}
          </h2>
          {sub && <p className="ld-section__sub">{sub}</p>}
        </div>
        {onSeeAll && (
          <button type="button" className="ld-seeall" onClick={onSeeAll}>
            See all in catalog <ChevronRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {children}
    </section>
  );

  return (
    <div className="lm-test ld-page mm-d">
      <main className="ld-main">
        <div className="ld-container">
          {/* ──────── HERO ──────── */}
          <section className="ld-hero">
            <div className="ld-hero__grid">
              <div>
                <div className="ld-hero__eyebrow">
                  <ShoppingBag size={14} aria-hidden="true" /> Minimart Market
                </div>
                <h1 className="ld-hero__title">
                  Everything you need, <em>market prices.</em>
                </h1>
                <p className="ld-hero__sub">
                  Flash deals, sponsored picks and trending products from
                  verified sellers — one cart, escrow-protected checkout,
                  nationwide delivery.
                </p>
                <div className="ld-hero__chips">
                  <button
                    type="button"
                    className="ld-hero__chip"
                    onClick={() => navigate("/0/search")}
                  >
                    <Search size={14} aria-hidden="true" /> Search everything
                  </button>
                  <button
                    type="button"
                    className="ld-hero__chip"
                    onClick={jumpToCatalog("flash")}
                  >
                    <Zap size={14} aria-hidden="true" /> Flash sale
                  </button>
                  <button
                    type="button"
                    className="ld-hero__chip"
                    onClick={() => navigate("/minimart/add")}
                  >
                    <Tag size={14} aria-hidden="true" /> Start selling
                  </button>
                </div>
              </div>
              <div className="ld-hero__panel">
                <div className="ld-stat">
                  <b>
                    {totalProducts != null
                      ? totalProducts.toLocaleString()
                      : "…"}
                  </b>
                  <span>products in the catalog</span>
                </div>
                <div className="ld-stat">
                  <b>{categories.length || "—"}</b>
                  <span>categories to browse</span>
                </div>
                <div className="ld-stat">
                  <b className="mm-d-statcount">
                    {timeLeft.hours}:{timeLeft.minutes}:{timeLeft.seconds}
                  </b>
                  <span>left on today’s flash sale</span>
                </div>
                <div className="ld-stat">
                  <b>Escrow</b>
                  <span>protected checkout on every order</span>
                </div>
              </div>
            </div>
          </section>

          {/* ──────── FLASH SALE ──────── */}
          <Section
            title="Flash Sale"
            tone="flash"
            icon={<Zap size={18} aria-hidden="true" />}
            sub="Lowest prices of the day — ends at midnight WAT"
            onSeeAll={jumpToCatalog("flash")}
          >
            <div className="ld-section__head" style={{ marginBottom: 14 }}>
              <span className="mm-d-countbox">
                <Clock size={14} aria-hidden="true" />
                {timeLeft.hours}:{timeLeft.minutes}:{timeLeft.seconds}
              </span>
            </div>
            {loading ? (
              <div className="ld-grid">
                {Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="ld-sk" />
                ))}
              </div>
            ) : flash.length ? (
              <div className="ld-grid">{flash.map(card)}</div>
            ) : (
              <div className="ld-state">
                No flash deals running right now — check back before midnight.
              </div>
            )}
          </Section>

          {/* ──────── SPONSORED ──────── */}
          <Section
            title="Sponsored Deals"
            tone="sponsor"
            icon={<Star size={18} aria-hidden="true" />}
            sub="Partner offers picked for you"
            onSeeAll={jumpToCatalog("sponsored")}
          >
            {loading ? (
              <div className="ld-grid">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="ld-sk" />
                ))}
              </div>
            ) : sponsored.length ? (
              <div className="ld-grid">{sponsored.map(card)}</div>
            ) : (
              <div className="ld-state">
                No sponsored deals in this block yet.
              </div>
            )}
          </Section>

          {/* ──────── TRENDING ──────── */}
          <Section
            title="Trending Now"
            tone="trend"
            icon={<TrendingUp size={18} aria-hidden="true" />}
            sub="What everyone else is buying"
            onSeeAll={jumpToCatalog("trending")}
          >
            {loading ? (
              <div className="ld-grid">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="ld-sk" />
                ))}
              </div>
            ) : trending.length ? (
              <div className="ld-grid">{trending.map(card)}</div>
            ) : (
              <div className="ld-state">Nothing trending in this block yet.</div>
            )}
          </Section>

          {/* ──────── CATALOG ──────── */}
          <section className="ld-section" id="mm-catalog">
            <div className="ld-section__head">
              <div>
                <h2 className="ld-section__title mm-d-title">
                  <span className="mm-d-title__ic mm-d-title__ic--catalog">
                    <ShoppingBag size={18} aria-hidden="true" />
                  </span>
                  {activeCategory === "All"
                    ? "Explore Catalog"
                    : activeCategory}
                </h2>
                <p className="ld-section__sub">
                  {loading
                    ? "Loading products…"
                    : `${displayedCatalog.length} product${
                        displayedCatalog.length !== 1 ? "s" : ""
                      } in this block`}
                  {totalBlocks ? ` · page ${blockIndex + 1} of ${totalBlocks}` : ""}
                </p>
              </div>
            </div>

            {/* section tabs */}
            <div className="mm-d-tabs" role="tablist" aria-label="Catalog sections">
              {SECTION_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={catalogSection === t.id}
                  className={`mm-d-tab${
                    catalogSection === t.id ? " active" : ""
                  }`}
                  onClick={() => setCatalogSection(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* category chips */}
            <div className="ld-chips" style={{ justifyContent: "flex-start" }}>
              {["All", ...categories].map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`ld-chip${
                    activeCategory === c ? " active" : ""
                  }`}
                  onClick={() => setActiveCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="ld-grid">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="ld-sk" />
                ))}
              </div>
            ) : displayedCatalog.length === 0 ? (
              <div className="ld-state">
                {blockIndex > 0
                  ? "You've reached the end of our catalog 🎉"
                  : "No items found in this section."}
                {activeCategory !== "All" && (
                  <div style={{ marginTop: 12 }}>
                    <button
                      type="button"
                      className="ld-clear"
                      onClick={() => setActiveCategory("All")}
                    >
                      Show full catalog
                    </button>
                  </div>
                )}
                {blockIndex > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="ld-clear"
                      onClick={goPrevPage}
                    >
                      ← Previous page
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="ld-grid">{displayedCatalog.map(card)}</div>
            )}

            {/* load more (batches 2 and 3, same as mobile auto-load) */}
            {!loading && canAutoLoad && (
              <div className="mm-d-more">
                <button
                  type="button"
                  onClick={loadNextApiPage}
                  disabled={loadingMore}
                >
                  {loadingMore
                    ? "Loading…"
                    : `Load ${PAGE_LIMIT} more products`}
                </button>
              </div>
            )}
            {loadingMore && (
              <div className="mm-d-more">
                <span>Loading the next {PAGE_LIMIT}…</span>
              </div>
            )}

            {/* block pager */}
            {(showPager || showEmptyPager) && (
              <div className="ld-pagination">
                <button
                  type="button"
                  onClick={goPrevPage}
                  disabled={blockIndex === 0}
                >
                  <ChevronLeft size={16} aria-hidden="true" /> Previous
                </button>
                <span>
                  Page {blockIndex + 1}
                  {totalBlocks ? ` of ${totalBlocks}` : ""}
                </span>
                <button type="button" onClick={goNextPage} disabled={!hasMore}>
                  Next <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </section>

          {/* ──────── SELLER CTA ──────── */}
          <section className="ld-cta">
            <div>
              <h2>Selling something?</h2>
              <p>
                Reach thousands of buyers across Nigeria — list in minutes,
                get paid through escrow.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate("/minimart/add")}
            >
              Start Selling <ArrowRight size={15} aria-hidden="true" />
            </button>
          </section>

          {/* ──────── TRUST ──────── */}
          <div className="ld-trust">
            <div className="ld-trust__item">
              <Shield size={18} aria-hidden="true" /> Escrow-protected
              payments
            </div>
            <div className="ld-trust__item">
              <ShoppingBag size={18} aria-hidden="true" /> One cart across the
              market
            </div>
            <div className="ld-trust__item">
              <Truck size={18} aria-hidden="true" /> Nationwide delivery
            </div>
            <div className="ld-trust__item">
              <CheckCircle2 size={18} aria-hidden="true" /> Verified sellers
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
