import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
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
import { usePagedCatalog } from '../hooks/usePagedCatalog';
import {
  formatPrice,
  calcDiscountPct,
  primaryImg,
  getProductPath,
  fetchCategories,
  fetchCampaigns,
  getMidnightWATTimeLeft,
  partitionAdminProductSections,
} from '../loemart/mobile/mobileHelpers';
import '../styles/Minimart.css';

const SEARCH_ROUTE = '/m/search';
const BRAND = '#ff6000';

const productKey = (p) =>
  String(p?.id ?? p?.product_id ?? p?._id ?? p?.slug ?? '');

const productTitle = (p, fallback = 'Product') => p?.title || p?.name || fallback;
const productPrice = (p) => p?.price ?? p?.selling_price ?? p?.sale_price;
const productOldPrice = (p) =>
  p?.oldPrice ?? p?.old_price ?? p?.original_price ?? p?.regular_price;

/* ───────────────────────── cart badge ───────────────────────── */
function readAuthToken() {
  const keys = ['token', 'buyer_token', 'auth_token', 'access_token', 'lm_token', 'lm-token', 'jwt'];
  for (const k of keys) {
    const v = localStorage.getItem(k) || sessionStorage.getItem(k);
    if (v) return v;
  }
  try {
    const raw = localStorage.getItem('user') || localStorage.getItem('buyer');
    const user = raw ? JSON.parse(raw) : null;
    return user?.token || user?.accessToken || null;
  } catch {
    return null;
  }
}

function useCartCount() {
  const [count, setCount] = useState(0);

  const refreshCart = useCallback(async () => {
    try {
      const token = readAuthToken();
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/cart', { headers, credentials: 'include' });
      if (res.ok) {
        const json = await res.json();
        const cart = json?.data?.data || json?.data || {};
        const total =
          cart.total_qty ??
          cart.item_count ??
          (Array.isArray(cart.items) ? cart.items.length : 0);
        setCount(Number(total) || 0);
        return;
      }
      const guest = JSON.parse(
        localStorage.getItem('lm-cart') || localStorage.getItem('cart') || '[]'
      );
      setCount(Array.isArray(guest) ? guest.length : 0);
    } catch {
      setCount(0);
    }
  }, []);

  useEffect(() => {
    refreshCart();
    const events = ['cart-updated', 'storage', 'focus'];
    events.forEach((e) => window.addEventListener(e, refreshCart));
    return () => events.forEach((e) => window.removeEventListener(e, refreshCart));
  }, [refreshCart]);

  return { count, refreshCart };
}

/* ───────────────────────── small pieces ───────────────────────── */
function Spinner({ label }) {
  return (
    <div
      role="status"
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '24px 0' }}
    >
      <div
        style={{
          width: 32,
          height: 32,
          border: '3px solid #e9ecef',
          borderTopColor: BRAND,
          borderRadius: '50%',
          animation: 'lm-spin .7s linear infinite',
        }}
      />
      {label && (
        <span style={{ color: '#888', fontSize: '0.82rem', fontWeight: 600 }}>{label}</span>
      )}
    </div>
  );
}

const railBox = {
  margin: 12,
  padding: 14,
  background: '#fff',
  borderRadius: 14,
  boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
};
const railScroll = {
  display: 'flex',
  gap: 10,
  overflowX: 'auto',
  paddingBottom: 4,
  scrollbarWidth: 'none',
  WebkitOverflowScrolling: 'touch',
};
const linkBtn = {
  background: 'none',
  border: 'none',
  color: BRAND,
  fontWeight: 800,
  fontSize: '0.8rem',
  cursor: 'pointer',
};

/** One horizontal rail used for flash sale, sponsored and trending. */
function ProductRail({ title, headerExtra, linkLabel, onViewAll, items, onOpen, showDiscount }) {
  if (!items.length) return null;

  return (
    <section className="mdp-psec" style={railBox}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: '0.98rem', fontWeight: 800, color: '#111' }}>{title}</span>
          {headerExtra}
        </div>
        <button type="button" onClick={onViewAll} style={linkBtn}>
          {linkLabel}
        </button>
      </div>

      <div style={railScroll}>
        {items.map((item) => {
          const price = productPrice(item);
          const oldPrice = productOldPrice(item);
          const discount = showDiscount ? calcDiscountPct(price, oldPrice) : 0;
          const name = productTitle(item);

          return (
            <div
              key={productKey(item)}
              onClick={() => onOpen(item)}
              style={{
                flex: '0 0 148px',
                width: 148,
                cursor: 'pointer',
                background: '#fff',
                borderRadius: 12,
                border: '1px solid #eef0f4',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  aspectRatio: '1 / 1',
                  background: '#f8f9fc',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 6,
                  boxSizing: 'border-box',
                }}
              >
                <img
                  src={primaryImg(item.primaryImg || item.images || item.image_url, item)}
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
                      background: BRAND,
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
                <p style={{ fontSize: '0.75rem', fontWeight: 600, margin: '0 0 4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#111' }}>
                  {name}
                </p>
                <p style={{ fontSize: '0.85rem', fontWeight: 900, color: BRAND, margin: 0 }}>
                  {formatPrice(price)}
                </p>
                {discount > 0 && (
                  <p style={{ fontSize: '0.68rem', color: '#999', textDecoration: 'line-through', margin: '2px 0 0' }}>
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

/** "← Previous   Page 2 of 5   Next Page →" */
function PagerBar({ page, totalPages, canPrev, canNext, onPrev, onNext }) {
  const base = {
    flex: 1,
    borderRadius: 12,
    padding: '13px 20px',
    fontWeight: 900,
    fontSize: '0.9rem',
    transition: 'all .2s ease',
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '28px 0 12px' }}>
      <button
        type="button"
        onClick={onPrev}
        disabled={!canPrev}
        style={{
          ...base,
          background: '#fff',
          color: canPrev ? BRAND : '#bbb',
          border: `2px solid ${canPrev ? BRAND : '#e5e5e5'}`,
          cursor: canPrev ? 'pointer' : 'not-allowed',
        }}
      >
        ← Previous
      </button>

      <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#555', minWidth: 70, textAlign: 'center' }}>
        Page {page}{totalPages ? ` of ${totalPages}` : ''}
      </span>

      <button
        type="button"
        onClick={onNext}
        disabled={!canNext}
        style={{
          ...base,
          background: canNext ? BRAND : '#ddd',
          color: '#fff',
          border: 'none',
          boxShadow: canNext ? '0 4px 16px rgba(255,96,0,0.3)' : 'none',
          cursor: canNext ? 'pointer' : 'not-allowed',
        }}
      >
        Next Page →
      </button>
    </div>
  );
}

/* ───────────────────────── page ───────────────────────── */
export default function HomePageMobile() {
  const navigate = useNavigate();
  const { count: cartCount, refreshCart } = useCartCount();

  // 30 → 60 → 90, then the pager bar. All paging lives in this hook.
  const catalog = usePagedCatalog({ sort: 'newest' });

  const [campaigns, setCampaigns] = useState([]);
  const [apiCategories, setApiCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState('All');
  const [timeLeft, setTimeLeft] = useState(getMidnightWATTimeLeft);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const headerRef = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(160);

  const [variantProduct, setVariantProduct] = useState(null);
  const [variantOpen, setVariantOpen] = useState(false);

  // campaigns + categories (once)
  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchCampaigns().catch(() => []),
      fetchCategories().catch(() => []),
    ]).then(([camps, cats]) => {
      if (!alive) return;
      setCampaigns(Array.isArray(camps) ? camps : []);
      setApiCategories(Array.isArray(cats) ? cats : []);
    });
    return () => { alive = false; };
  }, []);

  // flash-sale countdown
  useEffect(() => {
    const id = setInterval(() => setTimeLeft(getMidnightWATTimeLeft()), 1000);
    return () => clearInterval(id);
  }, []);

  // scroll-to-top visibility
  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 500);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // keep content below the fixed top bar
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => el.offsetHeight > 0 && setHeaderHeight(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [catalog.loaded]);

  const sections = useMemo(
    () => partitionAdminProductSections(catalog.items),
    [catalog.items]
  );

  // prefer the API's category list; otherwise learn them from loaded products
  const categories = useMemo(() => {
    if (apiCategories.length) return apiCategories;
    const found = catalog.items.map((p) => p.category || p.category_name).filter(Boolean);
    return Array.from(new Set(found));
  }, [apiCategories, catalog.items]);

  const visibleItems = useMemo(
    () =>
      activeCategory === 'All'
        ? sections.all
        : sections.all.filter((p) => (p.category || p.category_name) === activeCategory),
    [sections.all, activeCategory]
  );

  const openProduct = useCallback(
    (item) => {
      let variants = item?.variants || [];
      if (typeof variants === 'string') {
        try { variants = JSON.parse(variants); } catch { variants = []; }
      }
      if (Array.isArray(variants) && variants.length > 1) {
        setVariantProduct(item);
        setVariantOpen(true);
      } else {
        navigate(getProductPath(item));
      }
    },
    [navigate]
  );

  const goSearch = (query = '') =>
    navigate(query ? `${SEARCH_ROUTE}?q=${encodeURIComponent(query)}` : SEARCH_ROUTE);

  const goFilter = (name) => () => navigate(`${SEARCH_ROUTE}?filter=${name}`);

  if (!catalog.loaded) return <AuthLoader />;

  const firstLoadOfPage = catalog.busy && catalog.items.length === 0;
  const loadingMore = catalog.busy && catalog.items.length > 0;
  const pageIsEmpty = !catalog.busy && catalog.items.length === 0;

  return (
    <div
      className="home-page-mobile-wrapper"
      style={{
        minHeight: '100vh',
        backgroundColor: '#f5f5f7',
        paddingTop: headerHeight,
        paddingBottom: 80,
        overflowX: 'clip',
      }}
    >
      <MobileTopBar
        ref={headerRef}
        categories={categories}
        activeCategory={activeCategory}
        onSelectCategory={setActiveCategory}
        cartCount={cartCount}
        onSearchClick={() => goSearch()}
      />

      <MobileHeroBanner />

      {(campaigns.length > 0 || sections.campaign.length > 0) && (
        <MobileCampaignSpotlight
          campaign={campaigns[0] || null}
          products={sections.campaign}
          onOpenVariantSheet={openProduct}
        />
      )}

      <ProductRail
        title={<span style={{ color: BRAND, fontWeight: 900 }}>⚡ FLASH SALE</span>}
        headerExtra={
          <span
            style={{
              background: '#111',
              color: '#fff',
              padding: '3px 8px',
              borderRadius: 6,
              fontSize: '0.72rem',
              fontWeight: 800,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {timeLeft.hours}:{timeLeft.minutes}:{timeLeft.seconds}
          </span>
        }
        linkLabel="See All >"
        onViewAll={goFilter('flash')}
        items={sections.flash.slice(0, 10)}
        onOpen={openProduct}
        showDiscount
      />

      <ProductRail
        title="⭐ Sponsored Deals"
        linkLabel="View All"
        onViewAll={goFilter('sponsored')}
        items={sections.sponsored}
        onOpen={openProduct}
      />

      <ProductRail
        title="🔥 Trending Now"
        linkLabel="View All"
        onViewAll={goFilter('trending')}
        items={sections.trending}
        onOpen={openProduct}
      />

      {/* ───── catalog ───── */}
      <section style={{ padding: '0 12px', marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 900, margin: 0, color: '#111' }}>
            {activeCategory === 'All' ? 'Explore Catalog' : activeCategory}
          </h3>
          {visibleItems.length > 0 && (
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#888' }}>
              Showing {visibleItems.length}
              {catalog.total ? ` of ${catalog.total}` : ''} items
            </span>
          )}
        </div>

        {firstLoadOfPage ? (
          <Spinner label="Loading products…" />
        ) : visibleItems.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 20px', background: '#fff', borderRadius: 14 }}>
            <p style={{ fontSize: '0.9rem', color: '#666', margin: 0 }}>
              {pageIsEmpty && catalog.page > 1
                ? "You've reached the end of the catalog 🎉"
                : 'No items found in this section.'}
            </p>
            {activeCategory !== 'All' && (
              <button
                type="button"
                onClick={() => setActiveCategory('All')}
                style={{ marginTop: 12, background: BRAND, color: '#fff', border: 'none', borderRadius: 8, padding: '8px 16px', fontWeight: 800, cursor: 'pointer' }}
              >
                Show full catalog
              </button>
            )}
          </div>
        ) : (
          <div className="pr-masonry" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
            {visibleItems.map((product) => (
              <MasonryCard
                key={productKey(product)}
                product={product}
                onOpenVariantSheet={openProduct}
              />
            ))}
          </div>
        )}

        {loadingMore && <Spinner label="Loading 30 more products…" />}

        {/* triggers the next 30 while scrolling (stops after 90) */}
        <div ref={catalog.sentinelRef} style={{ height: 20 }} aria-hidden="true" />

        {(catalog.showPager || (pageIsEmpty && catalog.page > 1)) && (
          <PagerBar
            page={catalog.page}
            totalPages={catalog.totalPages}
            canPrev={catalog.canPrev}
            canNext={catalog.canNext}
            onPrev={catalog.prev}
            onNext={catalog.next}
          />
        )}
      </section>

      <Footer />
      <BottomNav />
      <FloatingCartButton count={cartCount} onClick={() => navigate('/cart')} />

      <button
        type="button"
        aria-label="Scroll to top"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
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
          color: BRAND,
          boxShadow: '0 3px 12px rgba(0,0,0,0.15)',
          fontSize: '1.3rem',
          fontWeight: 900,
          cursor: 'pointer',
          opacity: showScrollTop ? 1 : 0,
          pointerEvents: showScrollTop ? 'auto' : 'none',
          transform: showScrollTop ? 'translateY(0)' : 'translateY(16px)',
          transition: 'opacity .3s ease, transform .3s ease',
        }}
      >
        ↑
      </button>

      <VariantBottomSheet
        isOpen={variantOpen}
        onClose={() => { setVariantOpen(false); refreshCart(); }}
        product={variantProduct}
      />

      <style>{`@keyframes lm-spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
