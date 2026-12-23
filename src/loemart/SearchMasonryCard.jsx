import { memo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Heart, ShoppingBag } from "lucide-react";
import axios from "axios";
import { toast } from "react-hot-toast";
import { getImageUrl, formatCity, PinIcon } from "../components/MasonryCard";
import {
  API,
  CART_KEY,
  calcDiscountPct,
  formatPrice,
  getProductPath,
} from "./mobile/mobileHelpers";

const CART_ITEMS_URL = `${API}/cart/items`;

const isLoggedIn = () => {
  try {
    const t = localStorage.getItem("marketplace_token");
    return !!(t && t !== "null" && t !== "undefined");
  } catch {
    return false;
  }
};

const authHeaders = () => {
  let token = null;
  try {
    token = localStorage.getItem("marketplace_token");
  } catch {
    /* storage blocked */
  }
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

function readGuestCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY) || "[]");
  } catch {
    return [];
  }
}

function writeGuestCart(cart) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch {
    /* storage blocked */
  }
  window.dispatchEvent(new Event("cart-updated"));
}

/* ══════════════════════════════════════════════════════════════
   NEW MasonryCard for the combined /0/search results.
   One card for BOTH marketplaces:
   - source chip: "Marketplace" (public) vs "Loemart Market"
   - source-aware routing: /product/:id (public) vs /shop/:slug (market)
   - guest cart (mm_cart) + logged-in cart API, wishlist, real discount %
══════════════════════════════════════════════════════════════ */
function SearchMasonryCard({
  product,
  isWished = false,
  onWishlist,
  onCartUpdate,
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  if (!product) return null;

  const id = product.id ?? product.product_id;
  const title = product.title || product.name || "Untitled Product";
  const price = Number(
    product.price ?? product.selling_price ?? product.sale_price ?? 0
  );
  const oldPrice = Number(
    product.attributes?.original_price ??
      product.original_price ??
      product.originalPrice ??
      0
  );
  const pct = calcDiscountPct(price, oldPrice);
  const img = getImageUrl(product);
  const isMarket = !!product._market;
  const source = isMarket ? "Loemart Market" : "Marketplace";
  const cityLabel = formatCity(product);

  const open = () => {
    if (id == null) return;
    navigate(isMarket ? getProductPath(product) : `/product/${id}`);
  };

  const handleKey = (e) => {
    if (e.key === "Enter") open();
  };

  const handleWish = (e) => {
    e.stopPropagation();
    onWishlist?.(product);
  };

  const handleAdd = async (e) => {
    e.stopPropagation();
    if (busy || id == null) return;

    // Products with variants: let the product page pick options.
    const variants = Array.isArray(product.variants) ? product.variants : [];
    if (variants.length > 0) {
      open();
      return;
    }

    setBusy(true);
    try {
      if (isLoggedIn()) {
        try {
          await axios.post(
            CART_ITEMS_URL,
            { product_id: id, variant_id: null, qty: 1 },
            { headers: authHeaders(), timeout: 10000 }
          );
        } catch (apiErr) {
          const status = apiErr?.response?.status;
          if (status === 401 || status === 403) {
            try {
              localStorage.removeItem("marketplace_token");
            } catch {
              /* storage blocked */
            }
            toast.error("Session expired — please log in again");
            return;
          }
          throw apiErr;
        }
      } else {
        const cart = readGuestCart();
        const key = `${id}__default`;
        const idx = cart.findIndex(
          (c) => String(c.productId || c.product_id) === String(id)
        );
        if (idx >= 0) {
          cart[idx].qty = (Number(cart[idx].qty) || 1) + 1;
        } else {
          cart.push({
            id: key,
            productId: id,
            product_id: id,
            name: title,
            image: img,
            price,
            originalPrice: pct > 0 ? oldPrice : null,
            variant: null,
            slug: product.slug || String(id),
            qty: 1,
            stock: product.stock ?? product.maxStock ?? null,
            addedAt: Date.now(),
          });
        }
        writeGuestCart(cart);
      }
      toast.success("Added to cart");
      onCartUpdate?.();
    } catch {
      toast.error("Could not add to cart");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      className={`lsc${isMarket ? "" : " lsc--marketplace"}`}
      role="link"
      tabIndex={0}
      onClick={open}
      onKeyDown={handleKey}
      aria-label={`${title} — ${formatPrice(price)}`}
    >
      <div className="lsc__media">
        <img className="lsc__img" src={img} alt={title} loading="lazy" />
        <span
          className={`lsc__source${isMarket ? " lsc__source--market" : ""}`}
        >
          {source}
        </span>
        {pct > 0 && <span className="lsc__disc">-{pct}%</span>}
        <button
          type="button"
          className={`lsc__wish${isWished ? " is-wished" : ""}`}
          onClick={handleWish}
          aria-label={isWished ? "Remove from wishlist" : "Add to wishlist"}
        >
          <Heart
            size={15}
            strokeWidth={2.2}
            fill={isWished ? "currentColor" : "none"}
            aria-hidden="true"
          />
        </button>
      </div>
      <div className="lsc__body">
        <h3 className="lsc__title">{title}</h3>
        <div className="lsc__prices">
          <span className="lsc__price">{formatPrice(price)}</span>
          {pct > 0 && <span className="lsc__old">{formatPrice(oldPrice)}</span>}
        </div>
        {/* State/location: public P2P products only (as in
            components/MasonryCard). Loemart Market cards don't
            show state or the "Nigeria" fallback. */}
        {!isMarket && (
          <div className="lsc__loc">
            <PinIcon size={10} />
            <span>{cityLabel}</span>
          </div>
        )}
        {/* Marketplace (public) items are chat-based — buyers contact
            the seller instead of checking out, so only Loemart Market
            items get an add-to-cart button. */}
        {isMarket && (
          <button
            type="button"
            className="lsc__cart"
            onClick={handleAdd}
            disabled={busy}
          >
            <ShoppingBag size={14} strokeWidth={2.4} aria-hidden="true" />
            {busy ? "Adding…" : "Add to cart"}
          </button>
        )}
      </div>
    </article>
  );
}

export default memo(SearchMasonryCard);
