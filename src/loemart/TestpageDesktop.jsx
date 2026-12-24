import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Smartphone,
  Shirt,
  Car,
  Home as HomeIcon,
  Sparkles,
  Zap,
  ArrowRight,
  ChevronRight,
  Shield,
  BadgeCheck,
  Truck,
  Percent,
  CheckCircle2,
  Tag,
  MapPin,
  ShoppingBasket,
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
   TestpageDesktop — /loemart/testpage on ≥1024px (Switched in
   Testpage.jsx exactly like HomePage/HomePageDesktop).
   Sections: hero · categories (→ /0/category) · Flash Deals
   (→ /flash-sales) · Featured (→ /featured) · Fresh Loemart Local
   (→ /nearby) · Why Loemart · seller CTA · trust · footer.
   Cards = SearchMasonryCard (public blue / market white-orange).
   Market products carry _market:true (no seller line, keep cart);
   local listings are public cards (no cart).
══════════════════════════════════════════════════════════════ */

const CAT_TILES = [
  { name: "Phones & Tablets", icon: Smartphone },
  { name: "Computers", icon: Smartphone },
  { name: "Electronics", icon: Zap },
  { name: "Fashion", icon: Shirt },
  { name: "Home & Living", icon: HomeIcon },
  { name: "Groceries", icon: Tag },
  { name: "Beauty", icon: Sparkles },
  { name: "Automotive", icon: Car },
];

const normCat = (s) =>
  (s || "")
    .trim()
    .toLowerCase()
    .replace(/[\s&]+/g, "-")
    .replace(/[^a-z0-9-]/g, "");

const calcDiscountPct = (price, oldPrice) =>
  oldPrice > price && oldPrice > 0
    ? Math.round(((oldPrice - price) / oldPrice) * 100)
    : 0;

const BENEFITS = [
  {
    icon: Shield,
    title: "Escrow-protected payments",
    text: "Money is only released to the seller after you confirm delivery — on both marketplaces.",
  },
  {
    icon: BadgeCheck,
    title: "Verified sellers",
    text: "Every Loemart Market seller is vetted, and public listings are backed by our trust team.",
  },
  {
    icon: Truck,
    title: "Nationwide delivery",
    text: "Ship anywhere in Nigeria with tracked delivery and buyer protection built in.",
  },
  {
    icon: Percent,
    title: "Fair seller fees",
    text: "Transparent pricing for sellers — no surprises at checkout, no hidden cuts.",
  },
];

const TRUST = [
  { icon: CheckCircle2, text: "Buyer protection on every order" },
  { icon: ShoppingBasket, text: "One cart across both marketplaces" },
  { icon: MapPin, text: "Local sellers near you" },
  { icon: Tag, text: "Daily flash deals & offers" },
];

export default function TestpageDesktop() {
  const navigate = useNavigate();

  const [market, setMarket] = useState([]);
  const [local, setLocal] = useState([]);
  const [loading, setLoading] = useState(true);
  const [wishIds, setWishIds] = useState(() => new Set(getWishlist()));

  /* data — market feed + local listings (same sources as mobile) */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [mr, lr] = await Promise.allSettled([
          fetch(`${API}/products?limit=24&page=1&sort=newest`).then((r) =>
            r.json()
          ),
          fetch(`${API}/listings?limit=12`).then((r) => r.json()),
        ]);
        if (!alive) return;
        const mkt =
          mr.status === "fulfilled"
            ? mr.value?.data?.products ?? []
            : [];
        const locRaw =
          lr.status === "fulfilled"
            ? lr.value?.data?.items ??
              lr.value?.data?.listings ??
              (Array.isArray(lr.value?.data) ? lr.value.data : [])
            : [];
        /* dedupe by id then shuffle (mixProducts) */
        const seen = new Set();
        const mktClean = mkt.filter((p) =>
          p?.id ? (seen.has(p.id) ? false : (seen.add(p.id), true)) : false
        );
        const locClean = locRaw.filter((p) =>
          p?.id ? (seen.has(p.id) ? false : (seen.add(p.id), true)) : false
        );
        const mix = (arr) => {
          const a = [...arr];
          for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
          }
          return a;
        };
        setMarket(mix(mktClean).map((p) => ({ ...p, _market: true })));
        setLocal(mix(locClean));
      } catch {
        /* keep empty sections */
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const toggleWish = useCallback((pid) => {
    toggleWishlistStorage(String(pid));
    setWishIds(new Set(getWishlist().map(String)));
  }, []);

  const card = (p) => (
    <SearchMasonryCard
      key={`${p._market ? "mkt" : "pub"}-${p.id}`}
      product={p}
      isWished={wishIds.has(String(p.id))}
      onWishlist={toggleWish}
      onCartUpdate={() => window.dispatchEvent(new Event("cart-updated"))}
    />
  );

  /* sections from the mixed market feed (one product → one section) */
  const withDeals = market.filter((p) =>
    calcDiscountPct(Number(p.price), Number(p.original_price))
  );
  const flash = withDeals.slice(0, 10);
  const flashIds = new Set(flash.map((p) => p.id));
  const featured = market.filter((p) => !flashIds.has(p.id)).slice(0, 10);

  const SkeletonGrid = ({ n = 10 }) => (
    <div className="ld-grid">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="ld-sk" />
      ))}
    </div>
  );

  const Section = ({ title, sub, onSeeAll, children }) => (
    <section className="ld-section">
      <div className="ld-section__head">
        <div>
          <h2 className="ld-section__title">{title}</h2>
          {sub && <p className="ld-section__sub">{sub}</p>}
        </div>
        {onSeeAll && (
          <button type="button" className="ld-seeall" onClick={onSeeAll}>
            See all <ChevronRight size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {children}
    </section>
  );

  return (
    <div className="lm-test ld-page">
      <DesktopTopbar />

      <main className="ld-main">
        <div className="ld-container">
          {/* ──────── HERO ──────── */}
          <section className="ld-hero">
            <div className="ld-hero__grid">
              <div>
                <div className="ld-hero__eyebrow">
                  <Sparkles size={14} aria-hidden="true" /> Two marketplaces,
                  one account
                </div>
                <h1 className="ld-hero__title">
                  Shop Nigeria’s <em>marketplace</em> — without the hustle.
                </h1>
                <p className="ld-hero__sub">
                  Browse <strong>Loemart Local</strong> listings from sellers
                  near you and <strong>Loemart Market</strong> products with
                  escrow-backed checkout — all in one cart.
                </p>
                <div className="ld-hero__chips">
                  <button
                    type="button"
                    className="ld-hero__chip"
                    onClick={() => navigate("/0/search")}
                  >
                    <Zap size={14} aria-hidden="true" /> Search everything
                  </button>
                  <button
                    type="button"
                    className="ld-hero__chip"
                    onClick={() => navigate("/flash-sales")}
                  >
                    <Tag size={14} aria-hidden="true" /> Flash sales
                  </button>
                  <button
                    type="button"
                    className="ld-hero__chip"
                    onClick={() => navigate("/nearby")}
                  >
                    <MapPin size={14} aria-hidden="true" /> Near you
                  </button>
                </div>
              </div>
              <div className="ld-hero__panel">
                <div className="ld-stat">
                  <b>2-in-1</b>
                  <span>Public P2P + Loemart Market, one checkout</span>
                </div>
                <div className="ld-stat">
                  <b>100%</b>
                  <span>Escrow protection on market orders</span>
                </div>
                <div className="ld-stat">
                  <b>Nationwide</b>
                  <span>Tracked delivery across Nigeria</span>
                </div>
                <div className="ld-stat">
                  <b>0%</b>
                  <span>Listing fee for local sellers</span>
                </div>
              </div>
            </div>
          </section>

          {/* ──────── CATEGORIES ──────── */}
          <Section
            title="Explore Categories"
            sub="Browse by what you're looking for"
          >
            <div className="ld-cats">
              {CAT_TILES.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  className="ld-cat"
                  onClick={() =>
                    navigate(`/0/category?category=${normCat(c.name)}`)
                  }
                >
                  <span className="ld-cat__ic" aria-hidden="true">
                    <c.icon size={21} />
                  </span>
                  {c.name}
                </button>
              ))}
            </div>
          </Section>

          {/* ──────── FLASH DEALS ──────── */}
          <Section
            title="Flash Deals"
            sub="Today's lowest prices — while stocks last"
            onSeeAll={() => navigate("/flash-sales")}
          >
            {loading ? (
              <SkeletonGrid />
            ) : flash.length ? (
              <div className="ld-grid">{flash.map(card)}</div>
            ) : (
              <div className="ld-state">
                No flash deals running right now — check back soon.
              </div>
            )}
          </Section>

          {/* ──────── FEATURED ──────── */}
          <Section
            title="Featured"
            sub="Hand-picked highlights from Loemart Market"
            onSeeAll={() => navigate("/featured")}
          >
            {loading ? (
              <SkeletonGrid />
            ) : featured.length ? (
              <div className="ld-grid">{featured.map(card)}</div>
            ) : (
              <div className="ld-state">
                Featured picks are being refreshed — try Flash Deals meanwhile.
              </div>
            )}
          </Section>

          {/* ──────── FRESH LOCAL ──────── */}
          <Section
            title="Fresh Loemart Local"
            sub="Fresh listings from sellers near you"
            onSeeAll={() => navigate("/nearby")}
          >
            {loading ? (
              <SkeletonGrid n={6} />
            ) : local.length ? (
              <div className="ld-grid">{local.slice(0, 8).map(card)}</div>
            ) : (
              <div className="ld-state">
                No local listings yet — be the first to post one!
              </div>
            )}
          </Section>

          {/* ──────── WHY LOEMART ──────── */}
          <Section
            title="Why shop on Loemart?"
            sub="Built for buyers and sellers across Nigeria"
          >
            <div className="ld-benefits">
              {BENEFITS.map((b) => (
                <div key={b.title} className="ld-benefit">
                  <div className="ld-benefit__ic" aria-hidden="true">
                    <b.icon size={20} />
                  </div>
                  <h3>{b.title}</h3>
                  <p>{b.text}</p>
                </div>
              ))}
            </div>
          </Section>

          {/* ──────── SELLER CTA ──────── */}
          <section className="ld-cta">
            <div>
              <h2>Selling something?</h2>
              <p>
                Reach thousands of buyers across Nigeria — list in minutes, get
                paid through escrow.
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
            {TRUST.map((t) => (
              <div key={t.text} className="ld-trust__item">
                <t.icon size={18} aria-hidden="true" />
                {t.text}
              </div>
            ))}
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
