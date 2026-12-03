import React, { useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  FiX,
  FiHome,
  FiSearch,
  FiGrid,
  FiTag,
  FiShoppingCart,
  FiPackage,
  FiHeart,
  FiUser,
  FiGift,
  FiAward,
  FiPercent,
  FiSettings,
  FiHeadphones,
  FiTruck,
  FiRefreshCw,
  FiHelpCircle,
  FiFileText,
  FiLogIn,
  FiChevronRight,
  FiLogOut,
} from 'react-icons/fi';

import './MarketHamburgerMenu.css';

const MENU_SECTIONS = [
  {
    title: 'SHOP',
    items: [
      { label: 'Home', path: '/loemart', icon: FiHome },
      { label: 'Shop All Products', path: '/catalog', icon: FiGrid },
      { label: 'Search Products', path: '/m/search', icon: FiSearch },
      { label: 'Hot Deals', path: '/deals', icon: FiTag },
    ],
  },
  {
    title: 'MY SHOPPING',
    items: [
      { label: 'My Cart', path: '/shop/cart', icon: FiShoppingCart },
      { label: 'My Orders', path: '/shop/orders', icon: FiPackage },
      { label: 'Saved Products', path: '/saved', icon: FiHeart },
    ],
  },
  {
    title: 'ACCOUNT & REWARDS',
    items: [
      { label: 'My Profile', path: '/profile', icon: FiUser },
      { label: 'My Coupons', path: '/coupons', icon: FiPercent },
      { label: 'Loemart Rewards', path: '/spin', icon: FiGift },
      { label: 'Leaderboard', path: '/leaderboard', icon: FiAward },
      { label: 'Account Settings', path: '/settings', icon: FiSettings },
    ],
  },
  {
    title: 'CUSTOMER SERVICE',
    items: [
      { label: 'Customer Care', path: '/support', icon: FiHeadphones },
      { label: 'Delivery Information', path: '/help', icon: FiTruck },
      { label: 'Returns & Refunds', path: '/return-policy', icon: FiRefreshCw },
      { label: 'FAQ', path: '/faq', icon: FiHelpCircle },
    ],
  },
];

const LEGAL_ITEMS = [
  { label: 'Terms of Service', path: '/terms' },
  { label: 'Privacy Policy', path: '/privacy' },
];

function getUserName(user) {
  if (!user) return 'Guest Shopper';

  return (
    user.name ||
    user.full_name ||
    user.fullName ||
    [user.first_name, user.last_name].filter(Boolean).join(' ') ||
    user.email ||
    'Loemart Shopper'
  );
}

function getInitials(user) {
  if (!user) return 'G';

  const name = getUserName(user);
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (parts.length > 1) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  return name.slice(0, 2).toUpperCase();
}

export default function MarketHamburgerMenu({
  open = false,
  onClose,
  user = null,
  onLogout,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const drawerRef = useRef(null);
  const closeButtonRef = useRef(null);
  const lastPathRef = useRef(location.pathname);

  const isLoggedIn = Boolean(user);

  /* Keep the closed drawer out of the tab order and screen readers.
     Set as a DOM attribute because React 18 does not support `inert`. */
  useEffect(() => {
    const el = drawerRef.current;
    if (!el) return;

    if (open) el.removeAttribute('inert');
    else el.setAttribute('inert', '');
  }, [open]);

  /* Lock body scroll, focus the close button, close on Escape. */
  useEffect(() => {
    if (!open) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    closeButtonRef.current?.focus();

    const handleEscape = (event) => {
      if (event.key === 'Escape') onClose?.();
    };

    window.addEventListener('keydown', handleEscape);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleEscape);
    };
  }, [open, onClose]);

  /* Close when the route changes (for example the browser back button).
     Skips the first render so an open drawer is not closed on mount. */
  useEffect(() => {
    if (lastPathRef.current !== location.pathname) {
      lastPathRef.current = location.pathname;
      if (open) onClose?.();
    }
  }, [location.pathname, open, onClose]);

  const navigateTo = (path) => {
    onClose?.();
    navigate(path);
  };

  const isActive = (path) => {
    if (path === '/loemart') {
      return location.pathname === '/loemart' || location.pathname === '/';
    }

    return (
      location.pathname === path || location.pathname.startsWith(`${path}/`)
    );
  };

  const handleLogout = () => {
    onClose?.();

    if (typeof onLogout === 'function') {
      onLogout();
      return;
    }

    navigate('/auth');
  };

  return (
    <>
      <div
        className={`lmm-backdrop ${open ? 'lmm-backdrop--visible' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        ref={drawerRef}
        className={`lmm-drawer ${open ? 'lmm-drawer--open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Loemart Market navigation"
        aria-hidden={!open}
      >
        {/* HEADER */}
        <div className="lmm-header">
          <div className="lmm-brand">
            <div className="lmm-brand-logo">L</div>

            <div className="lmm-brand-info">
              <span className="lmm-brand-name">
                Loemart <span>Market</span>
              </span>

              <span className="lmm-brand-tagline">SHOP. PAY. GET DELIVERED.</span>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            className="lmm-close"
            onClick={onClose}
            aria-label="Close menu"
          >
            <FiX size={21} />
          </button>
        </div>

        {/* USER ACCOUNT */}
        <div className="lmm-user-card">
          {isLoggedIn ? (
            <>
              <div className="lmm-user-top">
                <div className="lmm-avatar">{getInitials(user)}</div>

                <div className="lmm-user-details">
                  <span className="lmm-welcome">Welcome back,</span>

                  <strong>{getUserName(user)}</strong>

                  <span className="lmm-user-status">
                    <span className="lmm-status-dot" />
                    Loemart Shopper
                  </span>
                </div>
              </div>

              <button
                type="button"
                className="lmm-account-link"
                onClick={() => navigateTo('/profile')}
              >
                Manage My Account
                <FiChevronRight />
              </button>
            </>
          ) : (
            <>
              <div className="lmm-guest-icon">
                <FiUser size={23} />
              </div>

              <div className="lmm-guest-content">
                <strong>Welcome to Loemart!</strong>
                <span>Sign in for a better shopping experience.</span>
              </div>

              <button
                type="button"
                className="lmm-login-button"
                onClick={() => navigateTo('/auth')}
              >
                <FiLogIn size={16} />
                Login
              </button>
            </>
          )}
        </div>

        {/* SHOPPING CTA */}
        <div className="lmm-shop-cta-wrap">
          <button
            type="button"
            className="lmm-shop-cta"
            onClick={() => navigateTo('/catalog')}
          >
            <span className="lmm-shop-cta-icon">
              <FiShoppingCart size={21} />
            </span>

            <span className="lmm-shop-cta-content">
              <strong>Start Shopping</strong>
              <small>Discover products and great deals</small>
            </span>

            <FiChevronRight className="lmm-shop-cta-arrow" />
          </button>
        </div>

        {/* NAVIGATION */}
        <nav className="lmm-navigation" aria-label="Market navigation">
          <div className="lmm-navigation-scroll">
            {MENU_SECTIONS.map((section) => (
              <section className="lmm-section" key={section.title}>
                <div className="lmm-section-heading">
                  <span>{section.title}</span>
                  <span className="lmm-section-line" />
                </div>

                {section.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.path);

                  return (
                    <button
                      type="button"
                      key={`${section.title}-${item.label}`}
                      className={`lmm-menu-item ${
                        active ? 'lmm-menu-item--active' : ''
                      }`}
                      onClick={() => navigateTo(item.path)}
                      aria-current={active ? 'page' : undefined}
                    >
                      <span className="lmm-menu-icon">
                        <Icon size={19} />
                      </span>

                      <span className="lmm-menu-label">{item.label}</span>

                      <FiChevronRight className="lmm-menu-arrow" size={16} />
                    </button>
                  );
                })}
              </section>
            ))}

            {/* LEGAL */}
            <section className="lmm-section">
              <div className="lmm-section-heading">
                <span>INFORMATION</span>
                <span className="lmm-section-line" />
              </div>

              {LEGAL_ITEMS.map((item) => (
                <button
                  type="button"
                  key={item.path}
                  className="lmm-menu-item"
                  onClick={() => navigateTo(item.path)}
                >
                  <span className="lmm-menu-icon">
                    <FiFileText size={19} />
                  </span>
                  <span className="lmm-menu-label">{item.label}</span>
                  <FiChevronRight className="lmm-menu-arrow" size={16} />
                </button>
              ))}
            </section>

            {isLoggedIn && typeof onLogout === 'function' && (
              <button
                type="button"
                className="lmm-logout-button"
                onClick={handleLogout}
              >
                <FiLogOut size={18} />
                Sign Out
              </button>
            )}
          </div>
        </nav>

        {/* FOOTER */}
        <div className="lmm-footer">
          <div className="lmm-footer-divider" />

          <div className="lmm-footer-brand">
            <strong>Loemart Market</strong>
            <span>Buy. Sell. Connect. Grow.</span>
          </div>

          <p>© {new Date().getFullYear()} Loemart Technologies</p>
        </div>
      </aside>
    </>
  );
}
