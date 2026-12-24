import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import MobileTopBar from '../loemart/mobile/MobileTopBar';
import MobileHeroBanner from '../loemart/mobile/MobileHeroBanner';
import MobileCampaignSpotlight from '../loemart/mobile/MobileCampaignSpotlight';
import MasonryCard from '../loemart/mobile/MasonryCard';
import VariantBottomSheet from '../pages/MarketDetail/VariantBottomSheet';
import Footer from '../components/Footer';
import BottomNav from '../components/BottomNav';
import AuthLoader from '../components/AuthLoader';
import MarketHamburgerMenu from '../components/market/MarketHamburgerMenu';
import { ArrowRight, Shield, ShoppingBag, Truck, CheckCircle2 } from 'lucide-react';
import {
  formatPrice,
  calcDiscountPct,
  primaryImg,
  getProductPath,
  fetchCategories,
  getMidnightWATTimeLeft,
  partitionAdminProductSections,
  fetchProductsPage,
  fetchCampaigns,
} from '../loemart/mobile/mobileHelpers';
import '../styles/Minimart.css';

/* ══════════════════════════════════════════════════════════
   CONFIG
   30 + 30 + 30 = 90 products per page block
══════════════════════════════════════════════════════════ */
const PAGE_LIMIT = 30;
const PAGES_PER_BLOCK = 3;
const BLOCK_SIZE = PAGE_LIMIT * PAGES_PER_BLOCK;
const SORT_MODE = 'random';

const SEARCH_ROUTE = '/m/search';
const CART_ROUTE = '/shop/cart'; // the real cart route in App.jsx

const CART_POLL_MS = 15000;

/* ══════════════════════════════════════════════════════════
   HELPERS
══════════════════════════════════════════════════════════ */
const makeSeed = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

const productKey = (p) =>
  String(p?.id ?? p?.product_id ?? p?._id ?? p?.slug ?? '');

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

function readStore(key) {
  try {
    return localStorage.getItem(key) || sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/* App.jsx stores the buyer session under marketplace_token,
   so it is checked first. Legacy keys remain as fallbacks. */
const AUTH_TOKEN_KEYS = [
  'marketplace_token',
  'token',
  'buyer_token',
  'auth_token',
  'access_token',
  'lm_token',
  'lm-token',
  'jwt',
];

function getAuthToken() {
  for (const k of AUTH_TOKEN_KEYS) {
    const val = readStore(k);
    if (val && val !== 'null' && val !== 'undefined') return val;
  }
  return null;
}

/* Sums item quantities from any of the cart shapes we have seen. */
function extractCartTotal(payload) {
  if (!payload) return 0;
  if (typeof payload === 'number') return payload;

  const sumItems = (items) =>
    items.reduce((sum, item) => {
      const q = Number(item?.quantity ?? item?.qty ?? item?.count ?? 1);
      return sum + (Number.isFinite(q) && q > 0 ? q : 1);
    }, 0);

  if (Array.isArray(payload)) return sumItems(payload);

  if (typeof payload === 'object') {
    const direct =
      payload.total_qty ??
      payload.total_quantity ??
      payload.totalQty ??
      payload.item_count ??
      payload.itemCount ??
      payload.total_items;

    if (direct !== undefined && Number.isFinite(Number(direct))) {
      return Number(direct);
    }

    const items =
      payload.items ||
      payload.data?.items ||
      payload.cart?.items ||
      payload.cart ||
      payload.products;

    if (Array.isArray(items)) return sumItems(items);
  }
  return 0;
}

const LOCAL_CART_KEYS = [
  'mm_cart',
  'lm-cart',
  'lm_cart',
  'cart',
  'loemart_cart',
  'loemart-cart',
  'cart_items',
];

const CART_EVENTS = [
  'cart-updated',
  'cart:updated',
  'cart_updated',
  'cart-changed',
  'cartChanged',
  'storage',
  'focus',
];

/* ══════════════════════════════════════════════════════════
   useCartCount
   Logged-in buyers: the server cart is the source of truth.
   Guests: the local cart. Polls only while the tab is visible.
══════════════════════════════════════════════════════════ */
function useCartCount() {
  const [count, setCount] = useState(0);

  const refreshCart = useCallback(async () => {
    let localCount = 0;

    for (const key of LOCAL_CART_KEYS) {
      try {
        const raw = readStore(key);
        if (!raw) continue;
        const c = extractCartTotal(JSON.parse(raw));
        if (c > localCount) localCount = c;
      } catch {
        /* ignore malformed cart data */
      }
    }

    const token = getAuthToken();

    if (!token) {
      setCount(localCount);
      return;
    }

    try {
      const res = await fetch('/api/cart', {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
      });

      if (res.ok) {
        const json = await res.json();
        const payload = json?.data?.data || json?.data || json?.cart || json;
        setCount(extractCartTotal(payload));
        return;
      }
    } catch {
      /* fall through to local count */
    }

    setCount(localCount);
  }, []);

  useEffect(() => {
    refreshCart();

    CART_EVENTS.forEach((ev) => window.addEventListener(ev, refreshCart));

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') refreshCart();
    }, CART_POLL_MS);

    return () => {
      CART_EVENTS.forEach((ev) => window.removeEventListener(ev, refreshCart));
      clearInterval(interval);
    };
  }, [refreshCart]);

  return { count, refreshCart };
}

/* ══════════════════════════════════════════════════════════
   STYLES
══════════════════════════════════════════════════════════ */
const sectionCardStyle = {
  margin: 12,
  padding: 14,
  background: '#fff',
  borderRadius: 16,
  boxShadow: '0 6px 24px rgba(17,17,17,0.07), 0 1px 3px rgba(17,17,17,0.04)',
  border: '1px solid rgba(17,17,17,0.04)',
};

const sectionHeaderStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 12,
};

const hScrollStyle = {
  display: 'flex',
  gap: 10,
  overflowX: 'auto',
  paddingBottom: 4,
  scrollbarWidth: 'none',
  WebkitOverflowScrolling: 'touch',
};

const seeAllBtnStyle = {
  background: '#fff4eb',
  border: '1px solid rgba(255,96,0,0.18)',
  color: '#ff6000',
  fontWeight: 800,
  fontSize: '0.75rem',
  padding: '5px 12px',
  borderRadius: 999,
  cursor: 'pointer',
};

const railCardStyle = {
  flex: '0 0 148px',
  width: 148,
  cursor: 'pointer',
  background: '#fff',
  borderRadius: 12,
  border: '1px solid #eef0f4',
  overflow: 'hidden',
  boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
};

const pagerBtnBase = {
  borderRadius: 12,
  padding: '13px 20px',
  fontWeight: 900,
  fontSize: '0.9rem',
  transition: 'all 0.2s ease',
};

/* ══════════════════════════════════════════════════════════
   SMALL COMPONENTS
══════════════════════════════════════════════════════════ */
function InlineSpinner({ label = 'Loading 30 more products…' }) {
  return (
    <div
      role="status"
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        padding: '24px 0',
        minHeight: 80,
        gap: 10,
      }}
    >
      <div
        style={{
          width: 30,
          height: 30,
          border: '3px solid #e9ecef',
          borderTop: '3px solid #ff6000',
          borderRadius: '50%',
          animation: 'lm-auth-spin .7s linear infinite',
        }}
      />
      <span style={{ color: '#888', fontSize: '0.82rem', fontWeight: 600 }}>
        {label}
      </span>
    </div>
  );
}

/* One rail component replaces the three copy-pasted sections. */
function ProductRail({ title, items, onItemClick, onSeeAll, seeAllLabel = 'View All', headerExtra, limit }) {
  if (!items || items.length === 0) return null;
  const visible = limit ? items.slice(0, limit) : items;

  return (
    <section className="mdp-psec" style={sectionCardStyle}>
      <div style={sectionHeaderStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {title}
          {headerExtra}
        </div>
        <button type="button" onClick={onSeeAll} style={seeAllBtnStyle}>
          {seeAllLabel}
        </button>
      </div>

      <div style={hScrollStyle}>
        {visible.map((item) => {
          const imgUrl = primaryImg(item.primaryImg || item.images || item.image_url, item);
          const price = item.price ?? item.selling_price ?? item.sale_price;
          const oldPrice =
            item.oldPrice ?? item.old_price ?? item.original_price ?? item.regular_price;
          const discount = calcDiscountPct(price, oldPrice);
          const name = item.title || item.name || 'Product';

          return (
            <div
              key={productKey(item)}
              role="button"
              tabIndex={0}
              onClick={() => onItemClick(item)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onItemClick(item);
                }
              }}
              className="mm-rail-card"
              style={railCardStyle}
            >
              <div
                style={{
                  width: '100%',
                  aspectRatio: '1/1',
                  background: '#f8f9fc',
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 6,
                  boxSizing: 'border-box',
                }}
              >
                <img
                  src={imgUrl}
                  alt={name}
                  loading="lazy"
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                />
                {discount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: 6,
                      left: 6,
                      background: '#ff6000',
                      color: '#fff',
                      fontSize: '0.62rem',
                      fontWeight: 900,
                      padding: '2px 5px',
                      borderRadius: 4,
                    }}
                  >
                    -{discount}%
                  </span>
                )}
              </div>
              <div style={{ padding: '8px 10px' }}>
                <p
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    margin: '0 0 4px',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    color: '#111',
                  }}
                >
                  {name}
                </p>
                <p style={{ fontSize: '0.85rem', fontWeight: 900, color: '#ff6000', margin: 0 }}>
                  {formatPrice(price)}
                </p>
                {discount > 0 && (
                  <p
                    style={{
                      fontSize: '0.68rem',
                      color: '#999',
                      textDecoration: 'line-through',
                      margin: '2px 0 0',
                    }}
                  >
                    {formatPrice(oldPrice)}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const sectionTitleStyle = { fontSize: '0.95rem', fontWeight: 800, color: '#111' };

/* ══════════════════════════════════════════════════════════
   PAGE
══════════════════════════════════════════════════════════ */
export default function HomePageMobile({ user }) {
  const navigate = useNavigate();
  const { count: cartCount, refreshCart } = useCartCount();
  const [isMarketMenuOpen, setIsMarketMenuOpen] = useState(false);

  const [products, setProducts] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [categories, setCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [timeLeft, setTimeLeft] = useState({ hours: '00', minutes: '00', seconds: '00' });

  const [blockIndex, setBlockIndex] = useState(0);
  const [totalProducts, setTotalProducts] = useState(null);
  const [pagesLoaded, setPagesLoaded] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const nextPageRef = useRef(1);
  const seedRef = useRef(makeSeed());
  const loadingRef = useRef(false);
  const sentinelRef = useRef(null);
  const blocksCacheRef = useRef({});
  const apiCategoriesRef = useRef(false);
  const productsRef = useRef([]);

  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(160);

  const [variantProduct, setVariantProduct] = useState(null);
  const [isVariantSheetOpen, setIsVariantSheetOpen] = useState(false);

  /* Auto-load runs for batches 2 and 3 only, then the pager takes over. */
  const canAutoLoad =
    hasMore && pagesLoaded > 0 && pagesLoaded < PAGES_PER_BLOCK && !loading;

  const blockEnded = pagesLoaded >= PAGES_PER_BLOCK || !hasMore;

  const totalBlocks =
    totalProducts != null ? Math.max(1, Math.ceil(totalProducts / BLOCK_SIZE)) : null;

  /* ── keep a ref of products for async callbacks ── */
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  /* ── measure sticky header ── */
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;

    const measure = () => {
      const h = el.offsetHeight;
      if (h > 0) setHeaderHeight(h);
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [initialLoaded]);

  /* ── flash sale countdown ── */
  useEffect(() => {
    const tick = () => setTimeLeft(getMidnightWATTimeLeft());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  /* ── scroll-to-top button visibility ── */
  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 500);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /* ── cache the current block so Previous is instant ── */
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
    const found = items.map((p) => p.category || p.category_name).filter(Boolean);
    if (!found.length) return;
    setCategories((prev) => Array.from(new Set([...prev, ...found])));
  }, []);

  /* ── load a block (its first 30 products) ── */
  const loadBlock = useCallback(
    async (b) => {
      window.scrollTo({ top: 0, behavior: 'auto' });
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
        console.error('Failed to load block:', err);
        setHasMore(false);
      } finally {
        loadingRef.current = false;
        setLoading(false);
        setInitialLoaded(true);
      }
    },
    [absorbCategories]
  );

  /* ── initial load ── */
  useEffect(() => {
    let isMounted = true;

    (async () => {
      const [rawCampaigns, apiCategories] = await Promise.all([
        fetchCampaigns().catch(() => []),
        fetchCategories().catch(() => []),
      ]);
      if (!isMounted) return;

      setCampaigns(Array.isArray(rawCampaigns) ? rawCampaigns : []);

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

  /* ── load the next 30 ── */
  const loadNextApiPage = useCallback(async () => {
    if (loadingRef.current || !hasMore || pagesLoaded >= PAGES_PER_BLOCK) return;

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
      console.error('Failed to load more products:', err);
      setHasMore(false);
    } finally {
      setLoadingMore(false);
      loadingRef.current = false;
    }
  }, [hasMore, pagesLoaded, absorbCategories]);

  /* ── infinite scroll sentinel (30 → 60 → 90) ── */
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && canAutoLoad && !loadingRef.current && !loadingMore) {
          loadNextApiPage();
        }
      },
      { rootMargin: '350px', threshold: 0 }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadNextApiPage, canAutoLoad, loadingMore]);

  /* ── handlers ── */
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const goNextPage = () => {
    if (loadingRef.current || loadingMore || !hasMore) return;
    loadBlock(blockIndex + 1);
  };

  const goPrevPage = () => {
    if (loadingRef.current || loadingMore || blockIndex === 0) return;
    loadBlock(blockIndex - 1);
  };

  const handleProductClick = useCallback(
    (item) => {
      let variants = item?.variants || [];
      if (typeof variants === 'string') {
        try {
          variants = JSON.parse(variants);
        } catch {
          variants = [];
        }
      }

      if (Array.isArray(variants) && variants.length > 1) {
        setVariantProduct(item);
        setIsVariantSheetOpen(true);
      } else {
        navigate(getProductPath(item));
      }
    },
    [navigate]
  );

  const handleCartNavigate = useCallback(() => navigate(CART_ROUTE), [navigate]);

  const handleSearchNavigate = useCallback(
    (query = '') => {
      navigate(query ? `${SEARCH_ROUTE}?q=${encodeURIComponent(query)}` : SEARCH_ROUTE);
    },
    [navigate]
  );

  const goSearchFilter = (filter) => () => navigate(`${SEARCH_ROUTE}?filter=${filter}`);

  const openMarketMenu = useCallback(() => setIsMarketMenuOpen(true), []);
  const closeMarketMenu = useCallback(() => setIsMarketMenuOpen(false), []);

  /* ── derived data ── */
  const sections = useMemo(() => partitionAdminProductSections(products), [products]);

  const catalogPool = sections?.all?.length ? sections.all : products;

  const displayedCatalog = useMemo(
    () =>
      activeCategory === 'All'
        ? catalogPool
        : catalogPool.filter((p) => (p.category || p.category_name) === activeCategory),
    [catalogPool, activeCategory]
  );

  const showPager = !loading && !loadingMore && products.length > 0 && blockEnded;
  const showEmptyPager = !loading && !loadingMore && products.length === 0 && blockIndex > 0;

  if (!initialLoaded) return <AuthLoader />;

  return (
    <div
      className="home-page-mobile-wrapper mm-mp"
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg, #fff1e6 0%, #f5f5f7 240px)',
        paddingTop: headerHeight,
        /* flush footer above the fixed BottomNav (52px item + 1px border),
           same formula as .lm-test--with-bn — was 80px, which left a
           white gap above the nav */
        paddingBottom: 'calc(53px + env(safe-area-inset-bottom, 0px))',
        overflowX: 'clip',
      }}
    >
      <MobileTopBar
        ref={headerRef}
        categories={categories}
        activeCategory={activeCategory}
        onSelectCategory={setActiveCategory}
        cartCount={cartCount}
        onSearchClick={() => handleSearchNavigate()}
        onCartClick={handleCartNavigate}
        onOpenDrawer={openMarketMenu}
      />

      <MarketHamburgerMenu
        open={isMarketMenuOpen}
        onClose={closeMarketMenu}
        user={user}
      />

      <MobileHeroBanner />

      {(campaigns.length > 0 || sections.campaign.length > 0) && (
        <MobileCampaignSpotlight
          campaign={campaigns[0] || null}
          products={sections.campaign}
          onOpenVariantSheet={handleProductClick}
        />
      )}

      <ProductRail
        title={
          <span style={{ color: '#ff6000', fontWeight: 900, fontSize: '1.05rem', letterSpacing: '-0.3px' }}>
            ⚡ FLASH SALE
          </span>
        }
        headerExtra={
          <div
            className="mm-flash-pill"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              background: 'linear-gradient(135deg, #2a2a2e, #0b0b0c)',
              color: '#fff',
              padding: '4px 9px',
              borderRadius: 999,
              fontSize: '0.72rem',
              fontWeight: 800,
              fontVariantNumeric: 'tabular-nums',
              boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
            }}
          >
            <span className="mm-flash-dot" aria-hidden="true" />
            <span>{timeLeft.hours}</span>:<span>{timeLeft.minutes}</span>:<span>{timeLeft.seconds}</span>
          </div>
        }
        items={sections.flash}
        limit={10}
        seeAllLabel="See All >"
        onSeeAll={goSearchFilter('flash')}
        onItemClick={handleProductClick}
      />

      <ProductRail
        title={<span style={sectionTitleStyle}>⭐ Sponsored Deals</span>}
        items={sections.sponsored}
        onSeeAll={goSearchFilter('sponsored')}
        onItemClick={handleProductClick}
      />

      <ProductRail
        title={<span style={sectionTitleStyle}>🔥 Trending Now</span>}
        items={sections.trending}
        onSeeAll={goSearchFilter('trending')}
        onItemClick={handleProductClick}
      />

      {/* ─── CATALOG ─── */}
      <div style={{ padding: '0 12px', marginTop: 16 }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 900, margin: '0 0 12px', color: '#111' }}>
          {activeCategory === 'All' ? 'Explore Catalog' : activeCategory}
        </h3>

        {loading ? (
          <AuthLoader />
        ) : displayedCatalog.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 20px', background: '#fff', borderRadius: 14 }}>
            <p style={{ fontSize: '0.9rem', color: '#666', margin: 0 }}>
              {blockIndex > 0
                ? "You've reached the end of our catalog 🎉"
                : 'No items found in this section.'}
            </p>

            {activeCategory !== 'All' && (
              <button
                type="button"
                onClick={() => setActiveCategory('All')}
                style={{
                  marginTop: 12,
                  background: '#ff6000',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 16px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Show full catalog
              </button>
            )}

            {blockIndex > 0 && (
              <button
                type="button"
                onClick={goPrevPage}
                style={{
                  marginTop: 12,
                  marginLeft: 8,
                  background: '#fff',
                  color: '#ff6000',
                  border: '2px solid #ff6000',
                  borderRadius: 8,
                  padding: '8px 16px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                ← Previous Page
              </button>
            )}
          </div>
        ) : (
          <div
            className="pr-masonry"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}
          >
            {displayedCatalog.map((product) => (
              <MasonryCard
                key={productKey(product)}
                product={product}
                onOpenVariantSheet={handleProductClick}
              />
            ))}
          </div>
        )}

        {loadingMore && <InlineSpinner />}

        <div
          ref={sentinelRef}
          style={{ height: canAutoLoad ? 20 : 0, width: '100%', pointerEvents: 'none' }}
          aria-hidden="true"
        />

        {(showPager || showEmptyPager) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '28px 0 12px',
            }}
          >
            <button
              type="button"
              onClick={goPrevPage}
              disabled={blockIndex === 0}
              style={{
                ...pagerBtnBase,
                flex: 1,
                background: '#fff',
                color: blockIndex === 0 ? '#bbb' : '#ff6000',
                border: `2px solid ${blockIndex === 0 ? '#e5e5e5' : '#ff6000'}`,
                cursor: blockIndex === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              ← Previous
            </button>

            <span
              style={{
                flex: '0 0 auto',
                fontSize: '0.8rem',
                fontWeight: 800,
                color: '#555',
                textAlign: 'center',
                minWidth: 70,
              }}
            >
              Page {blockIndex + 1}
              {totalBlocks ? ` of ${totalBlocks}` : ''}
            </span>

            <button
              type="button"
              onClick={goNextPage}
              disabled={!hasMore}
              style={{
                ...pagerBtnBase,
                flex: 1,
                background: hasMore ? 'linear-gradient(135deg, #ff7a1a, #ff6000)' : '#ddd',
                color: '#fff',
                border: 'none',
                boxShadow: hasMore ? '0 4px 16px rgba(255,96,0,0.3)' : 'none',
                cursor: hasMore ? 'pointer' : 'not-allowed',
              }}
            >
              Next Page →
            </button>
          </div>
        )}
      </div>

      {/* ─── SELLER CTA + TRUST STRIP (premium page ending) ─── */}
      <section className="mm-cta">
        <span className="mm-cta__badge">SELL ON LOEMART MARKET</span>
        <h3>Selling something? Reach thousands of buyers across Lagos.</h3>
        <p>List in minutes — get paid safely with escrow.</p>
        <button type="button" className="mm-cta__btn" onClick={() => navigate('/minimart/add')}>
          Start selling <ArrowRight size={16} />
        </button>
      </section>

      <div className="mm-trust">
        <div className="mm-trust__item">
          <Shield size={16} />
          <span>Escrow-protected payments</span>
        </div>
        <div className="mm-trust__item">
          <ShoppingBag size={16} />
          <span>One cart across the market</span>
        </div>
        <div className="mm-trust__item">
          <Truck size={16} />
          <span>Nationwide delivery</span>
        </div>
        <div className="mm-trust__item">
          <CheckCircle2 size={16} />
          <span>Verified sellers</span>
        </div>
      </div>

      <Footer />
      <BottomNav />


      <button
        type="button"
        onClick={scrollToTop}
        aria-label="Scroll to top"
        tabIndex={showScrollTop ? 0 : -1}
        style={{
          position: 'fixed',
          bottom: 150,
          right: 18,
          zIndex: 900,
          width: 46,
          height: 46,
          borderRadius: '50%',
          border: 'none',
          background: 'linear-gradient(135deg, #ff7a1a, #ff6000)',
          color: '#fff',
          boxShadow: '0 10px 24px rgba(255,96,0,0.35)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '1.3rem',
          fontWeight: 900,
          opacity: showScrollTop ? 1 : 0,
          pointerEvents: showScrollTop ? 'auto' : 'none',
          transform: showScrollTop ? 'translateY(0)' : 'translateY(16px)',
          transition: 'opacity 0.3s ease, transform 0.3s ease',
        }}
      >
        ↑
      </button>

      <VariantBottomSheet
        isOpen={isVariantSheetOpen}
        onClose={() => {
          setIsVariantSheetOpen(false);
          refreshCart();
        }}
        product={variantProduct}
      />

      <style>{`
        @keyframes lm-auth-spin {
          to { transform: rotate(360deg); }
        }
        @keyframes mm-mp-pulse {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.7); opacity: 0.45; }
        }
      `}</style>
    </div>
  );
}
