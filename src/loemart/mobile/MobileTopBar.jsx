import React, { forwardRef, useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import './styles/MobileTopBar.css';

/* ══════════════════════════════════════════════════════════
   Deep Storage & Auth Scanner
   ══════════════════════════════════════════════════════════ */
/* App.jsx stores the buyer session under marketplace_token,
   so it is checked first. Legacy keys remain as fallbacks. */
const TOKEN_KEYS = [
  'marketplace_token',
  'token',
  'buyer_token',
  'auth_token',
  'authToken',
  'access_token',
  'accessToken',
  'lm_token',
  'lm-token',
  'jwt',
  'bearer_token',
];

const USER_KEYS = [
  'user',
  'buyer',
  'lm-user',
  'lm_user',
  'authUser',
  'currentUser',
  'userInfo',
  'userData',
  'profile',
];

function cleanToken(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/^Bearer\s+/i, '').replace(/^"|"$/g, '').trim();
  if (
    !cleaned ||
    cleaned === 'null' ||
    cleaned === 'undefined' ||
    cleaned === 'false' ||
    cleaned === '{}'
  ) {
    return null;
  }
  return cleaned;
}

function scanAuthSync() {
  const storages = [];
  try { if (typeof localStorage !== 'undefined') storages.push(localStorage); } catch {}
  try { if (typeof sessionStorage !== 'undefined') storages.push(sessionStorage); } catch {}

  let foundToken = null;
  let foundUser = null;

  for (const store of storages) {
    for (const k of TOKEN_KEYS) {
      try {
        const val = cleanToken(store.getItem(k));
        if (val && val.length > 10) {
          foundToken = val;
          break;
        }
      } catch {}
    }
    if (foundToken) break;
  }

  for (const store of storages) {
    for (const k of USER_KEYS) {
      try {
        const raw = store.getItem(k);
        if (raw && raw !== 'null' && raw !== 'undefined') {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            const u = parsed.user || parsed.data?.user || parsed.data || parsed;
            if (u && (u.id || u._id || u.email || u.name)) {
              foundUser = u;
              if (!foundToken && (parsed.token || parsed.accessToken || u.token)) {
                foundToken = cleanToken(parsed.token || parsed.accessToken || u.token);
              }
              break;
            }
          }
        }
      } catch {}
    }
    if (foundUser) break;
  }

  if (!foundToken) {
    const jwtRegex = /ey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;
    for (const store of storages) {
      try {
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i);
          const val = store.getItem(key);
          if (typeof val === 'string') {
            const match = val.match(jwtRegex);
            if (match) {
              foundToken = match[0];
              break;
            }
          }
        }
      } catch {}
      if (foundToken) break;
    }
  }

  if (!foundToken && typeof document !== 'undefined' && document.cookie) {
    try {
      const match = document.cookie.match(
        /(?:^|;\s*)(?:marketplace_token|token|jwt|access_token|buyer_token)=([^;]+)/
      );
      if (match && match[1]) foundToken = cleanToken(decodeURIComponent(match[1]));
    } catch {}
  }

  return {
    token: foundToken,
    user: foundUser,
    isLoggedIn: Boolean(foundToken || foundUser),
  };
}

function getUserInitials(user) {
  if (!user || typeof user !== 'object') return 'ME';

  const f = (user.first_name || user.firstName || '').trim();
  const l = (user.last_name || user.lastName || '').trim();
  if (f && l) return (f[0] + l[0]).toUpperCase();
  if (f) return f.slice(0, 2).toUpperCase();

  const name = (user.name || user.full_name || user.fullName || user.username || user.store_name || user.email || '').trim();
  if (!name) return 'ME';

  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

/* ══════════════════════════════════════════════════════════
   COMPONENT
   ══════════════════════════════════════════════════════════ */
/* Category click → canonical /search?category=<slug> ("Phones" → phones) */
const categorySlug = (s) =>
  String(s || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const MobileTopBar = forwardRef(function MobileTopBar(
  {
    categories = [],
    activeCategory = 'All',
    onSelectCategory,
    onOpenDrawer,
    onSearchClick,
    onCartClick,
    cartCount = 0,
  },
  ref
) {
  const navigate = useNavigate();
  const location = useLocation();

  const [authState, setAuthState] = useState(() => scanAuthSync());

  const syncAuth = useCallback(async () => {
    const current = scanAuthSync();
    if (current.isLoggedIn) {
      setAuthState(current);
      return;
    }

    try {
      const headers = { Accept: 'application/json' };
      if (current.token) headers['Authorization'] = `Bearer ${current.token}`;

      const res = await fetch('/api/users/me', {
        headers,
        credentials: 'include',
      });

      if (res.ok) {
        const json = await res.json();
        const serverUser = json?.user || json?.data?.user || json?.data || json;
        if (serverUser && (serverUser.id || serverUser.email)) {
          try {
            localStorage.setItem('user', JSON.stringify(serverUser));
          } catch {}
          setAuthState({ isLoggedIn: true, user: serverUser, token: current.token });
          return;
        }
      }
    } catch {}

    setAuthState({ isLoggedIn: false, user: null, token: null });
  }, []);

  useEffect(() => {
    syncAuth();

    window.addEventListener('storage', syncAuth);
    window.addEventListener('focus', syncAuth);
    window.addEventListener('auth-changed', syncAuth);
    window.addEventListener('user-logged-in', syncAuth);
    window.addEventListener('login', syncAuth);
    window.addEventListener('logout', syncAuth);

    return () => {
      window.removeEventListener('storage', syncAuth);
      window.removeEventListener('focus', syncAuth);
      window.removeEventListener('auth-changed', syncAuth);
      window.removeEventListener('user-logged-in', syncAuth);
      window.removeEventListener('login', syncAuth);
      window.removeEventListener('logout', syncAuth);
    };
  }, [syncAuth, location.pathname]);

  const handleAccountClick = (e) => {
    e?.preventDefault();
    if (authState.isLoggedIn) {
      navigate('/profile');
    } else {
      navigate('/login', { state: { from: window.location.pathname } });
    }
  };

  const handleSearchClick = (e) => {
    e?.preventDefault();
    if (typeof onSearchClick === 'function') {
      onSearchClick();
    } else {
      navigate('/m/search');
    }
  };

  // Navigates to `/shop/cart` (matching MarketDetailHeader)
  const handleCartClick = (e) => {
    e?.preventDefault();
    if (typeof onCartClick === 'function') {
      onCartClick();
    } else {
      navigate('/shop/cart');
    }
  };

  const handleCategoryClick = (cat) => {
    const catName = typeof cat === 'object' ? cat.name || cat.title : cat;
    if (onSelectCategory) {
      onSelectCategory(catName);
    } else if (catName === 'All') {
      navigate('/m/search');
    } else {
      navigate(`/search?category=${categorySlug(catName)}`);
    }
  };

  const defaultCategories = ['All', 'Phones', 'Fashion', 'Beauty', 'Electronics', 'Computers', 'Watches'];
  const rawCats = categories.length > 0 ? categories : defaultCategories;
  const displayCats = rawCats.map((c) => (typeof c === 'object' ? c.name || c.title : c));
  const finalCats = displayCats.includes('All') ? displayCats : ['All', ...displayCats];

  const initials = getUserInitials(authState.user);
  const numericCartCount = Number(cartCount) || 0;

  return (
    <header className="mtb-header-sticky" ref={ref}>
      {/* ── ROW 1: Brand + Actions ── */}
      <div className="mtb-row-top">
        <button
          type="button"
          className="mtb-menu-btn"
          onClick={() => onOpenDrawer && onOpenDrawer()}
          aria-label="Open Menu"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            style={{ width: 22, height: 22, minWidth: 22, minHeight: 22, flexShrink: 0 }}
          >
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>

        <div className="mtb-brand-logo" onClick={() => navigate('/')}>
          <span className="mtb-logo-icon">🛍️</span>
          <span className="mtb-logo-text">Loemart</span>
        </div>

        <div className="mtb-actions-right">
          {/* Wishlist */}
          <button
            type="button"
            className="mtb-icon-btn"
            onClick={() => {
              if (authState.isLoggedIn) navigate('/saved');
              else navigate('/login', { state: { from: '/saved' } });
            }}
            aria-label="Saved Items"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              style={{ width: 20, height: 20, minWidth: 20, minHeight: 20, flexShrink: 0 }}
            >
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
          </button>

          {/* Cart Button */}
          <button
            type="button"
            className="mtb-icon-btn mtb-cart-btn"
            onClick={handleCartClick}
            aria-label={`View cart with ${numericCartCount} items`}
            style={{ position: 'relative' }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              style={{ width: 20, height: 20, minWidth: 20, minHeight: 20, flexShrink: 0 }}
            >
              <circle cx="9" cy="21" r="1" />
              <circle cx="20" cy="21" r="1" />
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
            </svg>
            {numericCartCount > 0 && (
              <span
                className="mtb-cart-badge"
                style={{
                  position: 'absolute',
                  top: '-2px',
                  right: '-2px',
                  minWidth: '17px',
                  height: '17px',
                  padding: '0 4px',
                  borderRadius: '999px',
                  background: 'var(--o, #ff6000)',
                  color: '#fff',
                  fontSize: '10px',
                  fontWeight: '800',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  lineHeight: 1,
                  border: '1.5px solid #fff',
                  boxSizing: 'border-box',
                  pointerEvents: 'none', // Prevents badge from swallowing click events
                }}
              >
                {numericCartCount > 99 ? '99+' : numericCartCount}
              </span>
            )}
          </button>

          {/* Account */}
          {authState.isLoggedIn ? (
            <button
              type="button"
              className="mtb-icon-btn mtb-avatar-btn"
              onClick={handleAccountClick}
              aria-label="Profile"
              title="My Profile"
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                background: '#ff6000',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                fontSize: '0.82rem',
                border: 'none',
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(255, 96, 0, 0.3)',
              }}
            >
              <span className="mtb-avatar-initials">{initials}</span>
            </button>
          ) : (
            <button
              type="button"
              className="mtb-auth-btn"
              onClick={handleAccountClick}
              aria-label="Login or Register"
            >
              Login
            </button>
          )}
        </div>
      </div>

      {/* ── ROW 2: Search ── */}
      <div className="mtb-row-search">
        <div
          className="mtb-search-box"
          onClick={handleSearchClick}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') handleSearchClick(e);
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            style={{ width: 18, height: 18, minWidth: 18, minHeight: 18, flexShrink: 0 }}
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <span className="mtb-search-placeholder">
            Search products, brands, campaigns...
          </span>
          <button
            type="button"
            className="mtb-filter-trigger"
            aria-label="Filters"
            onClick={(e) => {
              e.stopPropagation();
              handleSearchClick(e);
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              style={{ width: 18, height: 18, minWidth: 18, minHeight: 18, flexShrink: 0 }}
            >
              <line x1="4" y1="21" x2="4" y2="14" />
              <line x1="4" y1="10" x2="4" y2="3" />
              <line x1="12" y1="21" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12" y2="3" />
              <line x1="20" y1="21" x2="20" y2="16" />
              <line x1="20" y1="12" x2="20" y2="3" />
              <line x1="1" y1="14" x2="7" y2="14" />
              <line x1="9" y1="8" x2="15" y2="8" />
              <line x1="17" y1="16" x2="23" y2="16" />
            </svg>
          </button>
        </div>
      </div>

      {/* ── ROW 3: Category Pills ── */}
      <div className="mtb-row-categories">
        <div className="mtb-cat-scroll">
          {finalCats.map((cat, idx) => {
            const isSelected =
              String(cat).toLowerCase() ===
              String(activeCategory).toLowerCase();
            return (
              <button
                type="button"
                key={cat || idx}
                className={`mtb-cat-pill ${isSelected ? 'active' : ''}`}
                onClick={() => handleCategoryClick(cat)}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
});

export default MobileTopBar;
