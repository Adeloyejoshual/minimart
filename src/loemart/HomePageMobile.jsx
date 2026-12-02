import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import MobileTopBar from '../loemart/mobile/MobileTopBar';
import MobileHeroBanner from '../loemart/mobile/MobileHeroBanner';
import MobileCampaignSpotlight from '../loemart/mobile/MobileCampaignSpotlight';
import MasonryCard from '../loemart/mobile/MasonryCard';
import VariantBottomSheet from '../pages/MarketDetail/VariantBottomSheet';
import FloatingCartButton from '../components/FloatingCartButton';
import Footer from '../components/Footer';
import BottomNav from '../components/BottomNav';
import AuthLoader from '../components/AuthLoader';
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
   PAGINATION: 30 + 30 + 30 = 90 items per Page Block
══════════════════════════════════════════════════════════ */
const PAGE_LIMIT = 30;
const PAGES_PER_BLOCK = 3;
const BLOCK_SIZE = PAGE_LIMIT * PAGES_PER_BLOCK; // 90 items
const SORT_MODE = 'newest';
const SEARCH_ROUTE = '/m/search';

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

function getAuthToken() {
  const keys = ['token', 'buyer_token', 'auth_token', 'access_token', 'lm_token', 'lm-token', 'jwt'];
  for (const k of keys) {
    const val = localStorage.getItem(k) || sessionStorage.getItem(k);
    if (val) return val;
  }
  return null;
}

function useCartCount() {
  const [count, setCount] = useState(0);

  const refreshCart = useCallback(async () => {
    try {
      const token = getAuthToken();
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/cart', { headers, credentials: 'include' });
      if (res.ok) {
        const json = await res.json();
        const payload = json?.data?.data || json?.data || {};
        const total = payload.total_qty ?? payload.item_count ?? (Array.isArray(payload.items) ? payload.items.length : 0);
        setCount(Number(total) || 0);
        return;
      }
      setCount(0);
    } catch {
      setCount(0);
    }
  }, []);

  useEffect(() => {
    refreshCart();
    window.addEventListener('cart-updated', refreshCart);
    window.addEventListener('storage', refreshCart);
    return () => {
      window.removeEventListener('cart-updated', refreshCart);
      window.removeEventListener('storage', refreshCart);
    };
  }, [refreshCart]);

  return { count, refreshCart };
}

function InlineSpinner({ label = 'Loading 30 more products…' }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '24px 0', gap: 10 }}>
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
      <span style={{ color: '#888', fontSize: '0.82rem', fontWeight: 600 }}>{label}</span>
    </div>
  );
}

const sectionCardStyle = {
  margin: 12,
  padding: 14,
  background: '#fff',
  borderRadius: 14,
  boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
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
  background: 'none',
  border: 'none',
  color: '#ff6000',
  fontWeight: 800,
  fontSize: '0.8rem',
  cursor: 'pointer',
};

export default function HomePageMobile() {
  const navigate = useNavigate();
  const { count: cartCount, refreshCart } = useCartCount();

  const [products, setProducts] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [categories, setCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState('All');
  const [loading, setLoading] = useState(true);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [timeLeft, setTimeLeft] = useState({ hours: '00', minutes: '00', seconds: '00' });

  const [blockIndex, setBlockIndex] = useState(0); // 0 = Items 1-90; 1 = Items 91-180
  const [totalProducts, setTotalProducts] = useState(null);
  const [pagesLoaded, setPagesLoaded] = useState(0); // 1 = 30, 2 = 60, 3 = 90
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const nextPageRef = useRef(1);
  const seedRef = useRef(makeSeed());
  const loadingRef = useRef(false);
  const sentinelRef = useRef(null);
  const blocksCacheRef = useRef({});
  const productsRef = useRef([]);

  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(160);

  const [selectedProductForVariant, setSelectedProductForVariant] = useState(null);
  const [isVariantSheetOpen, setIsVariantSheetOpen] = useState(false);

  // Auto-load runs ONLY during batches 1 and 2 (STOPS after batch 3 of 30)
  const canAutoLoad = hasMore && pagesLoaded > 0 && pagesLoaded < PAGES_PER_BLOCK && !loading;

  // Block finishes when 90 items (3 batches of 30) are loaded OR server has no more
  const blockEnded = pagesLoaded >= PAGES_PER_BLOCK || !hasMore;
  const totalBlocks = totalProducts != null ? Math.max(1, Math.ceil(totalProducts / BLOCK_SIZE)) : null;

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => {
      const h = el.offsetHeight;
      if (h > 0) setHeaderHeight(h);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [initialLoaded]);

  useEffect(() => {
    const tick = () => setTimeLeft(getMidnightWATTimeLeft());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 500);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /* ── Load a full block (Starts with first 30 products) ── */
  const loadBlock = useCallback(async (b) => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setBlockIndex(b);

    if (blocksCacheRef.current[b]?.products?.length > 0) {
      const cached = blocksCacheRef.current[b];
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

    // Block 0 => Page 1 (1st 30); Block 1 => Page 4 (1st 30 of second 90); etc.
    const firstApiPage = b * PAGES_PER_BLOCK + 1;
    nextPageRef.current = firstApiPage;

    try {
      const result = await fetchProductsPage(firstApiPage, PAGE_LIMIT, SORT_MODE, seedRef.current);
      const incoming = Array.isArray(result?.products) ? result.products : [];

      if (incoming.length === 0) {
        setProducts([]);
        setPagesLoaded(0);
        setHasMore(false);
      } else {
        const uniqueItems = mergeUnique([], incoming);
        setProducts(uniqueItems);
        nextPageRef.current = firstApiPage + 1;
        setPagesLoaded(1);
        setHasMore(result.hasMore);
        if (result.total != null) setTotalProducts(result.total);
      }
    } catch (err) {
      console.error('Failed to load block:', err);
      setHasMore(false);
    } finally {
      loadingRef.current = false;
      setLoading(false);
      setInitialLoaded(true);
    }
  }, []);

  useEffect(() => {
    fetchCampaigns().then((res) => setCampaigns(Array.isArray(res) ? res : []));
    fetchCategories().then((res) => {
      if (res && res.length) setCategories(res);
    });
    loadBlock(0);
  }, [loadBlock]);

  /* ── Load next 30 items (+30 on scroll) ── */
  const loadNextApiPage = useCallback(async () => {
    if (loadingRef.current || !hasMore || pagesLoaded >= PAGES_PER_BLOCK) return;
    loadingRef.current = true;
    setLoadingMore(true);

    const pageToFetch = nextPageRef.current;

    try {
      const result = await fetchProductsPage(pageToFetch, PAGE_LIMIT, SORT_MODE, seedRef.current);
      const incoming = Array.isArray(result?.products) ? result.products : [];

      if (incoming.length === 0) {
        setHasMore(false);
      } else {
        const merged = mergeUnique(productsRef.current, incoming);
        productsRef.current = merged;
        setProducts(merged);
        nextPageRef.current = pageToFetch + 1;
        setPagesLoaded((n) => n + 1);
        setHasMore(result.hasMore);
      }

      if (result?.total != null) setTotalProducts(result.total);
    } catch (err) {
      console.error('Failed to load more products:', err);
      setHasMore(false);
    } finally {
      setLoadingMore(false);
      loadingRef.current = false;
    }
  }, [hasMore, pagesLoaded]);

  /* ── Infinite Scroll Sentinel (30 -> 60 -> 90) ── */
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loadingRef.current && canAutoLoad && !loadingMore) {
          loadNextApiPage();
        }
      },
      { rootMargin: '350px', threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadNextApiPage, canAutoLoad, loadingMore]);

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const goNextPage = () => {
    if (loadingRef.current || loadingMore || !hasMore) return;
    loadBlock(blockIndex + 1);
  };

  const goPrevPage = () => {
    if (loadingRef.current || loadingMore || blockIndex === 0) return;
    loadBlock(blockIndex - 1);
  };

  const handleProductClick = (item) => {
    let variants = item?.variants || [];
    if (typeof variants === 'string') {
      try { variants = JSON.parse(variants); } catch { variants = []; }
    }
    if (Array.isArray(variants) && variants.length > 1) {
      setSelectedProductForVariant(item);
      setIsVariantSheetOpen(true);
    } else {
      navigate(getProductPath(item));
    }
  };

  const sections = partitionAdminProductSections(products);
  const catalogPool = sections?.all?.length ? sections.all : products;

  const displayedCatalog =
    activeCategory === 'All'
      ? catalogPool
      : catalogPool.filter((p) => (p.category || p.category_name) === activeCategory);

  const showPager = !loading && !loadingMore && products.length > 0 && blockEnded;

  if (!initialLoaded) return <AuthLoader />;

  return (
    <div
      className="home-page-mobile-wrapper"
      style={{
        minHeight: '100vh',
        backgroundColor: '#f5f5f7',
        paddingTop: headerHeight,
        paddingBottom: '80px',
        overflowX: 'clip',
      }}
    >
      <MobileTopBar
        ref={headerRef}
        categories={categories}
        activeCategory={activeCategory}
        onSelectCategory={setActiveCategory}
        cartCount={cartCount}
        onSearchClick={() => navigate(SEARCH_ROUTE)}
      />

      <MobileHeroBanner />

      {/* CATALOG (30 + 30 + 30) */}
      <div style={{ padding: '0 12px', marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 900, margin: 0, color: '#111' }}>
            {activeCategory === 'All' ? 'Explore Catalog' : activeCategory}
          </h3>
          {displayedCatalog.length > 0 && (
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#888' }}>
              Showing {displayedCatalog.length} {totalProducts ? `of ${totalProducts}` : ''} items
            </span>
          )}
        </div>

        {loading ? (
          <AuthLoader />
        ) : displayedCatalog.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 20px', background: '#fff', borderRadius: 14 }}>
            <p style={{ fontSize: '0.9rem', color: '#666', margin: 0 }}>No items found in this section.</p>
          </div>
        ) : (
          <div className="pr-masonry" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
            {displayedCatalog.map((product) => (
              <MasonryCard key={productKey(product)} product={product} onOpenVariantSheet={handleProductClick} />
            ))}
          </div>
        )}

        {/* Loading Spinner during scroll */}
        {loadingMore && <InlineSpinner />}

        {/* Intersection sentinel */}
        <div ref={sentinelRef} style={{ height: canAutoLoad ? 20 : 0, width: '100%', pointerEvents: 'none' }} />

        {/* Next Page / Previous Page Bar (Appears after 90 items or end of catalog) */}
        {showPager && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '28px 0 12px' }}>
            <button
              type="button"
              onClick={goPrevPage}
              disabled={blockIndex === 0}
              style={{
                flex: 1,
                borderRadius: 12,
                padding: '13px 20px',
                fontWeight: 900,
                fontSize: '0.9rem',
                background: '#fff',
                color: blockIndex === 0 ? '#bbb' : '#ff6000',
                border: `2px solid ${blockIndex === 0 ? '#e5e5e5' : '#ff6000'}`,
                cursor: blockIndex === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              ← Previous
            </button>

            <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#555', textAlign: 'center', minWidth: 70 }}>
              Page {blockIndex + 1}{totalBlocks ? ` of ${totalBlocks}` : ''}
            </span>

            <button
              type="button"
              onClick={goNextPage}
              disabled={!hasMore}
              style={{
                flex: 1,
                borderRadius: 12,
                padding: '13px 20px',
                fontWeight: 900,
                fontSize: '0.9rem',
                background: hasMore ? '#ff6000' : '#ddd',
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

      <Footer />
      <BottomNav />
      <FloatingCartButton count={cartCount} onClick={() => navigate('/cart')} />

      <button
        type="button"
        onClick={scrollToTop}
        aria-label="Scroll to top"
        style={{
          position: 'fixed',
          bottom: 150,
          right: 18,
          zIndex: 900,
          width: 46,
          height: 46,
          borderRadius: '50%',
          border: 'none',
          background: '#fff',
          color: '#ff6000',
          boxShadow: '0 3px 12px rgba(0,0,0,0.15)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '1.3rem',
          fontWeight: 900,
          opacity: showScrollTop ? 1 : 0,
          pointerEvents: showScrollTop ? 'auto' : 'none',
          transition: 'opacity 0.3s ease',
        }}
      >
        ↑
      </button>

      <VariantBottomSheet
        isOpen={isVariantSheetOpen}
        onClose={() => { setIsVariantSheetOpen(false); refreshCart(); }}
        product={selectedProductForVariant}
      />

      <style>{`
        @keyframes lm-auth-spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}