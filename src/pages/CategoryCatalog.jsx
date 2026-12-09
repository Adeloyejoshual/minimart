/**
 * src/pages/CategoryCatalog.jsx
 *
 * Routes:
 *   /catalog
 *   /browse
 *   /loemart/explore
 *   /loemart/new
 *   /loemart/trending
 *   /loemart/deals
 *
 * Query:
 *   ?category=<UUID|slug|alias>
 *   ?campaign=December%20Deals
 *   ?q=iphone
 *   ?sort=bestselling|newest|deal|price_asc|price_desc|trending
 *   ?deal=true
 */
import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";

import {
  useSearchParams,
  useNavigate,
  useLocation,
} from "react-router-dom";

import axios from "axios";

import {
  FiChevronLeft,
  FiSearch,
  FiFilter,
  FiCheck,
  FiHeart,
  FiX,
} from "react-icons/fi";

import {
  API,
  primaryImg,
  getRecentlyViewed,
  DEFAULT_LIMIT,
} from "../loemart/mobile/mobileHelpers";

import CATEGORIES from "../config/categories";

import "../styles/CategoryCatalog.css";

const WISH_KEY = "loemart-wishlist";
const PAGE_SIZE = DEFAULT_LIMIT || 20;

/* ============================================================
   HELPERS
============================================================ */

const parseNum = (val) => {
  if (val == null || val === "") return 0;

  const n = Number(String(val).replace(/[^0-9.]/g, ""));

  return Number.isFinite(n) ? n : 0;
};

const fmtPrice = (val) =>
  val > 0
    ? `₦${Number(val).toLocaleString("en-NG")}`
    : "₦0";

const titleCase = (s) =>
  String(s || "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Only exclude products explicitly marked as unavailable.
 *
 * Important:
 * Do not use stock <= 0 as a universal exclusion rule.
 * Some product records use the stock field differently,
 * and the API may still return valid products with stock: 0.
 */
const isDisplayableProduct = (item) => {
  if (!item || typeof item !== "object") return false;

  const status = String(item.status || "").toLowerCase().trim();

  if (
    item.is_sold_out === true ||
    item.sold_out === true ||
    item.is_available === false ||
    item.available === false ||
    status === "sold_out" ||
    status === "out_of_stock" ||
    status === "deleted" ||
    status === "removed"
  ) {
    return false;
  }

  return true;
};

const productId = (p) =>
  String(p?.id || p?.product_id || p?._id || "").trim();

/**
 * Support common API response structures.
 */
const extractProducts = (responseData) => {
  const candidates = [
    responseData?.data?.products,
    responseData?.products,
    responseData?.data?.items,
    responseData?.items,
    responseData?.data?.results,
    responseData?.results,
    responseData?.data,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter(isDisplayableProduct);
    }
  }

  return [];
};

/**
 * Read the total count from common pagination structures.
 */
const extractTotal = (responseData, fallbackLength = 0) => {
  const candidates = [
    responseData?.data?.pagination?.total,
    responseData?.pagination?.total,
    responseData?.data?.total,
    responseData?.total,
    responseData?.data?.count,
    responseData?.count,
  ];

  for (const candidate of candidates) {
    if (candidate !== undefined && candidate !== null) {
      const value = Number(candidate);

      if (Number.isFinite(value)) {
        return value;
      }
    }
  }

  return fallbackLength;
};

const StarIcon = () => (
  <svg
    width="10"
    height="10"
    viewBox="0 0 24 24"
    fill="#f59e0b"
    aria-hidden
  >
    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.278.91 8.26 12 2z" />
  </svg>
);

/* ============================================================
   ROUTE & CATEGORY MAPPING
============================================================ */

const ROUTE_MAP = {
  "/browse": {
    title: "All Products",
    sort: "bestselling",
  },

  "/loemart/new": {
    title: "New Arrivals",
    sort: "newest",
  },

  "/loemart/trending": {
    title: "Trending Now",
    sort: "trending",
  },

  "/loemart/deals": {
    title: "Top Deals",
    sort: "deal",
    deal: true,
  },

  "/loemart/explore": {
    title: "Explore",
    sort: "newest",
  },

  "/catalog": {
    title: "All Products",
    sort: "bestselling",
  },
};

const SORT_OPTIONS = [
  {
    val: "bestselling",
    label: "Top Sales",
  },
  {
    val: "newest",
    label: "Newest Arrivals",
  },
  {
    val: "trending",
    label: "Trending",
  },
  {
    val: "deal",
    label: "Biggest Discounts",
  },
  {
    val: "price_asc",
    label: "Price: Low to High",
  },
  {
    val: "price_desc",
    label: "Price: High to Low",
  },
];

const QUICK_CATS = [
  {
    id: "all",
    label: "All",
    path: "/catalog",
  },
  {
    id: "deals",
    label: "🔥 Deals",
    path: "/catalog?deal=true&sort=deal",
  },
  {
    id: "phones",
    catId: "102055d1-180a-4b8f-a39b-3b20a4838e90",
    slug: "phones-tablets",
    label: "Phones",
    path: "/catalog?category=102055d1-180a-4b8f-a39b-3b20a4838e90",
  },
  {
    id: "fashion",
    catId: "8ba64fb7-33a6-415e-a895-38d778a49075",
    slug: "fashion",
    label: "Fashion",
    path: "/catalog?category=8ba64fb7-33a6-415e-a895-38d778a49075",
  },
  {
    id: "electronics",
    catId: "bba9b3e7-4118-42c4-9ea9-4aa2afd445dc",
    slug: "electronics",
    label: "Electronics",
    path: "/catalog?category=bba9b3e7-4118-42c4-9ea9-4aa2afd445dc",
  },
  {
    id: "computers",
    catId: "fc1acba9-a5ca-4a82-8305-81586ecb75e1",
    slug: "computers-laptops",
    label: "Computers",
    path: "/catalog?category=fc1acba9-a5ca-4a82-8305-81586ecb75e1",
  },
  {
    id: "beauty",
    catId: "4aba6a69-2b1c-4b19-9ca0-3b2630ef6fdb",
    slug: "beauty-personal-care",
    label: "Beauty",
    path: "/catalog?category=4aba6a69-2b1c-4b19-9ca0-3b2630ef6fdb",
  },
  {
    id: "gaming",
    catId: "b236303d-3ccf-4169-8321-81243d796481",
    slug: "gaming",
    label: "Gaming",
    path: "/catalog?category=b236303d-3ccf-4169-8321-81243d796481",
  },
];

/* ============================================================
   COMPONENT
============================================================ */

export default function CategoryCatalog() {
  const navigate = useNavigate();
  const location = useLocation();

  const [searchParams, setSearchParams] = useSearchParams();

  const sheetRef = useRef(null);

  const catParam = searchParams.get("category") || "";
  const campaignParam = searchParams.get("campaign") || "";

  const qParam =
    searchParams.get("q") ||
    searchParams.get("search") ||
    "";

  const sortParam = searchParams.get("sort") || "";
  const dealParam = searchParams.get("deal") || "";
  const brandParam = searchParams.get("brand") || "";

  const routeConfig =
    ROUTE_MAP[location.pathname] || ROUTE_MAP["/catalog"];

  const activeSort =
    sortParam || routeConfig.sort || "newest";

  const isDealOnly =
    dealParam === "true" || routeConfig.deal === true;

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);

  const [error, setError] = useState(null);
  const [showSort, setShowSort] = useState(false);

  const [wishlist, setWishlist] = useState(() => {
    try {
      const raw =
        localStorage.getItem(WISH_KEY) ||
        localStorage.getItem("mm_wishlist") ||
        "[]";

      const arr = JSON.parse(raw);

      return new Set(
        Array.isArray(arr) ? arr.map(String) : []
      );
    } catch {
      return new Set();
    }
  });

  /* ============================================================
     CATEGORY RESOLUTION
  ============================================================ */

  const matchedCategory = useMemo(() => {
    if (!catParam) return null;

    const lower = catParam.toLowerCase().trim();

    return CATEGORIES.find((c) => {
      const categoryName = String(c.name || "").toLowerCase();
      const categorySlug = String(c.slug || "").toLowerCase();

      return (
        String(c.id) === catParam ||
        categorySlug === lower ||
        categoryName === lower ||
        (lower === "phones" &&
          categorySlug === "phones-tablets") ||
        (lower === "computers" &&
          categorySlug === "computers-laptops") ||
        (lower === "beauty" &&
          categorySlug === "beauty-personal-care")
      );
    });
  }, [catParam]);

  const pageTitle = useMemo(() => {
    if (campaignParam) return campaignParam;

    if (qParam) return `“${qParam}”`;

    if (brandParam) return titleCase(brandParam);

    if (matchedCategory) return matchedCategory.name;

    if (catParam && !catParam.includes("-")) {
      return titleCase(catParam);
    }

    return routeConfig.title;
  }, [
    campaignParam,
    qParam,
    brandParam,
    matchedCategory,
    catParam,
    routeConfig.title,
  ]);

  /* ============================================================
     BACK BUTTON
  ============================================================ */

  const handleBack = useCallback(() => {
    if (
      window.history.state &&
      window.history.state.idx > 0
    ) {
      navigate(-1);
    } else {
      navigate("/loemart");
    }
  }, [navigate]);

  /* ============================================================
     FETCH PRODUCTS
  ============================================================ */

  const fetchProducts = useCallback(
    async (newOffset = 0, append = false) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const params = {
          limit: PAGE_SIZE,
          offset: newOffset,
          sort: activeSort,
        };

        const targetCategory = matchedCategory
          ? matchedCategory.id
          : catParam;

        if (targetCategory) {
          params.category = targetCategory;
        }

        if (campaignParam) {
          params.campaign = campaignParam;
        }

        if (qParam) {
          params.search = qParam;
        }

        if (brandParam) {
          params.brand = brandParam;
        }

        if (isDealOnly) {
          params.deal = "true";
        }

        const response = await axios.get(
          `${API}/products`,
          {
            params,
            timeout: 20000,
          }
        );

        const responseData = response.data;

        let rows = extractProducts(responseData);

        let totalCount = extractTotal(
          responseData,
          rows.length
        );

        /*
         * Category fallback:
         * If UUID lookup returns no products, try searching
         * using the category name.
         *
         * This fallback is only used when the original request
         * genuinely returns an empty product list.
         */

        if (
          rows.length === 0 &&
          catParam &&
          !qParam &&
          !append
        ) {
          const fallbackParams = {
            ...params,
          };

          delete fallbackParams.category;

          fallbackParams.search = matchedCategory
            ? matchedCategory.name
            : catParam;

          try {
            const fallbackResponse = await axios.get(
              `${API}/products`,
              {
                params: fallbackParams,
                timeout: 20000,
              }
            );

            const fallbackData = fallbackResponse.data;

            const fallbackRows =
              extractProducts(fallbackData);

            if (fallbackRows.length > 0) {
              rows = fallbackRows;

              totalCount = extractTotal(
                fallbackData,
                fallbackRows.length
              );
            }
          } catch (fallbackError) {
            console.warn(
              "[CategoryCatalog] Category fallback failed:",
              fallbackError?.message || fallbackError
            );
          }
        }

        setProducts((previous) =>
          append
            ? [
                ...previous,
                ...rows.filter(
                  (item) =>
                    !previous.some(
                      (existing) =>
                        productId(existing) === productId(item)
                    )
                ),
              ]
            : rows
        );

        setTotal(Number(totalCount) || 0);
        setOffset(newOffset);
      } catch (err) {
        console.error(
          "[CategoryCatalog] Product request failed:",
          err?.response?.data || err?.message || err
        );

        if (!append) {
          setProducts([]);
          setTotal(0);
          setError("load_failed");
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      activeSort,
      catParam,
      matchedCategory,
      campaignParam,
      qParam,
      brandParam,
      isDealOnly,
    ]
  );

  /* ============================================================
     REFRESH WHEN FILTERS CHANGE
  ============================================================ */

  useEffect(() => {
    window.scrollTo({
      top: 0,
      behavior: "instant",
    });

    setProducts([]);
    setOffset(0);
    setTotal(0);

    fetchProducts(0, false);
  }, [fetchProducts]);

  /* ============================================================
     SORT SHEET BODY LOCK
  ============================================================ */

  useEffect(() => {
    if (!showSort) return undefined;

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [showSort]);

  /* ============================================================
     PAGINATION
  ============================================================ */

  const hasMore =
    products.length < total &&
    offset + PAGE_SIZE < total;

  /* ============================================================
     WISHLIST
  ============================================================ */

  const toggleWish = useCallback((id, event) => {
    event.stopPropagation();

    const stringId = String(id);

    setWishlist((previous) => {
      const next = new Set(previous);

      if (next.has(stringId)) {
        next.delete(stringId);
      } else {
        next.add(stringId);
      }

      try {
        localStorage.setItem(
          WISH_KEY,
          JSON.stringify([...next])
        );
      } catch {
        // Ignore local storage errors.
      }

      return next;
    });
  }, []);

  /* ============================================================
     SORT
  ============================================================ */

  const setSort = (value) => {
    const next = new URLSearchParams(searchParams);

    next.set("sort", value);

    setSearchParams(next, {
      replace: true,
    });

    setShowSort(false);
  };

  /* ============================================================
     PRODUCT NAVIGATION
  ============================================================ */

  const goProduct = (product) => {
    const slugOrId =
      product.slug || productId(product);

    if (!slugOrId) return;

    navigate(`/shop/${slugOrId}`);
  };

  /* ============================================================
     RECENTLY VIEWED
  ============================================================ */

  const related = useMemo(() => {
    try {
      const recent = getRecentlyViewed?.() || [];

      const currentIds = new Set(
        products.map(productId)
      );

      return recent
        .filter(
          (item) =>
            item?.id &&
            !currentIds.has(String(item.id))
        )
        .slice(0, 8);
    } catch {
      return [];
    }
  }, [products]);

  /* ============================================================
     QUICK CATEGORY ACTIVE STATE
  ============================================================ */

  const isQuickActive = (item) => {
    if (item.id === "all") {
      return (
        !catParam &&
        !isDealOnly &&
        !campaignParam &&
        !qParam
      );
    }

    if (item.id === "deals") {
      return isDealOnly;
    }

    if (matchedCategory) {
      return (
        matchedCategory.id === item.catId ||
        matchedCategory.slug === item.slug
      );
    }

    return (
      catParam.toLowerCase() === item.id.toLowerCase()
    );
  };

  /* ============================================================
     RENDER
  ============================================================ */

  return (
    <div className="cat-page">

      {/* Header */}

      <header className="cat-header">
        <button
          type="button"
          className="cat-btn-icon"
          onClick={handleBack}
          aria-label="Back"
        >
          <FiChevronLeft
            size={24}
            color="#1a1a1a"
          />
        </button>

        <button
          type="button"
          className="cat-search-bar"
          onClick={() => navigate("/loemart/search")}
        >
          <FiSearch
            size={16}
            color="#888"
            aria-hidden
          />

          <span>
            {qParam || "Search products, brands..."}
          </span>
        </button>
      </header>

      {/* Quick filters */}

      <div
        className="cat-quick-filters"
        role="tablist"
        aria-label="Quick filters"
      >
        {QUICK_CATS.map((category) => (
          <button
            key={category.id}
            type="button"
            role="tab"
            aria-selected={isQuickActive(category)}
            className={`cat-q-pill${
              isQuickActive(category) ? " active" : ""
            }`}
            onClick={() => navigate(category.path)}
          >
            {category.label}
          </button>
        ))}
      </div>

      {/* Title */}

      <div className="cat-title-row">
        <h1 className="cat-title">
          {pageTitle}
        </h1>

        <span className="cat-count">
          {loading && products.length === 0
            ? "…"
            : `${total} items`}
        </span>
      </div>

      {/* Product grid */}

      <main className="cat-main">

        {loading && products.length === 0 ? (
          <div
            className="cat-grid"
            aria-hidden
          >
            {[1, 2, 3, 4, 5, 6].map((item) => (
              <div
                key={item}
                className="cat-skel-card"
              />
            ))}
          </div>
        ) : error && products.length === 0 ? (
          <div className="cat-empty">
            <div className="cat-empty-icon">
              ⚠️
            </div>

            <h3>
              Couldn’t load products
            </h3>

            <p>
              Check your connection and try again.
            </p>

            <button
              type="button"
              className="cat-btn-primary"
              onClick={() => fetchProducts(0, false)}
            >
              Retry
            </button>
          </div>
        ) : products.length === 0 ? (
          <div className="cat-empty">
            <div className="cat-empty-icon">
              📦
            </div>

            <h3>
              No products found
            </h3>

            <p>
              {isDealOnly
                ? "No discounted listings right now."
                : "Try another category or clear filters."}
            </p>

            <button
              type="button"
              className="cat-btn-primary"
              onClick={() => navigate("/catalog")}
            >
              View all products
            </button>
          </div>
        ) : (
          <>
            <div className="cat-grid">
              {products.map((product) => {
                const id = productId(product);

                const price = parseNum(
                  product.price ??
                  product.selling_price ??
                  product.sale_price
                );

                const oldPrice = parseNum(
                  product.original_price ??
                  product.originalPrice ??
                  product.compare_at_price ??
                  product.compare_price ??
                  product.old_price
                );

                const discount =
                  oldPrice > price && price > 0
                    ? Math.round(
                        ((oldPrice - price) / oldPrice) * 100
                      )
                    : 0;

                const img =
                  primaryImg?.(product.images, product) ||
                  product.cover_image ||
                  product.image ||
                  product.thumbnail ||
                  "";

                const hasVariants = Boolean(
                  (
                    Array.isArray(product.variants) &&
                    product.variants.length > 0
                  ) ||
                  product.has_variants ||
                  (
                    Array.isArray(product.options) &&
                    product.options.length > 0
                  )
                );

                const isWished = wishlist.has(id);

                const rating = Number(
                  product.rating || 0
                );

                const sold = Number(
                  product.sold_count ??
                  product.sold ??
                  0
                );

                return (
                  <article
                    key={
                      id ||
                      product.slug ||
                      `product-${Math.random()}`
                    }
                    className="cat-card"
                    onClick={() => goProduct(product)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        goProduct(product);
                      }
                    }}
                    role="link"
                    tabIndex={0}
                  >
                    <div className="cat-card__img-box">

                      {discount > 0 && (
                        <span className="cat-card__badge">
                          -{discount}%
                        </span>
                      )}

                      {product.badge && !discount && (
                        <span className="cat-card__badge cat-card__badge--soft">
                          {product.badge}
                        </span>
                      )}

                      {img ? (
                        <img
                          src={img}
                          alt={
                            product.name ||
                            product.title ||
                            "Product"
                          }
                          loading="lazy"
                        />
                      ) : (
                        <div className="cat-card__img-ph">
                          📦
                        </div>
                      )}

                      <button
                        type="button"
                        className="cat-card__wish"
                        onClick={(event) =>
                          toggleWish(id, event)
                        }
                        aria-label={
                          isWished
                            ? "Remove from saved"
                            : "Save"
                        }
                      >
                        <FiHeart
                          size={14}
                          fill={
                            isWished
                              ? "#ff6000"
                              : "none"
                          }
                          color={
                            isWished
                              ? "#ff6000"
                              : "#666"
                          }
                        />
                      </button>
                    </div>

                    <div className="cat-card__body">

                      <h3 className="cat-card__title">
                        {product.name ||
                          product.title ||
                          "Untitled product"}
                      </h3>

                      <div className="cat-card__price-row">
                        <span className="cat-card__price">
                          {hasVariants && (
                            <span className="cat-card__from">
                              From{" "}
                            </span>
                          )}

                          {fmtPrice(price)}
                        </span>

                        {oldPrice > price && (
                          <span className="cat-card__old">
                            {fmtPrice(oldPrice)}
                          </span>
                        )}
                      </div>

                      <div className="cat-card__meta">

                        {rating > 0 && (
                          <span className="cat-card__rating">
                            <StarIcon />
                            {" "}
                            {rating.toFixed(1)}
                          </span>
                        )}

                        {sold > 0 && (
                          <span className="cat-card__sold">
                            {sold >= 1000
                              ? `${(sold / 1000).toFixed(1)}k sold`
                              : `${sold} sold`}
                          </span>
                        )}

                      </div>

                      {hasVariants && (
                        <div className="cat-card__variants">
                          <div
                            className="cat-var-dots"
                            aria-hidden
                          >
                            <span className="cat-var-dot c1" />
                            <span className="cat-var-dot c2" />
                            <span className="cat-var-dot c3" />
                          </div>

                          <span className="cat-var-text">
                            + Options
                          </span>
                        </div>
                      )}

                    </div>
                  </article>
                );
              })}
            </div>

            {/* Load more */}

            {!loading && hasMore && (
              <div className="cat-load-more">
                <button
                  type="button"
                  className="cat-btn-outline"
                  onClick={() =>
                    fetchProducts(offset + PAGE_SIZE, true)
                  }
                  disabled={loadingMore}
                >
                  {loadingMore
                    ? "Loading…"
                    : "Load more products"}
                </button>
              </div>
            )}
          </>
        )}

        {/* Recently viewed */}

        {related.length > 0 && (
          <section
            className="cat-related"
            aria-label="Recently viewed"
          >
            <h2 className="cat-related__title">
              Recently viewed
            </h2>

            <div className="cat-related__scroll">
              {related.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="cat-related__card"
                  onClick={() =>
                    navigate(
                      `/shop/${item.slug || item.id}`
                    )
                  }
                >
                  <div className="cat-related__img">
                    {item.image ? (
                      <img
                        src={item.image}
                        alt=""
                        loading="lazy"
                      />
                    ) : (
                      <span>📦</span>
                    )}
                  </div>

                  <span className="cat-related__name">
                    {item.name || "Product"}
                  </span>

                  <span className="cat-related__price">
                    {fmtPrice(parseNum(item.price))}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

      </main>

      {/* Floating sort button */}

      <div className="cat-floating-action">
        <button
          type="button"
          className="cat-fab-btn"
          onClick={() => setShowSort(true)}
        >
          <FiFilter
            size={16}
            aria-hidden
          />

          Sort &amp; Filter
        </button>
      </div>

      {/* Sort sheet */}

      {showSort && (
        <div
          className="cat-sheet-overlay"
          onClick={() => setShowSort(false)}
          role="presentation"
        >
          <div
            className="cat-sheet"
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Sort products"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="cat-sheet-head">
              <h3>
                Sort by
              </h3>

              <button
                type="button"
                className="cat-sheet-close"
                onClick={() => setShowSort(false)}
                aria-label="Close"
              >
                <FiX size={20} />
              </button>
            </div>

            <div className="cat-sheet-body">
              {SORT_OPTIONS.map((option) => (
                <button
                  key={option.val}
                  type="button"
                  className={`cat-sheet-row${
                    activeSort === option.val
                      ? " active"
                      : ""
                  }`}
                  onClick={() => setSort(option.val)}
                >
                  {option.label}

                  {activeSort === option.val && (
                    <FiCheck color="#ff6000" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}