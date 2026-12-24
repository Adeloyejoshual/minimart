import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Search as SearchIcon,
  User,
  ShoppingBasket,
  Clock,
  Sparkles,
} from "lucide-react";
import {
  API,
  addToSearchHistory,
  clearSearchHistory,
  getSearchHistory,
} from "../mobile/mobileHelpers";
import "../../styles/Testpage.css";
import "../../styles/LoemartDesktop.css";

const ROUTES = {
  home: "/loemart",
  local: "/p2p",
  market: "/minimart",
  deals: "/deals",
  flash: "/flash-sales",
  featured: "/featured",
  search: "/0/search",
  category: "/0/category",
  sell: "/minimart/add",
  cart: "/shop/cart",
  login: "/auth",
  account: "/profile",
};

const NAV = [
  { label: "Home", path: ROUTES.home },
  { label: "Loemart Local", path: ROUTES.local },
  { label: "Loemart Market", path: ROUTES.market },
  { label: "Deals", path: ROUTES.deals },
  { label: "Flash Sales", path: ROUTES.flash },
  { label: "Featured", path: ROUTES.featured },
  { label: "Categories", path: ROUTES.category },
];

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

const isLoggedIn = () => !!getAuthToken();

function readGuestCount() {
  try {
    const items = JSON.parse(localStorage.getItem("mm_cart") || "[]");
    return Array.isArray(items)
      ? items.reduce((s, i) => s + (Number(i.qty) || 1), 0)
      : 0;
  } catch {
    return 0;
  }
}

/* ══════════════════════════════════════════════════════════════
   DesktopTopbar — shared glass header for the desktop pages
   (TestpageDesktop / SearchPageDesktop / CategoryPageDesktop).
   Logo · centered search with Recent-searches dropdown · Profile ·
   Cart with live badge · nav row. Same conventions as the mobile
   pages: history in localStorage + DB when logged in, cart from
   mm_cart (guest) or the server cart (logged in).
══════════════════════════════════════════════════════════════ */
export default function DesktopTopbar() {
  const navigate = useNavigate();
  const location = useLocation();

  const urlQ = new URLSearchParams(location.search).get("q") || "";
  const [query, setQuery] = useState(urlQ);

  /* keep the field in sync when the URL q changes (e.g. after pick) */
  useEffect(() => {
    setQuery(urlQ);
  }, [urlQ]);

  /* ── recent searches ── */
  const [histOpen, setHistOpen] = useState(false);
  const [histItems, setHistItems] = useState([]);
  const histCloseRef = useRef(null);
  const inputRef = useRef(null);

  const loadHistory = useCallback(async () => {
    const local = getSearchHistory();
    if (!isLoggedIn()) {
      setHistItems(local);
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
      setHistItems(
        [...remote, ...local.filter((s) => !seen.has(s.toLowerCase()))].slice(
          0,
          10
        )
      );
    } catch {
      setHistItems(local);
    }
  }, []);

  const openHistory = useCallback(() => {
    if (histCloseRef.current) {
      clearTimeout(histCloseRef.current);
      histCloseRef.current = null;
    }
    loadHistory();
    setHistOpen(true);
  }, [loadHistory]);

  const pickHistory = (term) => {
    setHistOpen(false);
    setQuery(term);
    addToSearchHistory(term);
    navigate(`${ROUTES.search}?q=${encodeURIComponent(term)}`);
  };

  const clearAllHistory = () => {
    clearSearchHistory();
    setHistItems([]);
    if (isLoggedIn()) {
      const token = getAuthToken();
      fetch(`${API}/search/history`, {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }).catch(() => {});
    }
  };

  /* warm on mount + cleanup pending close timer */
  useEffect(() => {
    loadHistory();
    return () => {
      if (histCloseRef.current) clearTimeout(histCloseRef.current);
    };
  }, [loadHistory]);

  /* open on first paint; close on outside click OR any page scroll
     (so scrolling the page down/up dismisses the history dropdown) */
  useEffect(() => {
    setHistOpen(true);
    const onDocDown = (e) => {
      if (!e.target?.closest?.(".ld-search")) setHistOpen(false);
    };
    const onScroll = () => setHistOpen(false);
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("scroll", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── cart badge ── */
  const [cartCount, setCartCount] = useState(0);

  const refreshCart = useCallback(async () => {
    const token = getAuthToken();
    if (!token) {
      setCartCount(readGuestCount());
      return;
    }
    try {
      const res = await fetch(`${API}/cart`, {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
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
    const onCart = () => refreshCart();
    window.addEventListener("cart-updated", onCart);
    window.addEventListener("storage", onCart);
    return () => {
      window.removeEventListener("cart-updated", onCart);
      window.removeEventListener("storage", onCart);
    };
  }, [refreshCart]);

  /* ── search submit ── */
  const submitSearch = (e) => {
    e.preventDefault();
    const t = query.trim();
    if (!t) return;
    addToSearchHistory(t);
    setHistOpen(false);
    navigate(`${ROUTES.search}?q=${encodeURIComponent(t)}`);
  };

  const needle = query.trim().toLowerCase();
  const shown = needle
    ? histItems.filter((s) => s.toLowerCase().includes(needle))
    : histItems;

  const go = (path) => () => navigate(path);

  return (
    <header className="ld-topbar">
      <div className="ld-container">
        <div className="ld-topbar__row">
          <button
            type="button"
            className="ld-logo"
            onClick={go(ROUTES.home)}
            aria-label="Loemart home"
          >
            <span className="ld-logo__mark" aria-hidden="true">
              🛍️
            </span>
            <span className="ld-logo__word">
              Loe<em>mart</em>
            </span>
          </button>

          <div
            className="ld-search"
            onMouseDown={(e) => {
              const tag = e.target.tagName;
              if (tag === "BUTTON") return;
              if (tag === "INPUT") {
                openHistory();
                return;
              }
              e.preventDefault();
              inputRef.current?.focus();
            }}
          >
            <form className="ld-search__form" onSubmit={submitSearch}>
              <span className="ld-search__ic" aria-hidden="true">
                <SearchIcon size={17} strokeWidth={2.4} />
              </span>
              <input
                ref={inputRef}
                type="search"
                className="ld-search__input"
                placeholder="Search products, sellers, categories…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={openHistory}
                onBlur={() => {
                  histCloseRef.current = setTimeout(
                    () => setHistOpen(false),
                    160
                  );
                }}
                aria-label="Search Loemart"
              />
              <button type="submit" className="ld-search__btn">
                Search
              </button>
            </form>

            {histOpen && (
              <div className="ld-history" aria-label="Recent searches">
                <div className="ld-history__head">
                  <span>
                    <Clock size={13} aria-hidden="true" /> Recent searches
                  </span>
                  {histItems.length > 0 && (
                    <button type="button" onClick={clearAllHistory}>
                      Clear
                    </button>
                  )}
                </div>
                {shown.length === 0 ? (
                  <p className="ld-history__empty">
                    {histItems.length === 0
                      ? "No recent searches yet — what you search will show up here."
                      : "No recent searches match what you've typed."}
                  </p>
                ) : (
                  shown.map((term) => (
                    <button
                      key={term}
                      type="button"
                      className="ld-history__item"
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

          <div className="ld-actions">
            <button
              type="button"
              className="ld-pill"
              onClick={go(isLoggedIn() ? ROUTES.account : ROUTES.login)}
            >
              <User size={16} strokeWidth={2.2} aria-hidden="true" />
              {isLoggedIn() ? "Profile" : "Login or Register"}
            </button>
            <button
              type="button"
              className="ld-pill ld-cart"
              onClick={go(ROUTES.cart)}
              aria-label={`Cart, ${cartCount} items`}
            >
              <ShoppingBasket size={16} strokeWidth={2.2} aria-hidden="true" />
              Cart
              {cartCount > 0 && (
                <span className="ld-cart__badge">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      <nav className="ld-nav" aria-label="Primary">
        <div className="ld-container ld-nav__inner">
          {NAV.map((item) => (
            <button
              key={item.path}
              type="button"
              className={`ld-nav__link${
                location.pathname === item.path ? " active" : ""
              }`}
              onClick={go(item.path)}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            className="ld-nav__cta"
            onClick={go(ROUTES.sell)}
          >
            <Sparkles size={14} aria-hidden="true" /> Start Selling
          </button>
        </div>
      </nav>
    </header>
  );
}
