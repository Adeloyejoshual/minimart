// src/loemart/mobile/MobileTopBar.jsx (or src/components/MobileTopBar.jsx)
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  FiSearch,
  FiShoppingBag,
  FiUser,
  FiMenu,
  FiX,
  FiLogOut,
  FiPackage,
  FiHeart,
  FiChevronDown,
  FiBell
} from 'react-icons/fi';

/* ==========================================================================
   AUTH & STORAGE HELPER UTILITIES (SYNCHRONOUS & FAILSAFE)
   ========================================================================== */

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
  'bearer_token'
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
  'profile'
];

const CART_KEYS = [
  'mm_cart',
  'lm-cart',
  'lm_cart',
  'cart',
  'loemart_cart',
  'loemart-cart',
  'cart_items'
];

/** Read cookies synchronously */
function getCookie(name) {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp('(^|;\\s*)(' + name + ')=([^;]*)'));
  return match ? decodeURIComponent(match[3]) : null;
}

/** Check if a string looks like a JWT or valid auth token */
function isTokenValid(val) {
  if (!val || typeof val !== 'string') return false;
  const cleaned = val.trim().replace(/^"|"$/g, '');
  if (!cleaned || cleaned === 'null' || cleaned === 'undefined') return false;
  return cleaned.length > 10;
}

/** Parse JSON safely */
function safeParse(str) {
  if (!str || typeof str !== 'string') return null;
  try {
    return JSON.parse(str);
  } catch {
    return null;
  }
}

/** Synchronous auth scan across localStorage, sessionStorage, and cookies */
function scanAuthSync() {
  if (typeof window === 'undefined') return { isLoggedIn: false, user: null, token: null };

  const storages = [window.localStorage, window.sessionStorage];

  // 1. Check tokens
  let foundToken = null;
  for (const store of storages) {
    if (!store) continue;
    for (const key of TOKEN_KEYS) {
      const raw = store.getItem(key);
      if (isTokenValid(raw)) {
        foundToken = raw.replace(/^"|"$/g, '');
        break;
      }
    }
    if (foundToken) break;
  }

  // Fallback to cookie tokens
  if (!foundToken) {
    for (const key of TOKEN_KEYS) {
      const c = getCookie(key);
      if (isTokenValid(c)) {
        foundToken = c;
        break;
      }
    }
  }

  // 2. Check user profiles
  let foundUser = null;
  for (const store of storages) {
    if (!store) continue;
    for (const key of USER_KEYS) {
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = safeParse(raw);
      if (parsed && typeof parsed === 'object') {
        const candidate = parsed.user || parsed.data?.user || parsed.data || parsed;
        if (candidate && (candidate.id || candidate._id || candidate.email || candidate.name || candidate.username || candidate.phone)) {
          foundUser = candidate;
          break;
        }
      }
    }
    if (foundUser) break;
  }

  const isLoggedIn = Boolean(foundToken || foundUser);

  return {
    isLoggedIn,
    token: foundToken,
    user: foundUser
  };
}

/** Calculate total quantity sum from cart items */
function extractCartTotal(payload) {
  if (!payload) return 0;
  if (typeof payload === 'number') return payload;

  const items = Array.isArray(payload)
    ? payload
    : payload.items || payload.data?.items || payload.cart?.items || payload.cart || payload.products;

  if (Array.isArray(items)) {
    return items.reduce((sum, item) => {
      const q = Number(item?.quantity ?? item?.qty ?? item?.count ?? 1);
      return sum + (Number.isFinite(q) && q > 0 ? q : 1);
    }, 0);
  }

  const direct =
    payload.total_qty ??
    payload.total_quantity ??
    payload.totalQty ??
    payload.item_count ??
    payload.itemCount ??
    payload.total_items;

  return Number.isFinite(Number(direct)) ? Math.max(0, Number(direct)) : 0;
}

/** Synchronous cart count calculation */
function scanCartCountSync() {
  if (typeof window === 'undefined') return 0;

  const storages = [window.localStorage, window.sessionStorage];
  let maxCount = 0;

  for (const store of storages) {
    if (!store) continue;
    for (const key of CART_KEYS) {
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = safeParse(raw);
      if (parsed) {
        const count = extractCartTotal(parsed);
        if (count > maxCount) maxCount = count;
      }
    }
  }

  return maxCount;
}

/** Get initials for avatar */
function getInitials(user) {
  if (!user) return 'U';
  const name = user.name || user.fullName || user.username || user.email || '';
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

/* ==========================================================================
   COMPONENT
   ========================================================================== */

export default function MobileTopBar({ onMenuClick, title }) {
  const navigate = useNavigate();
  const location = useLocation();

  // Initialize immediately from localStorage/sessionStorage (No initial flash!)
  const initialAuth = scanAuthSync();
  const [authState, setAuthState] = useState(initialAuth);
  const [cartCount, setCartCount] = useState(() => scanCartCountSync());
  const [searchQuery, setSearchQuery] = useState('');
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const profileMenuRef = useRef(null);

  // Sync auth & cart status
  const refreshState = useCallback(() => {
    const auth = scanAuthSync();
    setAuthState(auth);
    setCartCount(scanCartCountSync());
  }, []);

  // Update on route changes, storage changes, and custom events
  useEffect(() => {
    refreshState();
  }, [location.pathname, refreshState]);

  useEffect(() => {
    const handleStorage = () => refreshState();
    const handleAuthChange = () => refreshState();
    const handleCartChange = (e) => {
      if (e?.detail) {
        setCartCount(extractCartTotal(e.detail));
      } else {
        refreshState();
      }
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('auth-change', handleAuthChange);
    window.addEventListener('user_updated', handleAuthChange);
    window.addEventListener('login', handleAuthChange);
    window.addEventListener('logout', handleAuthChange);
    window.addEventListener('cart-updated', handleCartChange);
    window.addEventListener('cart_changed', handleCartChange);

    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('auth-change', handleAuthChange);
      window.removeEventListener('user_updated', handleAuthChange);
      window.removeEventListener('login', handleAuthChange);
      window.removeEventListener('logout', handleAuthChange);
      window.removeEventListener('cart-updated', handleCartChange);
      window.removeEventListener('cart_changed', handleCartChange);
    };
  }, [refreshState]);

  // Close profile dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setShowProfileMenu(false);
      }
    };
    if (showProfileMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showProfileMenu]);

  // Accurate Cart Navigation
  const handleCartClick = () => {
    const p = window.location.pathname;
    if (p.startsWith('/loemart') && !p.startsWith('/loemart/cart')) {
      navigate('/loemart/cart');
    } else if (p.startsWith('/m') && !p.startsWith('/m/cart')) {
      navigate('/m/cart');
    } else {
      navigate('/cart');
    }
  };

  // Search handler
  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    const p = window.location.pathname;
    const base = p.startsWith('/loemart') ? '/loemart/search' : '/search';
    navigate(`${base}?q=${encodeURIComponent(searchQuery.trim())}`);
  };

  // Logout handler
  const handleLogout = () => {
    TOKEN_KEYS.forEach((k) => {
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    });
    USER_KEYS.forEach((k) => {
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    });

    setAuthState({ isLoggedIn: false, user: null, token: null });
    setShowProfileMenu(false);
    window.dispatchEvent(new Event('auth-change'));
    navigate('/login');
  };

  return (
    <header className="sticky top-0 z-50 bg-white shadow-sm border-b border-gray-100">
      {/* Top row */}
      <div className="flex items-center justify-between px-3.5 py-2.5 max-w-7xl mx-auto">
        {/* Left: Menu & Brand Logo */}
        <div className="flex items-center gap-2.5">
          {onMenuClick && (
            <button
              onClick={onMenuClick}
              aria-label="Open menu"
              className="p-1.5 -ml-1 text-gray-700 hover:text-black focus:outline-none rounded-lg active:bg-gray-100 transition-colors"
            >
              <FiMenu className="w-6 h-6" />
            </button>
          )}

          <Link to="/" className="flex items-center gap-1.5 no-underline">
            <span className="text-xl font-black tracking-tight text-emerald-600">
              LOEMART
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mb-2"></span>
          </Link>
        </div>

        {/* Center: Title (if specified and not on home) */}
        {title && (
          <h1 className="text-sm font-semibold text-gray-800 truncate max-w-[140px]">
            {title}
          </h1>
        )}

        {/* Right Action Icons */}
        <div className="flex items-center gap-2">
          {/* Wishlist Link */}
          <Link
            to="/wishlist"
            aria-label="Wishlist"
            className="p-2 text-gray-600 hover:text-rose-500 rounded-full hover:bg-gray-50 transition-colors"
          >
            <FiHeart className="w-5 h-5" />
          </Link>

          {/* Cart Icon with Dynamic Badge */}
          <button
            onClick={handleCartClick}
            aria-label="Shopping Cart"
            className="relative p-2 text-gray-700 hover:text-emerald-600 rounded-full hover:bg-gray-50 transition-colors focus:outline-none"
          >
            <FiShoppingBag className="w-5 h-5" />
            {cartCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-emerald-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white shadow-sm animate-in zoom-in-75">
                {cartCount > 99 ? '99+' : cartCount}
              </span>
            )}
          </button>

          {/* AUTH SECTION: Initials / Avatar dropdown when logged in, Login button when logged out */}
          {authState.isLoggedIn ? (
            <div className="relative" ref={profileMenuRef}>
              <button
                onClick={() => setShowProfileMenu((prev) => !prev)}
                className="flex items-center gap-1.5 p-1 rounded-full hover:bg-gray-100 focus:outline-none transition-colors border border-gray-200"
                aria-label="User Account"
              >
                {authState.user?.avatar ? (
                  <img
                    src={authState.user.avatar}
                    alt={authState.user.name || 'User'}
                    className="w-7 h-7 rounded-full object-cover"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center uppercase shadow-sm">
                    {getInitials(authState.user)}
                  </div>
                )}
                <FiChevronDown
                  className={`w-3.5 h-3.5 text-gray-500 transition-transform duration-200 ${
                    showProfileMenu ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {/* Profile Dropdown Menu */}
              {showProfileMenu && (
                <div className="absolute right-0 mt-2 w-52 bg-white rounded-xl shadow-xl border border-gray-100 py-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                  <div className="px-3.5 py-2 border-b border-gray-100">
                    <p className="text-xs font-semibold text-gray-800 truncate">
                      {authState.user?.name || authState.user?.username || 'Customer'}
                    </p>
                    <p className="text-[11px] text-gray-500 truncate">
                      {authState.user?.email || authState.user?.phone || 'Logged in'}
                    </p>
                  </div>

                  <Link
                    to="/profile"
                    onClick={() => setShowProfileMenu(false)}
                    className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 hover:text-emerald-600 transition-colors"
                  >
                    <FiUser className="w-4 h-4" />
                    <span>My Account</span>
                  </Link>

                  <Link
                    to="/orders"
                    onClick={() => setShowProfileMenu(false)}
                    className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 hover:text-emerald-600 transition-colors"
                  >
                    <FiPackage className="w-4 h-4" />
                    <span>My Orders</span>
                  </Link>

                  <Link
                    to="/wishlist"
                    onClick={() => setShowProfileMenu(false)}
                    className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 hover:text-emerald-600 transition-colors"
                  >
                    <FiHeart className="w-4 h-4" />
                    <span>Wishlist</span>
                  </Link>

                  <div className="my-1 border-t border-gray-100"></div>

                  <button
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors text-left"
                  >
                    <FiLogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link
              to="/login"
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-sm active:scale-95 transition-all no-underline"
            >
              <FiUser className="w-3.5 h-3.5" />
              <span>Login</span>
            </Link>
          )}
        </div>
      </div>

      {/* Search Input Bar */}
      <div className="px-3.5 pb-2.5 max-w-7xl mx-auto">
        <form onSubmit={handleSearchSubmit} className="relative w-full">
          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search phones, fashion, groceries..."
            className="w-full pl-9 pr-8 py-2 bg-gray-50 hover:bg-gray-100/80 focus:bg-white text-xs text-gray-800 placeholder-gray-400 rounded-lg border border-gray-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5"
            >
              <FiX className="w-3.5 h-3.5" />
            </button>
          )}
        </form>
      </div>
    </header>
  );
}