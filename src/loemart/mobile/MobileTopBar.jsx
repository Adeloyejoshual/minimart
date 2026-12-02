import React, { forwardRef, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import './styles/MobileTopBar.css';

/* ══════════════════════════════════════════════════════════
   Comprehensive Auth Helpers
══════════════════════════════════════════════════════════ */
const TOKEN_KEYS = [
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
  'user_token',
];

const USER_KEYS = [
  'user',
  'buyer',
  'lm-user',
  'lm_user',
  'authUser',
  'auth_user',
  'currentUser',
  'current_user',
  'userInfo',
  'userData',
  'auth',
  'profile',
];

function isValidString(val) {
  return (
    typeof val === 'string' &&
    val.trim() !== '' &&
    val !== 'null' &&
    val !== 'undefined' &&
    val !== 'false' &&
    val !== '{}'
  );
}

function getAuthToken() {
  // 1. Check direct token keys in localStorage & sessionStorage
  for (const k of TOKEN_KEYS) {
    const val = localStorage.getItem(k) || sessionStorage.getItem(k);
    if (isValidString(val)) return val;
  }

  // 2. Check tokens embedded inside user/auth JSON objects
  for (const k of USER_KEYS) {
    try {
      const raw = localStorage.getItem(k) || sessionStorage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw);
        const token =
          parsed?.token ||
          parsed?.accessToken ||
          parsed?.access_token ||
          parsed?.jwt ||
          parsed?.data?.token ||
          parsed?.data?.accessToken;
        if (isValidString(token)) return token;
      }
    } catch {
      /* ignore parse error */
    }
  }

  // 3. Fallback: Check document.cookie for token/jwt
  try {
    if (typeof document !== 'undefined' && document.cookie) {
      const match = document.cookie.match(
        /(?:^|;\s*)(?:token|buyer_token|access_token|jwt|lm_token)=([^;]+)/
      );
      if (match && isValidString(match[1])) return decodeURIComponent(match[1]);
    }
  } catch {
    /* ignore cookie error */
  }

  return null;
}

function getStoredUser() {
  for (const k of USER_KEYS) {
    try {
      const raw = localStorage.getItem(k) || sessionStorage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const userObj = parsed.user || parsed.data?.user || parsed.data || parsed;
          if (
            userObj &&
            typeof userObj === 'object' &&
            (userObj.id ||
              userObj._id ||
              userObj.user_id ||
              userObj.userId ||
              userObj.email ||
              userObj.name ||
              userObj.phone)
          ) {
            return userObj;
          }
        }
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

function getUserInitials(user) {
  if (!user) return '';
  const firstName = user.first_name || user.firstName || '';
  const lastName = user.last_name || user.lastName || '';
  
  if (firstName || lastName) {
    return `${firstName[0] || ''}${lastName[0] || ''}`.toUpperCase();
  }

  const name =
    user.name ||
    user.full_name ||
    user.fullName ||
    user.username ||
    user.email ||
    '';

  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/* ══════════════════════════════════════════════════════════
   COMPONENT
══════════════════════════════════════════════════════════ */
const MobileTopBar = forwardRef(function MobileTopBar(
  {
    categories = [],
    activeCategory = 'All',
    onSelectCategory,
    onOpenDrawer,
    onSearchClick,
    cartCount = 0,
  },
  ref
) {
  const navigate = useNavigate();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [initials, setInitials] = useState('');

  const refreshAuth = useCallback(async () => {
    const token = getAuthToken();
    const user = getStoredUser();

    if (token || user) {
      setIsLoggedIn(true);
      setInitials(getUserInitials(user));
      return;
    }

    // If local storage is empty, check for active cookie session
    try {
      const endpoints = ['/api/auth/me', '/api/users/profile', '/api/buyer/me'];
      for (const endpoint of endpoints) {
        const res = await fetch(endpoint, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const json = await res.json();
          const fetchedUser = json?.data?.user || json?.data || json?.user || null;
          if (fetchedUser) {
            setIsLoggedIn(true);
            setInitials(getUserInitials(fetchedUser));
            try {
              localStorage.setItem('user', JSON.stringify(fetchedUser));
            } catch {}
            return;
          }
        }
      }
    } catch {
      /* network fail, keep logged out */
    }

    setIsLoggedIn(false);
    setInitials('');
  }, []);

  useEffect(() => {
    refreshAuth();

    // Listen across windows, tabs, and login events
    window.addEventListener('storage', refreshAuth);
    window.addEventListener('focus', refreshAuth);
    window.addEventListener('auth-changed', refreshAuth);
    window.addEventListener('auth-change', refreshAuth);
    window.addEventListener('user-logged-in', refreshAuth);
    window.addEventListener('user-login', refreshAuth);
    window.addEventListener('login', refreshAuth);
    window.addEventListener('logout', refreshAuth);

    return () => {
      window.removeEventListener('storage', refreshAuth);
      window.removeEventListener('focus', refreshAuth);
      window.removeEventListener('auth-changed', refreshAuth);
      window.removeEventListener('auth-change', refreshAuth);
      window.removeEventListener('user-logged-in', refreshAuth);
      window.removeEventListener('user-login', refreshAuth);
      window.removeEventListener('login', refreshAuth);
      window.removeEventListener('logout', refreshAuth);
    };
  }, [refreshAuth]);

  const handleSearchClick = () => {
    if (typeof onSearchClick === 'function') {
      onSearchClick();
    } else {
      navigate('/m/search');
    }
  };

  const handleCategoryClick = (cat) => {
    const catName = typeof cat === 'object' ? cat.name || cat.title : cat;

    if (onSelectCategory) {
      onSelectCategory(catName);
    } else if (catName === 'All') {
      navigate('/m/search');
    } else {
      navigate(`/m/search?category=${encodeURIComponent(catName)}`);
    }
  };

  const handleAccountClick = () => {
    if (isLoggedIn) {
      navigate('/profile');
    } else {
      navigate('/login', { state: { from: window.location.pathname } });
    }
  };

  const defaultCategories = [
    'All',
    'Phones',
    'Fashion',
    'Beauty',
    'Electronics',
    'Computers',
    'Watches',
  ];
  const rawCats = categories.length > 0 ? categories : defaultCategories;
  const displayCats = rawCats.map((c) =>
    typeof c === 'object' ? c.name || c.title : c
  );
  const finalCats = displayCats.includes('All')
    ? displayCats
    : ['All', ...displayCats];

  return (
    <header className="mtb-header-sticky" ref={ref}>
      {/* ── ROW 1: Brand + Actions ── */}
      <div className="mtb-row-top">
        <button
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
            className="mtb-icon-btn"
            onClick={() => {
              if (isLoggedIn) navigate('/saved');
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

          {/* Cart with Live Count */}
          <button
            className="mtb-icon-btn mtb-cart-btn"
            onClick={() => navigate('/cart')}
            aria-label="Cart"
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
            {cartCount > 0 && (
              <span className="mtb-cart-badge">
                {cartCount > 99 ? '99+' : cartCount}
              </span>
            )}
          </button>

          {/* Account Profile / Login Button */}
          {isLoggedIn ? (
            <button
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
                fontWeight: 800,
                fontSize: '0.8rem',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {initials ? (
                <span className="mtb-avatar-initials">{initials}</span>
              ) : (
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#fff"
                  strokeWidth="2.2"
                >
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              )}
            </button>
          ) : (
            <button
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
            if (e.key === 'Enter' || e.key === ' ') handleSearchClick();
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
            className="mtb-filter-trigger"
            aria-label="Filters"
            onClick={(e) => {
              e.stopPropagation();
              handleSearchClick();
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

      {/* ── ROW 3: Categories ── */}
      <div className="mtb-row-categories">
        <div className="mtb-cat-scroll">
          {finalCats.map((cat, idx) => {
            const isSelected =
              String(cat).toLowerCase() ===
              String(activeCategory).toLowerCase();
            return (
              <button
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