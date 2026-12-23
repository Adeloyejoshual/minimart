import { useState, useEffect, useCallback, useRef, memo } from "react";
import { useNavigate } from "react-router-dom";

/* ── Components (never inlined) ─────────────────────────────── */
import Footer from "../components/Footer";
import BottomNav from "../components/BottomNav";
import FloatingCartButton from "../components/FloatingCartButton";

/* ── Icons (lucide-react — one icon set for the whole app) ──── */
import {
  Menu,
  X,
  Search as SearchIcon,
  Clock,
  User,
  ShoppingBag,
  MapPin,
  ArrowRight,
  ArrowUp,
  Zap,
  Flame,
  BadgeCheck,
  Truck,
  ShieldCheck,
  Heart,
  MessageCircle,
  Check,
  Star,
  Store,
  Wallet,
  Globe,
  Package,
  LayoutGrid,
  Smartphone,
  Monitor,
  Headphones,
  Shirt,
  Home as HomeIcon,
  ShoppingBasket,
  Sparkles,
  Car,
} from "lucide-react";

/* ── Mobile helpers (Code 1 data layer) ─────────────────────── */
import {
  fetchProductsPage,
  fetchCampaigns,
  formatPrice,
  calcDiscountPct,
  getProductPath,
  getWishlist,
  toggleWishlistStorage,
  mixProducts,
  getSearchHistory,
  addToSearchHistory,
  clearSearchHistory,
} from "../loemart/mobile/mobileHelpers";

/* ── Image resolution (shared with MasonryCard) ─────────────── */
import { getImageUrl } from "../components/MasonryCard";

/* ── Styles ──────────────────────────────────────────────────── */
import "../styles/Testpage.css";

/* ================================================================
   CONSTANTS
   ================================================================ */

// TODO: Verify BASE_URL matches your actual backend origin.
const BASE_URL = import.meta.env.VITE_API_URL || "https://api.loemart.com";
const API = `${BASE_URL}/api`;

const ROUTES = {
  home: "/loemart",
  cart: "/shop/cart",
  login: "/auth",
  signup: "/signup",
  account: "/profile",
  local: "/nearby",
  market: "/trending",
  deals: "/deals",
  flashSales: "/flash-sales",
  featured: "/featured",
  latest: "/latest",
  sell: "/minimart/add",
  search: "/0/search",
  product: "/product",
  campaign: "/campaign",
  category: "/0/category",
  // TODO: Verify the actual Local listing detail route
  localListing: "/nearby/listing",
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

// Only enable the countdown when flash deals genuinely expire at
// midnight WAT.  Set to true once the promotion schedule is real.
const DEALS_HAVE_MIDNIGHT_EXPIRY = false;

// Hero stat row stays hidden until a real metrics endpoint exists.
// Never ship invented numbers. Example shape:
// const HERO_STATS = [
//   { value: "12k+", label: "live listings" },
//   { value: "4.8", label: "buyer rating" },
//   { value: "24/7", label: "support" },
// ];
const HERO_STATS = null;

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

const BENEFITS = [
  {
    Icon: LayoutGrid,
    title: "More Ways to Shop",
    text: "Browse local listings or shop online with checkout — one platform, two experiences.",
  },
  {
    Icon: MessageCircle,
    title: "Connect with Sellers",
    text: "Chat directly with nearby sellers or buy from verified Market stores.",
  },
  {
    Icon: Truck,
    title: "Managed Delivery",
    text: "Loemart handles logistics for Market orders so you don't have to.",
  },
  {
    Icon: Globe,
    title: "Built for Local Commerce",
    text: "Designed for African businesses, from small vendors to growing brands.",
  },
];

// Trust chips shown in the hero — real platform capabilities only.
const HERO_TRUST = [
  { Icon: BadgeCheck, label: "Verified sellers" },
  { Icon: Truck, label: "Managed delivery" },
  { Icon: ShieldCheck, label: "Paystack-secured checkout" },
];

// Payments & protection strip above the footer.
const TRUST_STRIP = [
  { Icon: ShieldCheck, label: "Paystack secured" },
  { Icon: Wallet, label: "Bank transfer" },
  { Icon: Truck, label: "Managed delivery" },
  { Icon: BadgeCheck, label: "Buyer protection" },
  { Icon: MessageCircle, label: "Chat to buy" },
];

// Placeholder used when a product has no resolvable image —
// same fallback as src/components/MasonryCard.jsx.
const PH = "https://placehold.co/600x500/e8e4dc/b0a89e?text=No+Image";

const MARKETPLACE_COPY = {
  local: {
    tag: "Nearby",
    title: "Loemart Local",
    text: "Discover nearby listings and connect directly with sellers in your area.",
    features: ["Nearby listings", "Direct seller chat", "Negotiate & meet"],
    cta: "Explore Local",
    aria:
      "Loemart Local — Discover nearby listings and connect directly with sellers.",
  },
  market: {
    tag: "Online",
    title: "Loemart Market",
    text: "Shop products online with checkout and Managed Delivery by Loemart.",
    features: ["Secure checkout", "Managed delivery", "Buyer protection"],
    cta: "Shop Market",
    aria:
      "Loemart Market — Shop products online with checkout and Managed Delivery.",
  },
};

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
    // mm_cart is the app-wide guest cart key (Navbar, App, HomePage*).
    // (This used to read "guest_cart", which nothing ever writes → 0.)
    const raw = localStorage.getItem("mm_cart");
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.items)
      ? parsed.items
      : [];
    return items.reduce((s, i) => s + (i.qty ?? i.quantity ?? 1), 0);
  } catch {
    return 0;
  }
}

function normalizeProduct(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = raw.id ?? raw.product_id ?? raw._id ?? raw.uuid;
  if (!id) return null;

  const title =
    raw.title ?? raw.name ?? raw.product_name ?? "Untitled Product";
  const price = Number(raw.price ?? raw.current_price ?? raw.amount ?? 0);
  // List price — every field the backend may carry it under, so the
  // discount % always reflects the real list price.
  const oldPrice = Number(
    raw.old_price ??
      raw.original_price ??
      raw.list_price ??
      raw.regular_price ??
      raw.compare_at_price ??
      raw.attributes?.original_price ??
      0
  );
  const images = Array.isArray(raw.images)
    ? raw.images
    : raw.image
      ? [raw.image]
      : raw.thumbnail
        ? [raw.thumbnail]
        : [];
  // Resolve through MasonryCard's getImageUrl — handles image / main_image /
  // thumbnail_url / images[] (string or {url}) and falls back to a real
  // placeholder URL. (primaryImg() expects an images array, so passing the
  // product here always returned a dead "/placeholder.png".)
  const image = getImageUrl(raw);

  const rating = Number(
    raw.rating ?? raw.avg_rating ?? raw.seller_rating ?? 0
  );
  const reviewCount = Number(
    raw.review_count ?? raw.reviews_count ?? raw.num_reviews ?? 0
  );

  return {
    id,
    title,
    price,
    oldPrice: oldPrice > price ? oldPrice : 0,
    image,
    images,
    rating: Number.isFinite(rating) && rating > 0 ? rating : 0,
    review_count: Number.isFinite(reviewCount) && reviewCount > 0 ? reviewCount : 0,
    slug: raw.slug ?? raw.product_slug ?? String(id),
    is_promoted: Boolean(raw.is_promoted ?? raw.featured ?? raw.promoted),
    location_city: raw.location_city ?? raw.city ?? "",
    seller_name: raw.seller_name ?? raw.shop_name ?? raw.vendor ?? "",
    banner_image: raw.banner_image ?? raw.campaign_image ?? "",
  };
}

function extractProducts(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.products)) return data.products;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data?.products)) return data.data.products;
  if (Array.isArray(data?.data?.data)) return data.data.data;
  return [];
}

function getMidnightWATTimeLeft() {
  const now = new Date();
  const wat = new Date(
    now.toLocaleString("en-US", { timeZone: "Africa/Lagos" })
  );
  const midnight = new Date(wat);
  midnight.setHours(24, 0, 0, 0);
  const diff = midnight - wat;
  if (diff <= 0) return "00:00:00";
  const h = String(Math.floor(diff / 3600000)).padStart(2, "0");
  const m = String(Math.floor((diff % 3600000) / 60000)).padStart(2, "0");
  const s = String(Math.floor((diff % 60000) / 1000)).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

/* ================================================================
   SMALL PRESENTATIONAL COMPONENTS
   ================================================================ */

const MarketplaceCard = memo(function MarketplaceCard({ type, onClick }) {
  const isLocal = type === "local";
  const copy = isLocal ? MARKETPLACE_COPY.local : MARKETPLACE_COPY.market;
  const Icon = isLocal ? MapPin : ShoppingBag;

  const handleKey = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      className={`lm-market-card ${isLocal ? "lm-local" : "lm-market"}`}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={handleKey}
      aria-label={copy.aria}
    >
      <div className="lm-card-main">
        <div className="lm-card-head">
          <span className="lm-card-iconbox" aria-hidden="true">
            <Icon size={24} strokeWidth={2.1} />
          </span>
          <span className="lm-card-tag">{copy.tag}</span>
        </div>
        <h2>{copy.title}</h2>
        <p>{copy.text}</p>
        <ul className="lm-card-features">
          {copy.features.map((f) => (
            <li key={f}>
              <Check size={13} strokeWidth={3} aria-hidden="true" />
              {f}
            </li>
          ))}
        </ul>
      </div>
      <div className="lm-card-bottom">
        <span className="lm-card-btn">
          {copy.cta}
          <ArrowRight size={14} strokeWidth={2.6} aria-hidden="true" />
        </span>
      </div>
    </div>
  );
});

/* ── Star rating (pattern borrowed from MasonryCard) ────────── */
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
      {Number(count) > 0 && (
        <span className="lm-rating-count">({Number(count)})</span>
      )}
    </div>
  );
});

/* ── Empty state (icon + copy + optional action) ────────────── */
function EmptyState({ Icon = Package, text, actionLabel, onAction }) {
  return (
    <div className="lm-empty">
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

function ProductCard({ product, onClick, source }) {
  // calcDiscountPct(price, oldPrice) — current price first, list second.
  const discount =
    calcDiscountPct?.(product.price, product.oldPrice) ?? 0;
  const imgSrc = product.image || PH;
  const priceLabel = `${formatPrice?.(product.price) ?? `₦${product.price}`}${
    discount > 0 ? ` (${discount}% off)` : ""
  }`;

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

  return (
    <article
      className={`lm-pcard${source === "local" ? " lm-pcard--local" : ""}`}
      onClick={() => onClick(product)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick(product);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`${product.title}, ${priceLabel}`}
    >
      <div className="lm-pcard-img-wrap">
        <img
          className="lm-pcard-img"
          src={imgSrc}
          alt={product.title}
          loading="lazy"
          decoding="async"
          onError={(e) => {
            // Broken/expired URL → swap once to the shared placeholder.
            const el = e.currentTarget;
            if (el.dataset.fallback) return;
            el.dataset.fallback = "1";
            el.src = PH;
          }}
        />
        {discount > 0 && (
          <span className="lm-pcard-disc">-{discount}%</span>
        )}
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
        {product.is_promoted && source === "market" && (
          <span className="lm-pcard-promo">
            <Star size={10} fill="currentColor" aria-hidden="true" />
            Featured
          </span>
        )}
        {source === "local" && product.location_city && (
          <span className="lm-pcard-loc">
            <MapPin size={10} aria-hidden="true" />
            {product.location_city}
          </span>
        )}
      </div>
      <div className="lm-pcard-body">
        <h3 className="lm-pcard-title">{product.title}</h3>
        <StarRating rating={product.rating} count={product.review_count} />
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
        {source === "local" && product.seller_name && (
          <p className="lm-pcard-seller">
            <MessageCircle size={11} aria-hidden="true" />
            Chat with {product.seller_name}
          </p>
        )}
      </div>
    </article>
  );
}

function SkeletonGrid({ count = 8, scroll = false }) {
  return (
    <div className={`lm-pgrid${scroll ? " lm-pgrid--scroll" : ""}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="lm-pcard lm-pcard--skeleton">
          <div className="lm-pcard-img-wrap lm-shimmer" />
          <div className="lm-pcard-body">
            <div className="lm-shimmer" style={{ height: 14, marginBottom: 8 }} />
            <div className="lm-shimmer" style={{ height: 14, width: "60%" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ================================================================
   MAIN PAGE
   ================================================================ */

export default function Testpage() {
  const navigate = useNavigate();

  /* ── state ──────────────────────────────────────────────── */
  const [marketProducts, setMarketProducts] = useState([]);
  const [localProducts, setLocalProducts] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHistOpen, setSearchHistOpen] = useState(false);
  const [searchHistItems, setSearchHistItems] = useState([]);
  const [searchBarHidden, setSearchBarHidden] = useState(false);
  const [countdown, setCountdown] = useState("00:00:00");
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [cartCount, setCartCount] = useState(0);

  const menuBtnRef = useRef(null);
  const searchInputRef = useRef(null);
  const searchHistTimerRef = useRef(null);
  const scrollTimerRef = useRef(null);

  /* ── data fetching ──────────────────────────────────────── */
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const mktRaw = await fetchProductsPage?.(1, 24);
        // Drop duplicate ids — the same product must not render twice.
        const seenMkt = new Set();
        const mktArr = extractProducts(mktRaw)
          .map(normalizeProduct)
          .filter(Boolean)
          .filter((p) => {
            const key = String(p.id);
            if (seenMkt.has(key)) return false;
            seenMkt.add(key);
            return true;
          });

        let locArr = [];
        try {
          const locRes = await fetch(`${API}/listings?limit=12`);
          if (locRes.ok) {
            const locData = await locRes.json();
            locArr = extractProducts(locData)
              .map(normalizeProduct)
              .filter(Boolean);
          }
        } catch {
          /* Local endpoint may not exist yet */
        }

        let campArr = [];
        try {
          const campRaw = await fetchCampaigns?.();
          if (Array.isArray(campRaw)) {
            campArr = campRaw;
          } else if (campRaw?.data) {
            campArr = Array.isArray(campRaw.data)
              ? campRaw.data
              : [campRaw.data];
          }
        } catch {
          /* campaigns optional */
        }

        if (!cancelled) {
          // Mix the feeds so each load shows a varied order instead of
          // the API's raw list order.
          setMarketProducts(mixProducts(mktArr));
          setLocalProducts(mixProducts(locArr));
          setCampaigns(campArr);
        }
      } catch (err) {
        console.error("[Testpage] data load error", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ── cart count beside Profile: guests read the local mm_cart
     (the app-wide key), logged-in users read the server cart;
     re-count on every cart-updated / storage event ─────────── */
  useEffect(() => {
    let cancelled = false;

    async function loadCart() {
      const token = getAuthToken();

      if (!token) {
        // guest cart lives in localStorage — no API round-trip
        if (!cancelled) setCartCount(readGuestCount());
        return;
      }

      const headers = { "Content-Type": "application/json" };
      headers.Authorization = `Bearer ${token}`;

      try {
        const res = await fetch(`${API}/cart`, {
          headers,
          credentials: "include",
        });

        if (!res.ok) {
          if (!cancelled) setCartCount(readGuestCount());
          return;
        }

        const data = await res.json();
        const items =
          data?.items ?? data?.data?.items ?? data?.cart ?? [];
        const count = Array.isArray(items)
          ? items.reduce(
              (s, i) => s + (i.qty || i.quantity || 1),
              0
            )
          : 0;
        if (!cancelled) setCartCount(count);
      } catch {
        if (!cancelled) setCartCount(readGuestCount());
      }
    }

    const onCartChange = () => loadCart();
    loadCart();
    window.addEventListener("cart-updated", onCartChange);
    window.addEventListener("storage", onCartChange);
    return () => {
      cancelled = true;
      window.removeEventListener("cart-updated", onCartChange);
      window.removeEventListener("storage", onCartChange);
    };
  }, []);

  /* ── countdown (FIX 3: only when real schedule exists) ─── */
  useEffect(() => {
    if (!DEALS_HAVE_MIDNIGHT_EXPIRY) return;
    setCountdown(getMidnightWATTimeLeft());
    const id = setInterval(
      () => setCountdown(getMidnightWATTimeLeft()),
      1000
    );
    return () => clearInterval(id);
  }, []);

  /* ── scroll-to-top visibility ───────────────────────────── */
  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 600);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  /* ── mobile drawer (FIX 7: Escape, scroll lock, focus) ─── */
  useEffect(() => {
    if (!menuOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    requestAnimationFrame(() => {
      const drawer = document.querySelector(".lm-mobile-drawer");
      if (drawer) {
        const focusable = drawer.querySelectorAll(
          'button, a, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length) focusable[0].focus();
      }
    });

    const onKey = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      menuBtnRef.current?.focus();
    };
  }, [menuOpen]);

  /* ── derived data ───────────────────────────────────────── */

  // FIX 1: Flash deals — ONLY real discounts, no fallback
  const flashDeals = marketProducts.filter(
    (p) => p.oldPrice > 0 && p.price < p.oldPrice
  );
  const hasFlash = flashDeals.length > 0;

  const activeCampaign =
    campaigns.find((c) => c.is_active || c.active) ??
    campaigns[0] ??
    null;

  // FIX 1: Only products actually attached to the campaign
  const campaignProducts = activeCampaign
    ? extractProducts(activeCampaign)
        .map(normalizeProduct)
        .filter(Boolean)
    : [];

  // One product, one section: Flash claims its rail first (≤10, the
  // same slice the JSX renders), the campaign row takes only what
  // Flash hasn't shown (≤6), and Featured skips both — so e.g. the
  // same shirt can't appear in Flash Deals and Featured at once.
  const flashIds = new Set(
    flashDeals.slice(0, 10).map((p) => String(p.id))
  );
  const campaignShown = campaignProducts
    .filter((p) => !flashIds.has(String(p.id)))
    .slice(0, 6);
  const shownIds = new Set([
    ...flashIds,
    ...campaignShown.map((p) => String(p.id)),
  ]);
  const notShown = (p) => !shownIds.has(String(p.id));

  // FIX 2: "Featured" not "Trending" (no real popularity data yet)
  const featured = marketProducts
    .filter((p) => p.is_promoted && notShown(p))
    .slice(0, 8);
  const featuredDisplay =
    featured.length > 0
      ? featured
      : marketProducts.filter(notShown).slice(0, 8);
  const hasPromoted = featured.length > 0;

  /* ── navigation handlers ────────────────────────────────── */

  // FIX 6: Separate routes for Market vs Local
  const handleMarketProductClick = useCallback(
    (product) => {
      const path =
        getProductPath?.(product) ||
        `${ROUTES.product}/${product.slug || product.id}`;
      navigate(path);
    },
    [navigate]
  );

  const handleLocalProductClick = useCallback(
    (product) => {
      const path = `${ROUTES.localListing}/${product.slug || product.id}`;
      navigate(path);
    },
    [navigate]
  );

  /* ── recent searches on the header bar (same history as /0/search) ─ */
  const loadSearchHistory = useCallback(async () => {
    const local = getSearchHistory().filter((t) => typeof t === "string");
    if (!isLoggedIn()) {
      setSearchHistItems(local);
      return;
    }
    try {
      const token = getAuthToken();
      const res = await fetch(`${API}/search/history`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error("history unavailable");
      const data = await res.json();
      const remote = (data.history || [])
        .map((h) => (typeof h === "string" ? h : h?.query))
        .filter(Boolean);
      const seen = new Set();
      setSearchHistItems(
        [...remote, ...local]
          .filter((t) => {
            const k = String(t).toLowerCase();
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          })
          .slice(0, 10)
      );
    } catch {
      setSearchHistItems(local);
    }
  }, []);

  const openSearchHist = useCallback(() => {
    if (searchHistTimerRef.current) {
      clearTimeout(searchHistTimerRef.current);
      searchHistTimerRef.current = null;
    }
    loadSearchHistory();
    setSearchHistOpen(true);
  }, [loadSearchHistory]);

  const closeSearchHistSoon = () => {
    searchHistTimerRef.current = setTimeout(
      () => setSearchHistOpen(false),
      160
    );
  };

  const pickSearchHist = (term) => {
    setSearchHistOpen(false);
    setSearchQuery(term);
    addToSearchHistory(term);
    navigate(`${ROUTES.search}?q=${encodeURIComponent(term)}`);
  };

  const clearSearchHist = () => {
    clearSearchHistory();
    setSearchHistItems([]);
    if (isLoggedIn()) {
      const token = getAuthToken();
      fetch(`${API}/search/history`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }).catch(() => {});
    }
  };

  /* dismiss on outside click; cancel any pending close on unmount */
  useEffect(() => {
    const onDocDown = (e) => {
      if (!e.target?.closest?.(".lm-search")) setSearchHistOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      if (searchHistTimerRef.current) {
        clearTimeout(searchHistTimerRef.current);
      }
    };
  }, []);

  /* Scroll down → the header search bar collapses; scrolling up or
     simply stopping (debounced) brings it back. */
  useEffect(() => {
    let lastY = window.scrollY;

    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY;

      if (delta > 6 && y > 140) {
        setSearchBarHidden(true);
        setSearchHistOpen(false); // don't leave the dropdown floating
      } else if (delta < -6) {
        setSearchBarHidden(false); // scrolling up → show immediately
      }
      lastY = y;

      // "user stopped scrolling" → show the bar again
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(
        () => setSearchBarHidden(false),
        240
      );
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const handleSearch = (e) => {
    e.preventDefault();
    const t = searchQuery.trim();
    if (!t) return;
    addToSearchHistory(t); // record even when the URL q doesn't change
    setSearchHistOpen(false);
    navigate(`${ROUTES.search}?q=${encodeURIComponent(t)}`);
  };

  const searchNeedle = searchQuery.trim().toLowerCase();
  const shownSearchHist = searchNeedle
    ? searchHistItems.filter((s) => s.toLowerCase().includes(searchNeedle))
    : searchHistItems;

  const closeMenu = () => setMenuOpen(false);

  const navTo = (path) => () => {
    navigate(path);
    closeMenu();
  };

  /* ── focus trap for drawer ──────────────────────────────── */
  const handleDrawerKeyDown = (e) => {
    if (e.key !== "Tab") return;
    const drawer = e.currentTarget;
    const focusable = drawer.querySelectorAll(
      'button, a, [tabindex]:not([tabindex="-1"])'
    );
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  /* ================================================================
     RENDER
     ================================================================ */

  return (
    <div className="lm-test">
      {/* ──────── 1. HEADER + SEARCH ──────── */}
      <header
        className={`lm-header${
          searchBarHidden ? " lm-header--bar-hidden" : ""
        }`}
      >
        <div className="lm-container lm-header-inner">
          <button
            className="lm-mobile-menu-btn"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            ref={menuBtnRef}
          >
            <Menu size={24} strokeWidth={2.4} />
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

          <nav className="lm-nav" aria-label="Primary">
            <button type="button" onClick={navTo(ROUTES.local)}>
              Loemart Local
            </button>
            <button type="button" onClick={navTo(ROUTES.market)}>
              Loemart Market
            </button>
            <button type="button" onClick={navTo(ROUTES.deals)}>
              Deals
            </button>
            <button type="button" onClick={navTo(ROUTES.sell)}>
              Start Selling
            </button>
          </nav>

          <form
            className="lm-search"
            role="search"
            onSubmit={handleSearch}
            onMouseDown={(e) => {
              const tag = e.target.tagName;
              if (tag === "BUTTON") return;
              if (tag === "INPUT") {
                // re-open even when the input already has focus
                // (e.g. right after the bar was scrolled back in)
                openSearchHist();
                return;
              }
              // the icon/padding are spans — focus the input (which
              // opens recent searches) for any non-input/button click
              e.preventDefault();
              searchInputRef.current?.focus();
            }}
          >
            <span className="lm-search-ic" aria-hidden="true">
              <SearchIcon size={16} strokeWidth={2.5} />
            </span>
            <input
              ref={searchInputRef}
              type="search"
              placeholder="Search products, sellers, categories…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={openSearchHist}
              onBlur={closeSearchHistSoon}
              aria-label="Search Loemart"
            />
            <button type="submit">Search</button>

            {searchHistOpen && (
              <div className="lm-search-hist" aria-label="Recent searches">
                <div className="lm-search-hist__head">
                  <span>
                    <Clock size={13} aria-hidden="true" /> Recent searches
                  </span>
                  {searchHistItems.length > 0 && (
                    <button type="button" onClick={clearSearchHist}>
                      Clear
                    </button>
                  )}
                </div>
                {shownSearchHist.length === 0 ? (
                  <p className="lm-search-hist__empty">
                    {searchHistItems.length === 0
                      ? "No recent searches yet — what you search will show up here."
                      : "No recent searches match what you've typed."}
                  </p>
                ) : (
                  shownSearchHist.map((term) => (
                    <button
                      key={term}
                      type="button"
                      className="lm-search-hist__item"
                      onMouseDown={(ev) => ev.preventDefault()}
                      onClick={() => pickSearchHist(term)}
                    >
                      <Clock size={13} aria-hidden="true" />
                      <span>{term}</span>
                    </button>
                  ))
                )}
              </div>
            )}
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
              <ShoppingBag size={18} strokeWidth={2.2} aria-hidden="true" />
              <span>Cart</span>
              {cartCount > 0 && (
                <span className="lm-cart-count">{cartCount}</span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ──────── MOBILE DRAWER ──────── */}
      <div
        className={`lm-mobile-overlay${menuOpen ? " open" : ""}`}
        onClick={closeMenu}
        aria-hidden={!menuOpen}
      >
        <nav
          className="lm-mobile-drawer"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={handleDrawerKeyDown}
          aria-label="Main navigation"
        >
          <button
            className="lm-mobile-drawer-close"
            onClick={closeMenu}
            aria-label="Close navigation menu"
          >
            <X size={22} strokeWidth={2.4} />
          </button>

          <button className="lm-mobile-link" onClick={navTo(ROUTES.home)}>
            Home
          </button>
          <button className="lm-mobile-link" onClick={navTo(ROUTES.local)}>
            Loemart Local
          </button>
          <button className="lm-mobile-link" onClick={navTo(ROUTES.market)}>
            Loemart Market
          </button>
          <button className="lm-mobile-link" onClick={navTo(ROUTES.deals)}>
            Deals
          </button>
          <button className="lm-mobile-link" onClick={navTo(ROUTES.sell)}>
            Start Selling
          </button>
          <button
            className="lm-mobile-link"
            onClick={navTo(
              isLoggedIn() ? ROUTES.account : ROUTES.login
            )}
          >
            {isLoggedIn() ? "Profile" : "Login or Register"}
          </button>
        </nav>
      </div>

      {/* ──────── 2. HERO + MARKETPLACE CARDS ──────── */}
      <section className="lm-hero">
        <div className="lm-container">
          <div className="lm-hero-grid">
            <div className="lm-hero-copy">
              <span className="lm-eyebrow">
                <Store size={13} strokeWidth={2.4} aria-hidden="true" />
                Two Marketplaces, One Platform
              </span>
              <h1>
                Shop Local. <em>Shop Online.</em>
              </h1>
              <p>
                Discover nearby listings on{" "}
                <strong>Loemart Local</strong> or shop online with
                checkout and Managed Delivery on{" "}
                <strong>Loemart Market</strong>.
              </p>

              <div className="lm-trust-chips">
                {HERO_TRUST.map(({ Icon, label }) => (
                  <span key={label} className="lm-trust-chip">
                    <Icon size={14} strokeWidth={2.2} aria-hidden="true" />
                    {label}
                  </span>
                ))}
              </div>

              {Array.isArray(HERO_STATS) && HERO_STATS.length > 0 && (
                <div className="lm-stats">
                  {HERO_STATS.map((s) => (
                    <div key={s.label} className="lm-stat">
                      <strong>{s.value}</strong>
                      <span>{s.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lm-marketplaces">
              <MarketplaceCard
                type="local"
                onClick={() => navigate(ROUTES.local)}
              />
              <MarketplaceCard
                type="market"
                onClick={() => navigate(ROUTES.market)}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ──────── 3. CATEGORIES ──────── */}
      <section className="lm-section">
        <div className="lm-container">
          <div className="lm-section-heading">
            <div>
              <h2>Explore Categories</h2>
              <p>Browse by what you're looking for</p>
            </div>
          </div>

          {loading ? (
            <div className="lm-categories">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="lm-shimmer" style={{ height: 80, borderRadius: 13 }} />
              ))}
            </div>
          ) : (
            <div className="lm-categories">
              {CATEGORIES.map(({ Icon, label, slug }) => (
                <button
                  key={slug}
                  className="lm-category"
                  onClick={() =>
                    navigate(
                      `${ROUTES.category}?category=${slug}`
                    )
                  }
                  aria-label={`Browse ${label}`}
                >
                  <span className="lm-category-icon">
                    <Icon size={24} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <span className="lm-category-name">{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ──────── 4. FLASH DEALS (Market) — moved up ──────── */}
      {loading ? (
        <section className="lm-section lm-section--alt">
          <div className="lm-container">
            <div className="lm-section-heading">
              <div className="lm-flash-header">
                <span className="lm-flash-title">
                  <Zap size={20} fill="currentColor" aria-hidden="true" />
                  Flash Deals
                </span>
              </div>
            </div>
            <SkeletonGrid count={6} scroll />
          </div>
        </section>
      ) : (
        hasFlash && (
          <section className="lm-section lm-section--alt">
            <div className="lm-container">
              <div className="lm-section-heading">
                <div className="lm-flash-header">
                  <span className="lm-flash-title">
                    <Zap size={20} fill="currentColor" aria-hidden="true" />
                    Flash Deals
                  </span>
                  {DEALS_HAVE_MIDNIGHT_EXPIRY && (
                    <div
                      className="lm-flash-timer"
                      aria-live="polite"
                      aria-label={`Deals end in ${countdown}`}
                    >
                      {countdown.split(":").map((v, i) => (
                        <span key={i}>{v}</span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  className="lm-see-all"
                  onClick={() => navigate(ROUTES.flashSales)}
                >
                  See all <ArrowRight size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="lm-pgrid lm-pgrid--scroll">
                {flashDeals.slice(0, 10).map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onClick={handleMarketProductClick}
                    source="market"
                  />
                ))}
              </div>
            </div>
          </section>
        )
      )}

      {/* ──────── 5. CAMPAIGN SPOTLIGHT ──────── */}
      {activeCampaign && (
        <section className="lm-section">
          <div className="lm-container">
            <div className="lm-campaign">
              <div className="lm-campaign-banner">
                {activeCampaign.banner_image && (
                  <img
                    className="lm-campaign-banner-img"
                    src={activeCampaign.banner_image}
                    alt=""
                    aria-hidden="true"
                  />
                )}
                <div className="lm-campaign-banner-overlay" />
                <div className="lm-campaign-banner-content">
                  <span className="lm-campaign-tag">
                    <Flame size={12} fill="currentColor" aria-hidden="true" />
                    Campaign
                  </span>
                  <h2 className="lm-campaign-title">
                    {activeCampaign.title ??
                      activeCampaign.name ??
                      "Special Campaign"}
                  </h2>
                  {activeCampaign.description && (
                    <p className="lm-campaign-sub">
                      {activeCampaign.description}
                    </p>
                  )}
                  <button
                    className="lm-campaign-btn"
                    onClick={() =>
                      navigate(
                        `${ROUTES.campaign}/${activeCampaign.slug ?? activeCampaign.id}`
                      )
                    }
                  >
                    View Campaign
                    <ArrowRight size={14} strokeWidth={2.6} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* FIX 1: Only products actually in this campaign,
                  minus anything already shown in the Flash rail */}
              {campaignShown.length > 0 && (
                <div className="lm-campaign-products">
                  {campaignShown.map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      onClick={handleMarketProductClick}
                      source="market"
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ──────── 6. FEATURED ON LOEMART MARKET ──────── */}
      <section className="lm-section">
        <div className="lm-container">
          <div className="lm-section-heading">
            <div>
              {/* FIX 2: "Featured" — not "Trending" */}
              <h2>Featured on Loemart Market</h2>
              <p>
                {hasPromoted
                  ? "Handpicked products from top sellers"
                  : "Popular on Loemart Market right now"}
              </p>
            </div>
            <button
              className="lm-see-all"
              onClick={() => navigate(ROUTES.featured)}
            >
              See all <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>

          {loading ? (
            <SkeletonGrid count={8} />
          ) : featuredDisplay.length > 0 ? (
            <div className="lm-pgrid">
              {featuredDisplay.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  onClick={handleMarketProductClick}
                  source="market"
                />
              ))}
            </div>
          ) : (
            <EmptyState
              Icon={Package}
              text="Fresh stock is on the way — check back shortly."
              actionLabel="Browse Market"
              onAction={() => navigate(ROUTES.market)}
            />
          )}
        </div>
      </section>

      {/* ──────── 7. FRESH ON LOEMART LOCAL ──────── */}
      {!loading && (
        <section className="lm-section lm-section--alt">
          <div className="lm-container">
            <div className="lm-section-heading">
              <div>
                <h2>Fresh on Loemart Local</h2>
                <p>New listings near you</p>
              </div>
              <button
                className="lm-see-all"
                onClick={() => navigate(ROUTES.local)}
              >
                See all <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
            {localProducts.length > 0 ? (
              <div className="lm-pgrid">
                {localProducts.slice(0, 8).map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    onClick={handleLocalProductClick}
                    source="local"
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                Icon={MapPin}
                text="No nearby listings yet — be the first to post one."
                actionLabel="Post a listing"
                onAction={() => navigate(ROUTES.sell)}
              />
            )}
          </div>
        </section>
      )}

      {/* ──────── 8. WHY LOEMART ──────── */}
      <section className="lm-section">
        <div className="lm-container">
          <div className="lm-section-heading">
            <div>
              <h2>Why Loemart?</h2>
              <p>Built for how Africa actually shops</p>
            </div>
          </div>
          <div className="lm-benefit-grid">
            {BENEFITS.map(({ Icon, title, text }) => (
              <div key={title} className="lm-benefit">
                <span className="lm-benefit-icon">
                  <Icon size={22} strokeWidth={1.9} aria-hidden="true" />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ──────── 9. SELLER CTA ──────── */}
      <section className="lm-section">
        <div className="lm-container">
          <div className="lm-local-banner">
            <div>
              <h2>Start Selling on Loemart</h2>
              <p>
                List your products for free and reach thousands of
                buyers across both Local and Market.
              </p>
            </div>
            <button
              className="lm-banner-btn"
              onClick={() => navigate(ROUTES.sell)}
            >
              Register as a Seller
              <ArrowRight size={14} strokeWidth={2.6} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* ──────── 10. TRUST & PAYMENTS STRIP ──────── */}
      <section className="lm-trust" aria-label="Shopping with confidence">
        <div className="lm-container lm-trust-row">
          {TRUST_STRIP.map(({ Icon, label }) => (
            <div key={label} className="lm-trust-item">
              <span className="lm-trust-ic" aria-hidden="true">
                <Icon size={17} strokeWidth={2} />
              </span>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ──────── 11. FOOTER ──────── */}
      <Footer />

      {/* ──────── PERSISTENT UI ──────── */}
      <BottomNav />
      <FloatingCartButton count={cartCount} />

      <button
        className={`lm-scroll-top${showScrollTop ? " visible" : ""}`}
        onClick={() =>
          window.scrollTo({ top: 0, behavior: "smooth" })
        }
        aria-label="Scroll to top"
      >
        <ArrowUp size={20} strokeWidth={2.5} />
      </button>
    </div>
  );
}
