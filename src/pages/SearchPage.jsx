// src/pages/SearchPage.jsx
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  memo,
} from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import TopNav from "../components/TopNav";
import MasonryCard, {
  naira,
  getImageUrl,
  formatCity,
  PinIcon,
} from "../components/MasonryCard";
import "../styles/SearchPage.css";

/* ═══════════════════════════════════════════════════════════════
   CONSTANTS
   ═══════════════════════════════════════════════════════════════ */
const BASE_URL = import.meta.env.VITE_API_BASE_URL || window.location.origin;
const API = `${BASE_URL}/api`;
const PAGE_SIZE = 24;

const PRICE_PRESETS = [
  { label: "Under ₦5k", min: "", max: "5000" },
  { label: "₦5k–20k", min: "5000", max: "20000" },
  { label: "₦20k–50k", min: "20000", max: "50000" },
  { label: "₦50k–100k", min: "50000", max: "100000" },
  { label: "₦100k+", min: "100000", max: "" },
];

const SORT_OPTIONS = [
  { value: "relevance", label: "Best Match", icon: "star" },
  { value: "newest", label: "Newest First", icon: "clock" },
  { value: "price_asc", label: "Price: Low → High", icon: "trend-up" },
  { value: "price_desc", label: "Price: High → Low", icon: "trend-down" },
  { value: "rating", label: "Top Rated", icon: "heart" },
];

/* ═══════════════════════════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════════════════════════ */
const calcDiscount = (p) => {
  if (!p.original_price || p.original_price <= p.price) return null;
  return Math.round(((p.original_price - p.price) / p.original_price) * 100);
};

const timeAgo = (iso) => {
  if (!iso) return "";
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

/* ═══════════════════════════════════════════════════════════════
   SVG ICONS
   ═══════════════════════════════════════════════════════════════ */
function SvgSearch({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.35-4.35" />
    </svg>
  );
}

function SvgFilter({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
    </svg>
  );
}

function SvgClose({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  );
}

function SvgChevronLeft({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

function SvgChevronRight({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

function SvgHeart({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
    </svg>
  );
}

function SvgStar({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="none">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

function SvgStarOutline({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
    </svg>
  );
}

function SvgClock({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </svg>
  );
}

function SvgTrendUp({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 6l-9.5 9.5-5-5L1 18" />
      <path d="M17 6h6v6" />
    </svg>
  );
}

function SvgTrendDown({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 18l-9.5-9.5-5 5L1 6" />
      <path d="M17 18h6v-6" />
    </svg>
  );
}

function SvgEye({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function SvgVerified({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" fill="#1565c0" />
      <path d="M8 12l3 3 5-6" stroke="#fff" strokeWidth="2.5"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SvgShare({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98" />
    </svg>
  );
}

function SvgExternalLink({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3" />
    </svg>
  );
}

function SvgHome({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  );
}

function SvgTag({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  );
}

function SvgSliders({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round">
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
  );
}

function SvgSparkle({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="none">
      <path d="M12 2L14.4 8.2L21 9.2L16 14L17.5 21L12 17.5L6.5 21L8 14L3 9.2L9.6 8.2L12 2Z" />
    </svg>
  );
}

function SvgArrowUp({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

function SvgEmpty({ size = 64 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
      <circle cx="11" cy="11" r="8" opacity="0.3" />
      <path d="M21 21l-4.35-4.35" opacity="0.3" />
      <path d="M8 11h6" strokeWidth="2" />
    </svg>
  );
}

function SvgError({ size = 48 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="12" cy="12" r="10" opacity="0.2" />
      <path d="M12 8v4M12 16h.01" strokeWidth="2.5" />
    </svg>
  );
}

const SORT_ICON_MAP = {
  star: SvgStar,
  clock: SvgClock,
  "trend-up": SvgTrendUp,
  "trend-down": SvgTrendDown,
  heart: SvgHeart,
};

function SortIcon({ name, size = 14 }) {
  const Comp = SORT_ICON_MAP[name];
  return Comp ? <Comp size={size} /> : null;
}

/* ═══════════════════════════════════════════════════════════════
   STARS
   ═══════════════════════════════════════════════════════════════ */
const Stars = memo(function Stars({ rating, size = 11 }) {
  return (
    <span className="sp-stars" aria-label={`${rating} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={i < Math.round(rating) ? "sp-star--filled" : "sp-star--empty"}>
          {i < Math.round(rating)
            ? <SvgStar size={size} />
            : <SvgStarOutline size={size} />}
        </span>
      ))}
    </span>
  );
});

/* ═══════════════════════════════════════════════════════════════
   FILTER PANEL
   ═══════════════════════════════════════════════════════════════ */
const FilterPanel = memo(function FilterPanel({
  aggregations, draft, onChange, onApply, onReset, activeCount,
}) {
  const { price, conditions, states, categories } = aggregations;

  const activePreset =
    PRICE_PRESETS.find(
      (p) => p.min === (draft.min_price || "") && p.max === (draft.max_price || "")
    ) || null;

  const togglePreset = (preset) => {
    if (activePreset?.label === preset.label) {
      onChange("min_price", "");
      onChange("max_price", "");
    } else {
      onChange("min_price", preset.min);
      onChange("max_price", preset.max);
    }
  };

  return (
    <aside className="sp-panel" aria-label="Search filters">
      <div className="sp-panel__head">
        <div className="sp-panel__head-left">
          <SvgSliders size={15} />
          <span>Filters</span>
          {activeCount > 0 && (
            <span className="sp-panel__count">{activeCount}</span>
          )}
        </div>
        {activeCount > 0 && (
          <button className="sp-panel__reset" onClick={onReset} type="button">
            Clear all
          </button>
        )}
      </div>

      <div className="sp-panel__scroll">
        <section className="sp-panel__section">
          <h3 className="sp-panel__label">Sort by</h3>
          <div className="sp-panel__sort-list">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                className={`sp-panel__sort-btn ${
                  draft.sort === opt.value ? "sp-panel__sort-btn--active" : ""
                }`}
                onClick={() => onChange("sort", opt.value)}
                type="button"
              >
                <SortIcon name={opt.icon} />
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {categories.length > 0 && (
          <section className="sp-panel__section">
            <h3 className="sp-panel__label">
              <SvgTag size={11} />
              Category
            </h3>
            <div className="sp-panel__cat-list">
              {categories.map((cat) => {
                const isActive = draft.category_id === cat.id;
                return (
                  <button
                    key={cat.id}
                    className={`sp-panel__cat ${isActive ? "sp-panel__cat--active" : ""}`}
                    onClick={() => onChange("category_id", isActive ? "" : cat.id)}
                    type="button"
                  >
                    <span>{cat.name}</span>
                    {cat.count != null && (
                      <span className="sp-panel__cat-count">{cat.count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="sp-panel__section">
          <h3 className="sp-panel__label">Price Range</h3>
          <div className="sp-panel__price-inputs">
            <div className="sp-panel__price-field">
              <span className="sp-panel__price-prefix">₦</span>
              <input
                type="number"
                min={0}
                placeholder={price.min ? `${price.min.toLocaleString()}` : "Min"}
                value={draft.min_price}
                onChange={(e) => onChange("min_price", e.target.value)}
              />
            </div>
            <span className="sp-panel__price-sep">
              <SvgChevronRight size={12} />
            </span>
            <div className="sp-panel__price-field">
              <span className="sp-panel__price-prefix">₦</span>
              <input
                type="number"
                min={0}
                placeholder={price.max ? `${price.max.toLocaleString()}` : "Max"}
                value={draft.max_price}
                onChange={(e) => onChange("max_price", e.target.value)}
              />
            </div>
          </div>
          <div className="sp-panel__presets">
            {PRICE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                className={`sp-panel__preset ${
                  activePreset?.label === preset.label
                    ? "sp-panel__preset--active"
                    : ""
                }`}
                onClick={() => togglePreset(preset)}
                type="button"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </section>

        {conditions.length > 0 && (
          <section className="sp-panel__section">
            <h3 className="sp-panel__label">Condition</h3>
            <div className="sp-panel__cond-list">
              {conditions.map((c) => {
                const isActive = draft.condition === c;
                return (
                  <button
                    key={c}
                    className={`sp-panel__cond ${isActive ? "sp-panel__cond--active" : ""}`}
                    onClick={() => onChange("condition", isActive ? "" : c)}
                    type="button"
                  >
                    <span className="sp-panel__cond-dot" />
                    {c}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {states.length > 0 && (
          <section className="sp-panel__section">
            <h3 className="sp-panel__label">
              <PinIcon size={11} />
              Location
            </h3>
            <div className="sp-panel__select-wrap">
              <select
                className="sp-panel__select"
                value={draft.state}
                onChange={(e) => onChange("state", e.target.value)}
              >
                <option value="">All States</option>
                {states.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <SvgChevronRight size={12} />
            </div>
          </section>
        )}
      </div>

      <div className="sp-panel__foot">
        <button className="sp-panel__apply" onClick={onApply} type="button">
          Apply Filters
        </button>
      </div>
    </aside>
  );
});

/* ═══════════════════════════════════════════════════════════════
   PREVIEW PANE
   ═══════════════════════════════════════════════════════════════ */
const PreviewPane = memo(function PreviewPane({ product: p, onClose, onNavigate }) {
  if (!p) {
    return (
      <aside className="sp-preview sp-preview--empty" aria-label="Product preview">
        <div className="sp-preview__placeholder">
          <SvgEye size={32} />
          <p>Hover over a product to preview</p>
        </div>
      </aside>
    );
  }

  const disc = calcDiscount(p);
  const loc = formatCity(p);

  return (
    <aside className="sp-preview sp-preview--active" aria-label={`Preview of ${p.title}`}>
      <div className="sp-preview__header">
        <span className="sp-preview__header-tag">Quick View</span>
        <button
          className="sp-preview__close"
          onClick={onClose}
          type="button"
          aria-label="Close preview"
        >
          <SvgClose size={12} />
        </button>
      </div>

      <div className="sp-preview__gallery">
        <img
          className="sp-preview__img"
          src={getImageUrl(p)}
          alt={p.title}
          key={p.id}
        />
        {disc != null && disc > 0 && (
          <span className="sp-preview__disc">-{disc}%</span>
        )}
      </div>

      {p.images && p.images.length > 1 && (
        <div className="sp-preview__thumbs">
          {p.images.slice(0, 5).map((img, i) => (
            <img key={i} src={img} alt="" className="sp-preview__thumb" />
          ))}
          {p.images.length > 5 && (
            <span className="sp-preview__thumb-more">+{p.images.length - 5}</span>
          )}
        </div>
      )}

      <div className="sp-preview__info">
        <h2 className="sp-preview__title">{p.title}</h2>

        <div className="sp-preview__price-block">
          <span className="sp-preview__price">{naira(p.price)}</span>
          {p.original_price && p.original_price > p.price && (
            <span className="sp-preview__orig">{naira(p.original_price)}</span>
          )}
        </div>

        {p.rating != null && p.rating > 0 && (
          <div className="sp-preview__rating">
            <Stars rating={p.rating} size={13} />
            {p.review_count != null && (
              <span className="sp-preview__reviews">
                {p.review_count} review{p.review_count !== 1 ? "s" : ""}
              </span>
            )}
          </div>
        )}

        {p.description && (
          <p className="sp-preview__desc">{p.description}</p>
        )}

        <div className="sp-preview__meta">
          {p.condition && (
            <span className="sp-preview__meta-item">
              <SvgTag size={11} />
              {p.condition}
            </span>
          )}
          {loc && (
            <span className="sp-preview__meta-item">
              <PinIcon size={11} />
              {loc}
            </span>
          )}
          {p.created_at && (
            <span className="sp-preview__meta-item">
              <SvgClock size={11} />
              {timeAgo(p.created_at)}
            </span>
          )}
          {p.views != null && (
            <span className="sp-preview__meta-item">
              <SvgEye size={11} />
              {p.views.toLocaleString()} views
            </span>
          )}
        </div>

        {p.seller_name && (
          <div className="sp-preview__seller">
            {p.seller_avatar ? (
              <img src={p.seller_avatar} alt="" className="sp-preview__seller-avatar" />
            ) : (
              <span className="sp-preview__seller-avatar sp-preview__seller-avatar--placeholder">
                {p.seller_name[0]?.toUpperCase()}
              </span>
            )}
            <span className="sp-preview__seller-name">{p.seller_name}</span>
            {p.seller_verified && <SvgVerified size={14} />}
          </div>
        )}
      </div>

      <div className="sp-preview__actions">
        <button
          className="sp-preview__btn sp-preview__btn--primary"
          onClick={() => onNavigate(p)}
          type="button"
        >
          <SvgExternalLink size={13} />
          View Full Details
        </button>
        <div className="sp-preview__btn-row">
          <button
            className="sp-preview__btn sp-preview__btn--icon"
            type="button"
            aria-label="Save"
          >
            <SvgHeart size={15} />
          </button>
          <button
            className="sp-preview__btn sp-preview__btn--icon"
            type="button"
            aria-label="Share"
          >
            <SvgShare size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
});

/* ═══════════════════════════════════════════════════════════════
   EMPTY STATE
   ═══════════════════════════════════════════════════════════════ */
function EmptyState({ query, onReset }) {
  return (
    <div className="sp-empty">
      <SvgEmpty size={72} />
      <h2 className="sp-empty__title">No results for "{query}"</h2>
      <p className="sp-empty__sub">
        We searched everywhere but couldn't find a match.
      </p>
      <ul className="sp-empty__tips">
        <li><SvgSparkle size={10} /> Try different or fewer keywords</li>
        <li><SvgSparkle size={10} /> Check for spelling mistakes</li>
        <li><SvgSparkle size={10} /> Remove active filters</li>
        <li><SvgSparkle size={10} /> Use broader search terms</li>
      </ul>
      <button className="sp-empty__btn" onClick={onReset} type="button">
        <SvgClose size={12} />
        Clear filters & retry
      </button>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   SCROLL TO TOP
   ═══════════════════════════════════════════════════════════════ */
function ScrollToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 600);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      className="sp-scroll-top"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      type="button"
      aria-label="Scroll to top"
    >
      <SvgArrowUp size={16} />
    </button>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MAIN — SearchPage
   ═══════════════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════════════════
   CATEGORY BROWSE MODE  (/search?category=slug with no q)
   Category clicks land here with a pretty slug (e.g. "phones").
   The market catalog's filter is a case-insensitive exact match, so
   the slug is resolved back to the real category name via
   /api/products/categories (substring-tolerant), with a partial
   ILIKE match as fallback.
   ═══════════════════════════════════════════════════════════════════ */
const normCat = (s) =>
  String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const matchCategory = (names, param) => {
  const p = normCat(param);
  if (!p) return null;
  for (const n of names || []) {
    const nn = normCat(n);
    if (
      nn === p ||
      nn.startsWith(`${p} `) ||
      nn.includes(` ${p} `) ||
      p.startsWith(`${nn} `) ||
      p.includes(` ${nn} `)
    ) {
      return n;
    }
  }
  return null;
};

/* Market row → the shape SearchPage's shared MasonryCard + preview read */
const normalizeMarketRow = (raw) => {
  if (!raw || typeof raw !== "object") return null;
  const id = raw.id ?? raw.product_id ?? raw._id ?? raw.uuid;
  if (id == null) return null;
  const price = Number(raw.price ?? 0);
  const orig = Number(
    raw.original_price ?? raw.attributes?.original_price ?? 0
  );
  return {
    ...raw,
    _market: true,
    id,
    title: raw.title ?? raw.name ?? "Untitled Product",
    price,
    original_price: orig,
    attributes: { ...(raw.attributes || {}), original_price: orig },
    images:
      Array.isArray(raw.images) && raw.images.length
        ? raw.images
        : raw.image || raw.main_image || raw.thumbnail_url
        ? [{ url: raw.image ?? raw.main_image ?? raw.thumbnail_url }]
        : [],
    slug: raw.slug ?? String(id),
  };
};

export default function SearchPage({ user }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const query      = searchParams.get("q")           || "";
  const sort       = searchParams.get("sort")        || "relevance";
  const category_id = searchParams.get("category_id") || "";
  const min_price  = searchParams.get("min_price")   || "";
  const max_price  = searchParams.get("max_price")   || "";
  const condition  = searchParams.get("condition")   || "";
  const state      = searchParams.get("state")       || "";
  const city       = searchParams.get("city")        || "";
  const page       = Number(searchParams.get("page") || 0);

  const [products, setProducts] = useState([]);
  const [aggregations, setAggregations] = useState({
    price: { min: 0, max: 0 },
    conditions: [],
    states: [],
    categories: [],
  });
  const [meta,            setMeta]            = useState(null);
  const [loading,         setLoading]         = useState(false);
  const [error,           setError]           = useState(null);
  const [preview,         setPreview]         = useState(null);
  const [filterCollapsed, setFilterCollapsed] = useState(false);

  const [draft, setDraft] = useState({
    sort, category_id, min_price, max_price, condition, state, city,
  });

  /* Category browse mode: ?category=slug present and no text query
     (a q= search always wins — our category links never set both). */
  const categoryParam = searchParams.get("category") || "";
  const categoryMode = !!categoryParam && !query.trim();
  const [catNames, setCatNames] = useState(null); // for the label/chips
  const catNamesRef = useRef(null); // fetch-side cache (no refetch loop)

  const categoryLabel = useMemo(() => {
    if (!categoryParam) return "";
    return (
      matchCategory(catNames, categoryParam) ||
      categoryParam.replace(/-/g, " ")
    );
  }, [categoryParam, catNames]);

  const filterOpenRef = useRef(false);

  useEffect(() => {
    if (!filterOpenRef.current) {
      setDraft({ sort, category_id, min_price, max_price, condition, state, city });
    }
  }, [sort, category_id, min_price, max_price, condition, state, city]);

  const abortRef = useRef(null);

  const fetchResults = useCallback(async () => {
    /* ── Category browse mode (/search?category=slug, no q) ──
       Served from the SAME market catalog /m/search used
       (/api/products?category=…). Sort + price URL filters map
       across; the text search below queries BOTH marketplaces. ── */
    if (categoryMode) {
      abortRef.current?.abort();
      abortRef.current = new AbortController();
      const signal = abortRef.current.signal;
      setLoading(true);
      setError(null);
      try {
        // 1) Resolve slug → real category name (once per session).
        if (catNamesRef.current == null) {
          try {
            const cr = await fetch(`${API}/products/categories`, { signal });
            const cj = await cr.json();
            const arr = Array.isArray(cj?.data) ? cj.data : [];
            catNamesRef.current = arr
              .map((x) =>
                typeof x === "string" ? x : x?.name || x?.category || ""
              )
              .filter(Boolean);
            setCatNames(catNamesRef.current);
          } catch (e) {
            if (e.name === "AbortError") throw e;
            catNamesRef.current = [];
            setCatNames([]);
          }
        }

        const names = catNamesRef.current;
        const hit = matchCategory(names, categoryParam);
        const cat = hit || `%${normCat(categoryParam)}%`;

        // 2) Market products for that category.
        const params = new URLSearchParams({
          page: String(page + 1),
          limit: String(PAGE_SIZE),
          category: cat,
        });
        if (sort && sort !== "relevance") params.set("sort", sort);
        if (min_price) params.set("minPrice", min_price);
        if (max_price) params.set("maxPrice", max_price);

        const res = await fetch(`${API}/products?${params}`, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const rows = Array.isArray(json?.data?.products)
          ? json.data.products
          : [];
        const pag = json?.data?.pagination || {};
        setProducts(rows.map(normalizeMarketRow).filter(Boolean));
        setMeta({
          total: typeof pag.total === "number" ? pag.total : rows.length,
          has_more: pag.hasMore === true,
        });
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message);
          setProducts([]);
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!query || query.length < 2) {
      setProducts([]);
      setMeta(null);
      return;
    }
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      q: query,
      page: String(page),
      limit: String(PAGE_SIZE),
    });
    if (sort && sort !== "relevance") params.set("sort", sort);
    if (category_id) params.set("category_id", category_id);
    if (min_price)   params.set("min_price", min_price);
    if (max_price)   params.set("max_price", max_price);
    if (condition)   params.set("condition", condition);
    if (state)       params.set("state", state);
    if (city)        params.set("city", city);

    /* The search page spans TWO marketplaces: the public catalog
       (/api/search) and the Loemart Market catalog
       (/api/products?search=…). Both are fetched together and woven
       into one grid with a combined total. The market endpoint has no
       public-only filters (category_id / condition / state / city), so
       while any of those is active the market side is skipped and only
       public results show. Market failures degrade to public-only. */
    const marketOk = !category_id && !condition && !state && !city;

    const pubPromise = (async () => {
      const res = await fetch(`${API}/search?${params}`, {
        signal: abortRef.current.signal,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || `HTTP ${res.status}`);
      }
      return res.json();
    })();

    const mktPromise = marketOk
      ? (async () => {
          const mp = new URLSearchParams({
            search: query,
            page: String(page + 1), // market paging is 1-based
            limit: String(PAGE_SIZE),
            sort: sort || "relevance",
          });
          if (min_price) mp.set("minPrice", min_price);
          if (max_price) mp.set("maxPrice", max_price);
          try {
            const r = await fetch(`${API}/products?${mp}`, {
              signal: abortRef.current.signal,
            });
            if (!r.ok) return null;
            return await r.json();
          } catch (e) {
            if (e.name === "AbortError") throw e;
            return null;
          }
        })()
      : Promise.resolve(null);

    try {
      const [data, mkt] = await Promise.all([pubPromise, mktPromise]);

      const pub = Array.isArray(data.products) ? data.products : [];
      const mktRows = Array.isArray(mkt?.data?.products)
        ? mkt.data.products
        : [];
      const marketNorm = mktRows.map(normalizeMarketRow).filter(Boolean);

      // Round-robin weave: public relevance first, market results interleaved.
      const merged = [];
      const pairs = Math.max(pub.length, marketNorm.length);
      for (let i = 0; i < pairs; i++) {
        if (i < pub.length) merged.push(pub[i]);
        if (i < marketNorm.length) merged.push(marketNorm[i]);
      }

      const pubMeta = data.meta || {};
      const pag = mkt?.data?.pagination || {};
      const pubTotal =
        typeof pubMeta.total === "number" ? pubMeta.total : pub.length;
      const mktTotal =
        typeof pag.total === "number" ? pag.total : marketNorm.length;

      setProducts(merged);
      setMeta({
        ...pubMeta,
        total: pubTotal + mktTotal,
        has_more: pubMeta.has_more === true || pag.hasMore === true,
      });
      setAggregations(
        data.aggregations || {
          price: { min: 0, max: 0 },
          conditions: [],
          states: [],
          categories: [],
        }
      );
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message);
        setProducts([]);
      }
    } finally {
      setLoading(false);
    }
  }, [categoryMode, categoryParam, query, page, sort, category_id,
      min_price, max_price, condition, state, city]);

  useEffect(() => {
    fetchResults();
    return () => abortRef.current?.abort();
  }, [fetchResults]);

  const handleDraftChange = useCallback((key, value) => {
    filterOpenRef.current = true;
    setDraft((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleApply = useCallback(() => {
    filterOpenRef.current = false;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      const set = (k, v) => (v ? next.set(k, v) : next.delete(k));
      if (draft.sort && draft.sort !== "relevance") next.set("sort", draft.sort);
      else next.delete("sort");
      set("category_id", draft.category_id);
      set("min_price",   draft.min_price);
      set("max_price",   draft.max_price);
      set("condition",   draft.condition);
      set("state",       draft.state);
      set("city",        draft.city);
      next.delete("page");
      return next;
    });
  }, [draft, setSearchParams]);

  const handleReset = useCallback(() => {
    filterOpenRef.current = false;
    setSearchParams({ q: query });
    setDraft({
      sort: "relevance",
      category_id: "",
      min_price: "",
      max_price: "",
      condition: "",
      state: "",
      city: "",
    });
  }, [query, setSearchParams]);

  const removeFilter = useCallback(
    (...keys) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        keys.forEach((k) => next.delete(k));
        next.delete("page");
        return next;
      });
    },
    [setSearchParams]
  );

  const handlePage = useCallback(
    (dir) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        const newPage = Math.max(0, page + dir);
        if (newPage === 0) next.delete("page");
        else next.set("page", String(newPage));
        return next;
      });
    },
    [page, setSearchParams]
  );

  const handleProductClick = useCallback(
    (p) =>
      // Category-browse rows come from the market catalog → /shop/:slug
      p?._market
        ? navigate(p.slug ? `/shop/${p.slug}` : `/shop/${p.id}`)
        : navigate(`/product/${p.id}`),
    [navigate]
  );

  const activeChips = useMemo(() => {
    const chips = [];
    if (categoryParam) {
      chips.push({ key: "category", label: categoryLabel || categoryParam,
        remove: () => removeFilter("category") });
    }
    const SORT_LABELS = {
      newest: "Newest",
      price_asc: "Price ↑",
      price_desc: "Price ↓",
      rating: "Top Rated",
    };
    if (sort && sort !== "relevance")
      chips.push({ key: "sort", label: SORT_LABELS[sort] || sort,
        remove: () => removeFilter("sort") });
    if (condition)
      chips.push({ key: "condition", label: condition,
        remove: () => removeFilter("condition") });
    if (state)
      chips.push({ key: "state", label: state,
        remove: () => removeFilter("state") });
    if (city)
      chips.push({ key: "city", label: city,
        remove: () => removeFilter("city") });
    if (min_price || max_price) {
      const label =
        min_price && max_price
          ? `${naira(min_price)} – ${naira(max_price)}`
          : min_price
          ? `From ${naira(min_price)}`
          : `Up to ${naira(max_price)}`;
      chips.push({ key: `price-${min_price}-${max_price}`, label,
        remove: () => removeFilter("min_price", "max_price") });
    }
    if (category_id) {
      const cat = aggregations.categories?.find((c) => c.id === category_id);
      chips.push({ key: "category_id", label: cat?.name || "Category",
        remove: () => removeFilter("category_id") });
    }
    return chips;
  }, [sort, condition, state, city, min_price, max_price,
      category_id, categoryParam, categoryLabel, aggregations, removeFilter]);

  const totalPages = meta?.total ? Math.ceil(meta.total / PAGE_SIZE) : null;

  /* ═══════════════════════════════════════════════════════
     RENDER
  ═══════════════════════════════════════════════════════ */
  return (
    <div className="sp">
      <TopNav user={user} />

      <header className="sp__header">
        <div className="sp__header-inner">
          <nav className="sp__crumb" aria-label="Breadcrumb">
            <button className="sp__crumb-link" onClick={() => navigate("/")} type="button">
              <SvgHome size={11} /> Home
            </button>
            <span className="sp__crumb-sep" aria-hidden="true">
              <SvgChevronRight size={10} />
            </span>
            <span className="sp__crumb-current">Search</span>
            {query && (
              <>
                <span className="sp__crumb-sep" aria-hidden="true">
                  <SvgChevronRight size={10} />
                </span>
                <span className="sp__crumb-query">"{query}"</span>
              </>
            )}
            {categoryMode && (
              <>
                <span className="sp__crumb-sep" aria-hidden="true">
                  <SvgChevronRight size={10} />
                </span>
                <span className="sp__crumb-query">{categoryLabel}</span>
              </>
            )}
          </nav>

          <div className="sp__title-row">
            <h1 className="sp__title">
              {loading ? (
                <>
                  {categoryMode ? "Browsing" : "Searching"}{" "}
                  <span className="sp__title-q">
                    "{categoryMode ? categoryLabel : query}"
                  </span>
                  <span className="sp__dots">
                    <span>.</span><span>.</span><span>.</span>
                  </span>
                </>
              ) : meta && meta.total > 0 ? (
                <>
                  <span className="sp__title-count">
                    {meta.total.toLocaleString()}
                  </span>{" "}
                  result{meta.total !== 1 ? "s" : ""}{" "}
                  {categoryMode ? "in" : "for"}{" "}
                  <span className="sp__title-q">
                    "{categoryMode ? categoryLabel : query}"
                  </span>
                </>
              ) : query || categoryMode ? (
                <>
                  No results {categoryMode ? "in" : "for"}{" "}
                  <span className="sp__title-q">
                    "{categoryMode ? categoryLabel : query}"
                  </span>
                </>
              ) : (
                "Search"
              )}
            </h1>

            <div className="sp__controls">
              <button
                className={`sp__toggle-panel ${filterCollapsed ? "sp__toggle-panel--collapsed" : ""}`}
                onClick={() => setFilterCollapsed((v) => !v)}
                type="button"
                aria-label={filterCollapsed ? "Show filters" : "Hide filters"}
              >
                <SvgFilter />
                {filterCollapsed ? "Show Filters" : "Hide Filters"}
              </button>
            </div>
          </div>

          {activeChips.length > 0 && (
            <div className="sp__chips" role="list" aria-label="Active filters">
              {activeChips.map((chip) => (
                <span key={chip.key} className="sp__chip" role="listitem">
                  {chip.label}
                  <button
                    onClick={chip.remove}
                    type="button"
                    aria-label={`Remove ${chip.label}`}
                  >
                    <SvgClose size={10} />
                  </button>
                </span>
              ))}
              <button className="sp__chips-clear" onClick={handleReset} type="button">
                Clear all
              </button>
            </div>
          )}
        </div>
      </header>

      <div className={`sp__layout ${filterCollapsed ? "sp__layout--collapsed" : ""}`}>
        {!filterCollapsed && (
          <FilterPanel
            aggregations={aggregations}
            draft={draft}
            onChange={handleDraftChange}
            onApply={handleApply}
            onReset={handleReset}
            activeCount={activeChips.length}
          />
        )}

        <main
          className="sp__main"
          aria-live="polite"
          aria-busy={loading}
          aria-label="Search results"
        >
          {!query && !categoryMode && !loading && (
            <div className="sp__placeholder">
              <SvgSearch size={44} />
              <h2>Start searching</h2>
              <p>Use the search bar above to find products, brands, and more.</p>
            </div>
          )}

          {error && !loading && (
            <div className="sp__error" role="alert">
              <SvgError size={52} />
              <h3>Something went wrong</h3>
              <p>{error}</p>
              <button className="sp__error-btn" onClick={fetchResults} type="button">
                Try again
              </button>
            </div>
          )}

          {loading && (
            <div className="sp__masonry">
              {Array.from({ length: 12 }, (_, i) => (
                <div
                  key={i}
                  className="sp-card sp-card--sk"
                  aria-hidden="true"
                  style={{ animationDelay: `${i * 35}ms` }}
                >
                  <div className="sp-card__img-wrap sp-sk-pulse" />
                  <div className="sp-card__body">
                    <div className="sp-sk-line" style={{ width: "85%", height: 13 }} />
                    <div className="sp-sk-line" style={{ width: "55%", height: 17, marginTop: 6 }} />
                    <div className="sp-sk-line" style={{ width: "65%", height: 10, marginTop: 8 }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && !error && products.length > 0 && (
            <>
              <div className="sp__masonry">
                {products.map((p, i) => (
                  <MasonryCard
                    key={p.id}
                    product={p}
                    index={i}
                    active={preview?.id === p.id}
                    onHover={setPreview}
                    onClick={handleProductClick}
                  />
                ))}
              </div>

              <nav className="sp__pagination" aria-label="Pagination">
                <button
                  className="sp__page-btn"
                  onClick={() => handlePage(-1)}
                  disabled={page === 0}
                  type="button"
                  aria-label="Previous page"
                >
                  <SvgChevronLeft />
                  <span>Previous</span>
                </button>

                <span className="sp__page-info">
                  Page <strong>{page + 1}</strong>
                  {totalPages && (
                    <> of <strong>{totalPages}</strong></>
                  )}
                </span>

                <button
                  className="sp__page-btn"
                  onClick={() => handlePage(1)}
                  disabled={!meta?.has_more}
                  type="button"
                  aria-label="Next page"
                >
                  <span>Next</span>
                  <SvgChevronRight />
                </button>
              </nav>

              {!meta?.has_more && (
                <div className="sp__end">
                  <span className="sp__end-line" />
                  <span>
                    {(meta?.total || products.length).toLocaleString()} result
                    {(meta?.total || products.length) !== 1 ? "s" : ""}
                  </span>
                  <span className="sp__end-line" />
                </div>
              )}
            </>
          )}

          {!loading && !error && (query || categoryMode) && products.length === 0 && (
            <EmptyState
              query={categoryMode ? categoryLabel : query}
              onReset={handleReset}
            />
          )}
        </main>

        <PreviewPane
          product={preview}
          onClose={() => setPreview(null)}
          onNavigate={handleProductClick}
        />
      </div>

      <ScrollToTop />
    </div>
  );
}