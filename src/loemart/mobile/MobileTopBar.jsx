
import React, {
  forwardRef,
  useState,
  useEffect,
  useCallback,
} from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import './styles/MobileTopBar.css';

/* =========================================================
   AUTHENTICATION STORAGE KEYS
========================================================= */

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

/* =========================================================
   TOKEN CLEANER
========================================================= */

function cleanToken(raw) {
  if (!raw || typeof raw !== 'string') return null;

  const cleaned = raw
    .replace(/^Bearer\s+/i, '')
    .replace(/^"|"$/g, '')
    .trim();

  if (
    !cleaned ||
    ['null', 'undefined', 'false', '{}'].includes(cleaned)
  ) {
    return null;
  }

  return cleaned;
}

/* =========================================================
   DEEP AUTHENTICATION SCANNER
========================================================= */

function scanAuthSync() {
  const storages = [];

  try {
    if (typeof localStorage !== 'undefined') {
      storages.push(localStorage);
    }
  } catch {}

  try {
    if (typeof sessionStorage !== 'undefined') {
      storages.push(sessionStorage);
    }
  } catch {}

  let foundToken = null;
  let foundUser = null;

  // 1. Search known token keys.
  for (const store of storages) {
    for (const key of TOKEN_KEYS) {
      try {
        const token = cleanToken(store.getItem(key));

        if (token && token.length > 10) {
          foundToken = token;
          break;
        }
      } catch {}
    }

    if (foundToken) break;
  }

  // 2. Search known user keys.
  for (const store of storages) {
    for (const key of USER_KEYS) {
      try {
        const raw = store.getItem(key);

        if (!raw || raw === 'null' || raw === 'undefined') {
          continue;
        }

        const parsed = JSON.parse(raw);

        if (!parsed || typeof parsed !== 'object') continue;

        const user =
          parsed.user ||
          parsed.data?.user ||
          parsed.data ||
          parsed;

        if (
          user &&
          typeof user === 'object' &&
          (user.id || user._id || user.email || user.name)
        ) {
          foundUser = user;

          if (!foundToken) {
            foundToken = cleanToken(
              parsed.token ||
              parsed.accessToken ||
              user.token
            );
          }

          break;
        }
      } catch {}
    }

    if (foundUser) break;
  }

  // 3. Search storage for JWT patterns.
  if (!foundToken) {
    const jwtRegex =
      /ey[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;

    for (const store of storages) {
      try {
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i);
          const value = store.getItem(key);

          if (typeof value !== 'string') continue;

          const match = value.match(jwtRegex);

          if (match) {
            foundToken = match[0];
            break;
          }
        }
      } catch {}

      if (foundToken) break;
    }
  }

  // 4. Check accessible cookies.
  if (
    !foundToken &&
    typeof document !== 'undefined' &&
    document.cookie
  ) {
    try {
      const match = document.cookie.match(
        /(?:^|;\s*)(?:token|jwt|access_token|buyer_token)=([^;]+)/
      );

      if (match?.[1]) {
        foundToken = cleanToken(decodeURIComponent(match[1]));
      }
    } catch {}
  }

  return {
    token: foundToken,
    user: foundUser,
    isLoggedIn: Boolean(foundToken || foundUser),
  };
}

/* =========================================================
   USER AVATAR INITIALS
========================================================= */

function getUserInitials(user) {
  if (!user || typeof user !== 'object') return 'ME';

  const firstName = (
    user.first_name ||
    user.firstName ||
    ''
  ).trim();

  const lastName = (
    user.last_name ||
    user.lastName ||
    ''
  ).trim();

  if (firstName && lastName) {
    return (firstName[0] + lastName[0]).toUpperCase();
  }

  if (firstName) {
    return firstName.slice(0, 2).toUpperCase();
  }

  const name = (
    user.name ||
    user.full_name ||
    user.fullName ||
    user.username ||
    user.store_name ||
    user.email ||
    ''
  ).trim();

  if (!name) return 'ME';

  const parts = name.split(/\s+/).filter(Boolean);

  if (parts.length >= 2) {
    return (
      parts[0][0] +
      parts[parts.length - 1][0]
    ).toUpperCase();
  }

  return name.slice(0, 2).toUpperCase();
}

/* =========================================================
   MOBILE TOP BAR
========================================================= */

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
  const location = useLocation();

  // Initialize authentication immediately.
  const [authState, setAuthState] = useState(() => scanAuthSync());

  /* =======================================================
     AUTHENTICATION SYNCHRONIZATION
  ======================================================= */

  const syncAuth = useCallback(async () => {
    const current = scanAuthSync();

    if (current.isLoggedIn) {
      setAuthState(current);
      return;
    }

    // Check the backend for cookie-based authentication.
    try {
      const response = await fetch('/api/users/me', {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        credentials: 'include',
      });

      if (response.ok) {
        const json = await response.json();

        const serverUser =
          json?.user ||
          json?.data?.user ||
          json?.data ||
          json;

        if (
          serverUser &&
          (serverUser.id || serverUser._id || serverUser.email)
        ) {
          try {
            localStorage.setItem(
              'user',
              JSON.stringify(serverUser)
            );
          } catch {}

          setAuthState({
            isLoggedIn: true,
            user: serverUser,
            token: current.token,
          });

          return;
        }
      }
    } catch {}

    setAuthState({
      isLoggedIn: false,
      user: null,
      token: null,
    });
  }, []);

  useEffect(() => {
    syncAuth();

    const events = [
      'storage',
      'focus',
      'auth-changed',
      'user-logged-in',
      'login',
      'logout',
    ];

    events.forEach((event) => {
      window.addEventListener(event, syncAuth);
    });

    return () => {
      events.forEach((event) => {
        window.removeEventListener(event, syncAuth);
      });
    };
  }, [syncAuth, location.pathname]);

  /* =======================================================
     ACCOUNT NAVIGATION
  ======================================================= */

  const handleAccountClick = useCallback(() => {
    if (authState.isLoggedIn) {
      navigate('/profile');
    } else {
      navigate('/login', {
        state: {
          from: location.pathname,
        },
      });
    }
  }, [authState.isLoggedIn, navigate, location.pathname]);

  /* =======================================================
     CART NAVIGATION
  ======================================================= */

  const handleCartClick = useCallback(() => {
    // Navigate to the marketplace cart page.
    navigate('/cart');
  }, [navigate]);

  /* =======================================================
     WISHLIST NAVIGATION
  ======================================================= */

  const handleWishlistClick = useCallback(() => {
    if (authState.isLoggedIn) {
      navigate('/saved');
    } else {
      navigate('/login', {
        state: {
          from: '/saved',
        },
      });
    }
  }, [authState.isLoggedIn, navigate]);

  /* =======================================================
     SEARCH NAVIGATION
  ======================================================= */

  const handleSearchClick = useCallback(() => {
    if (typeof onSearchClick === 'function') {
      onSearchClick();
      return;
    }

    navigate('/m/search');
  }, [onSearchClick, navigate]);

  /* =======================================================
     CATEGORY NAVIGATION
  ======================================================= */

  const handleCategoryClick = useCallback(
    (category) => {
      const categoryName =
        typeof category === 'object'
          ? category.name || category.title
          : category;

      if (!categoryName) return;

      if (typeof onSelectCategory === 'function') {
        onSelectCategory(categoryName);
        return;
      }

      if (categoryName === 'All') {
        navigate('/m/search');
        return;
      }

      navigate(
        `/m/search?category=${encodeURIComponent(categoryName)}`
      );
    },
    [onSelectCategory, navigate]
  );

  /* =======================================================
     CATEGORY DATA
  ======================================================= */

  const defaultCategories = [
    'All',
    'Phones',
    'Fashion',
    'Beauty',
    'Electronics',
    'Computers',
    'Watches',
  ];

  const rawCategories =
    categories.length > 0
      ? categories
      : defaultCategories;

  const displayCategories = rawCategories
    .map((category) =>
      typeof category === 'object'
        ? category.name || category.title
        : category
    )
    .filter(Boolean);

  const finalCategories = displayCategories.includes('All')
    ? displayCategories
    : ['All', ...displayCategories];

  const initials = getUserInitials(authState.user);

  const numericCartCount = Math.max(
    0,
    Number(cartCount) || 0
  );

  /* =======================================================
     RENDER
  ======================================================= */

  return (
    <header className="mtb-header-sticky" ref={ref}>

      {/* =================================================
          ROW 1: BRAND AND ACTIONS
      ================================================= */}

      <div className="mtb-row-top">

        {/* MENU BUTTON */}

        <button
          type="button"
          className="mtb-menu-btn"
          onClick={() => onOpenDrawer?.()}
          aria-label="Open Menu"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>

        {/* LOEMART BRAND */}

        <div
          className="mtb-brand-logo"
          onClick={() => navigate('/')}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' ||
              event.key === ' '
            ) {
              navigate('/');
            }
          }}
        >
          <span className="mtb-logo-icon">🛍️</span>
          <span className="mtb-logo-text">Loemart</span>
        </div>

        {/* RIGHT ACTIONS */}

        <div className="mtb-actions-right">

          {/* WISHLIST */}

          <button
            type="button"
            className="mtb-icon-btn"
            onClick={handleWishlistClick}
            aria-label="Saved Items"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
          </button>

          {/* CART */}

          <button
            type="button"
            className="mtb-icon-btn mtb-cart-btn"
            onClick={handleCartClick}
            aria-label={`Cart, ${numericCartCount} items`}
            style={{
              position: 'relative',
              cursor: 'pointer',
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="9" cy="21" r="1" />
              <circle cx="20" cy="21" r="1" />
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
            </svg>

            {numericCartCount > 0 && (
              <span className="mtb-cart-badge">
                {numericCartCount > 99
                  ? '99+'
                  : numericCartCount}
              </span>
            )}
          </button>

          {/* ACCOUNT */}

          {authState.isLoggedIn ? (
            <button
              type="button"
              className="mtb-icon-btn mtb-avatar-btn"
              onClick={handleAccountClick}
              aria-label="My Profile"
              title="My Profile"
              style={{
                width: 34,
                height: 34,
                minWidth: 34,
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
              <span className="mtb-avatar-initials">
                {initials}
              </span>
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

      {/* =================================================
          ROW 2: SEARCH
      ================================================= */}

      <div className="mtb-row-search">

        <div
          className="mtb-search-box"
          onClick={handleSearchClick}
          role="button"
          tabIndex={0}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' ||
              event.key === ' '
            ) {
              event.preventDefault();
              handleSearchClick();
            }
          }}
          aria-label="Search products"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
          >
            <circle cx="11" cy="11" r="8" />
            <line
              x1="21"
              y1="21"
              x2="16.65"
              y2="16.65"
            />
          </svg>

          <span className="mtb-search-placeholder">
            Search products, brands, campaigns...
          </span>

          {/* FILTER BUTTON */}

          <button
            type="button"
            className="mtb-filter-trigger"
            aria-label="Open Search Filters"
            onClick={(event) => {
              event.stopPropagation();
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

      {/* =================================================
          ROW 3: CATEGORY PILLS
      ================================================= */}

      <div className="mtb-row-categories">
        <div className="mtb-cat-scroll">

          {finalCategories.map((category, index) => {
            const isSelected =
              String(category).toLowerCase() ===
              String(activeCategory).toLowerCase();

            return (
              <button
                type="button"
                key={`${category}-${index}`}
                className={`mtb-cat-pill ${
                  isSelected ? 'active' : ''
                }`}
                onClick={() => handleCategoryClick(category)}
                aria-pressed={isSelected}
              >
                {category}
              </button>
            );
          })}

        </div>
      </div>

    </header>
  );
});

export default MobileTopBar;
