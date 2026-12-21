# Loemart Homepage — UI Redesign Spec

> Scope: `src/loemart/Testpage.jsx` + `src/styles/Testpage.css` (served at `/loemart/testpage`),
> plus the shared chrome it renders (`Footer`, `BottomNav`, `FloatingCartButton`).
> Companion mockups: `docs/design/homepage-desktop.png`, `docs/design/homepage-mobile.png`.

---

## 1. Design audit — what we found in the repo

### What already works (keep it)
- **Solid information architecture** — hero → categories → campaign → deals → featured → local → seller CTA → benefits → footer is the right marketplace shape.
- **Real accessibility work** — drawer focus trap, `focus-visible` rings, keyboard-operable cards, `aria-*` attributes, Escape to close.
- **Good loading UX** — per-section shimmer skeletons, no layout jumps.
- **Honest data handling** — flash deals only render with genuine discounts, "Featured" instead of "Trending", campaigns only show attached products.
- **Mature sibling components** — `MasonryCard` (SVG star ratings, wishlist heart, quick-add, variant sheet), `FloatingCartButton` (draggable, edge-snapping), `BottomNav` (portal-rendered, framer-motion badges) are all production-quality.

### Problems to fix
| # | Problem | Evidence | Impact |
|---|---------|----------|--------|
| 1 | **3 font families in one app** — Testpage uses Inter, `index.html` loads DM Sans, `index.css` loads Fraunces + Plus Jakarta Sans | `Testpage.css:8`, `index.html:83` | Inconsistent, unpolished feel |
| 2 | **Emoji icons** (📱💻🎧…) instead of SVG | `CATEGORIES`, `BENEFITS` in Testpage.jsx | Looks cheap, renders differently per OS, bad for a11y |
| 3 | **Homepage card is weaker than the market card** — no wishlist, no ratings, no quick-add; `MasonryCard` has all three | ProductCard in Testpage.jsx vs `MasonryCard.jsx` | Feature regression vs rest of app |
| 4 | **Hero is copy-past center-only** — no trust signals (payments, delivery, chat) above the fold | `lm-hero` | Low trust → low conversion for a new marketplace |
| 5 | **Section order buries deals** — campaign sits above flash deals | JSX sections 4–5 | High-intent users scroll past the best hook |
| 6 | **Contrast failure** — white/orange small text on `#FF5C00` ≈ 3.1:1, orange text on white ≈ 3.4:1 (AA needs 4.5:1) | `--orange: #FF5C00` | Accessibility + legibility |
| 7 | **Floating chrome can collide** — scroll-top at `bottom:160px`, FAB at `bottom:110px`, BottomNav ~64px + safe-area | `Testpage.css:12` | Buttons overlap on short screens |
| 8 | **No trust/payment strip** — Paystack is integrated (`@paystack/inline-js`) but never surfaced | package.json | Missed trust cue |
| 9 | **Two big cards use raw emoji** as the hero visual (📍🛍️) | `MarketplaceCard` | Weakest part of the hero |
| 10 | **No empty/error recovery** beyond one `lm-empty` text block | — | Dead-ends when API is down |

---

## 2. Design principles

1. **Two marketplaces, one brand** — Local (charcoal) vs Market (orange) must be instantly distinguishable everywhere, but share type, radius, and spacing.
2. **Trust above the fold** — payment, delivery, and chat-seller proof sit in the hero, not buried.
3. **One typeface, one icon set** — DM Sans (already loaded in `index.html`) + `lucide-react` (already a dependency, already used by `MasonryCard`).
4. **Mobile-first, desktop-composed** — every section is designed at 390px first, then re-composed at 1024px+.
5. **Earn the scroll** — cheapest, highest-intent content (deals) comes early; heavy brand stories come later.

---

## 3. Design tokens v2 (single source of truth)

New file `src/styles/loemart/home-tokens.css`, imported by `Testpage.css`. This overrides the ad-hoc vars currently declared inside `.lm-test`.

### Colour
| Token | Value | Use | Contrast |
|-------|-------|-----|----------|
| `--o` | `#FF5C00` | Brand fills, icons, large surfaces, badges | ≥3:1 — large/graphic use only |
| `--o-btn` | `#D14900` | Primary buttons with small white text | **4.5:1 vs white ✓** |
| `--o-ink` | `#C2410C` | Small orange text on light bg (links, prices) | **5.2:1 vs white ✓** |
| `--o-soft` | `#FFF3EE` | Tinted surfaces, hover backgrounds, eyebrow pills | — |
| `--ink` | `#141210` | Headlines / primary text | 16:1 ✓ |
| `--ink-2` | `#5A5650` | Body / secondary text | 7:1 ✓ |
| `--ink-3` | `#A8A39D` | Placeholders, meta | non-essential only |
| `--bg` | `#F7F4EF` | Page background, `--alt` section bands | — |
| `--surface` | `#FFFFFF` | Cards, header | — |
| `--bd` | `#EAE6E0` | Borders / dividers | — |
| `--night` | `#171512` | Local card, seller CTA, dark banners | white text 16:1 ✓ |
| `--deal` | `#E53935` | Flash-deal accents, cart badge | 4.6:1 vs white ✓ |
| `--ok` | `#15803D` | Verified / success chips | — |

### Typography — DM Sans only
| Role | Size / weight / tracking |
|------|--------------------------|
| Display (H1) | `clamp(34px, 5vw, 56px)` / 800 / `-0.03em` |
| Section H2 | 26px desktop, 20px mobile / 800 / `-0.02em` |
| Card title | 14px / 600, 2-line clamp |
| Price | 16px / 800, `--o-ink` on light |
| Body | 14–16px / 400, line-height 1.65 |
| Micro / badge | 11–12px / 700, `+0.04em`, uppercase for tags only |

### Shape, depth, motion
- Radius: `--r-sm 8px` (buttons/inputs), `--r-md 12px` (tiles), `--r-lg 16px` (cards), `--r-xl 20px` (banners), pill for chips.
- Shadows: rest `0 1px 2px rgba(20,18,16,.05)`; hover `0 12px 28px rgba(20,18,16,.10)`; FAB `0 8px 24px rgba(0,0,0,.18)`.
- Motion: `--ease: cubic-bezier(.16,1,.3,1)`, 180–260ms; all hover/entrance motion wrapped in `@media (prefers-reduced-motion: reduce)`.
- Spacing: 4px base; section padding `72px` desktop / `44px` mobile; grid gap `16px` / `10px`.

---

## 4. Information architecture & wireframes

### Final section order (changed from current)
1. Sticky header + search
2. **Hero** — copy + trust chips + the two marketplace cards
3. Categories
4. **Flash deals** ← moved up (was after campaign)
5. Campaign spotlight
6. Featured on Loemart Market
7. Fresh on Loemart Local
8. Why Loemart (benefits)
9. Seller CTA
10. **Trust & payments strip** ← new
11. Footer
+ persistent: `BottomNav`, `FloatingCartButton`, scroll-to-top

### Desktop ≥1024px
```
┌─────────────────────────────────────────────────────────────────┐
│ HEADER 72px sticky · Loe·mart | Local Market Deals Sell |       │
│         [ 🔍 search pill ─────────── Search ] | 👤 | 🛒 ②      │
├─────────────────────────────────────────────────────────────────┤
│ HERO  (warm radial glow)                                       │
│ ┌ left ────────────────────────┐ ┌ right ────────────────────┐ │
│ │ ▸ pill: TWO MARKETPLACES,    │ │ ┌─ charcoal ────────────┐ │ │
│ │   ONE PLATFORM               │ │ │ 📍 Loemart Local      │ │ │
│ │ Shop Local.                  │ │ │ 3 feature lines       │ │ │
│ │ Shop Online.  (orange)       │ │ │ [Explore Local →]     │ │ │
│ │ Sub-copy 2 lines             │ │ └───────────────────────┘ │ │
│ │ ✓ Verified sellers           │ │ ┌─ orange gradient ─────┐ │ │
│ │ ✓ Managed delivery           │ │ │ 🛍️ Loemart Market     │ │ │
│ │ ✓ Paystack-secured checkout  │ │ │ 3 feature lines       │ │ │
│ │ 12k+ listings · 4.8★ · 24/7  │ │ │ [Shop Market →]       │ │ │
│ └──────────────────────────────┘ │ └───────────────────────┘ │ │
├─────────────────────────────────────────────────────────────────┤
│ EXPLORE CATEGORIES                              See all →       │
│ [📱][💻][🎧][👗][🏠][🛒][💄][🚗]   ← lucide outline icons      │
├─────────────────────────────────────────────────────────────────┤
│ ⚡ FLASH DEALS  [05 : 42 : 11]                  See all →       │
│ ┌ card ┐┌ card ┐┌ card ┐┌ card ┐┌ card ┐   (snap rail)         │
├─────────────────────────────────────────────────────────────────┤
│ 🔥 CAMPAIGN banner (orange gradient / image + scrim)            │
│ [ View Campaign ]        [6-up product row]                    │
├─────────────────────────────────────────────────────────────────┤
│ FEATURED ON LOEMART MARKET                     See all →        │
│ [4-column product grid]                                        │
├─────────────────────────────────────────────────────────────────┤
│ FRESH ON LOEMART LOCAL  (alt band)              See all →       │
│ [4-column grid · 📍 location chips]                            │
├─────────────────────────────────────────────────────────────────┤
│ WHY LOEMART · 4 benefit cards (icon, title, text)               │
├─────────────────────────────────────────────────────────────────┤
│ ┌ charcoal banner: Start Selling on Loemart  [Register →] ┐    │
├─────────────────────────────────────────────────────────────────┤
│ TRUST STRIP: Paystack · Bank transfer · Managed Delivery ·      │
│              Buyer protection · Chat-to-buy                     │
├─────────────────────────────────────────────────────────────────┤
│ FOOTER (existing)                                               │
└─────────────────────────────────────────────────────────────────┘
```

### Mobile ≤600px
```
┌───────────────────────────────┐
│ ☰   Loe·mart        👤  🛒 ② │  row 1 (56px sticky)
│ [ 🔍 search …………  Search ]    │  row 2
├───────────────────────────────┤
│ pill: TWO MARKETPLACES…       │
│ Shop Local. Shop Online.      │
│ Sub-copy                      │
│ ✓ chips (wrap, scroll-x)      │
│ ┌ charcoal: Local ─────────┐  │
│ ┌ orange:    Market ───────┐  │  stacked, full-width, 160px tall
├───────────────────────────────┤
│ Categories — 2-row grid (4×2) │
├───────────────────────────────┤
│ ⚡ Flash deals · rail 72vw cards
├───────────────────────────────┤
│ Campaign banner (16:9)        │
│  [View Campaign]              │
├───────────────────────────────┤
│ Featured — 2-col grid         │
│ Fresh on Local — 2-col grid   │
├───────────────────────────────┤
│ Why Loemart — 2-col cards     │
│ Seller CTA — stacked banner   │
│ Trust strip — 2-col grid      │
├───────────────────────────────┤
│ Footer                        │
│ ▓▓▓ BottomNav (fixed) ▓▓▓     │
│        (🛒 FAB)  (↑)          │  FAB bottom:110px · ↑ bottom:176px
└───────────────────────────────┘
```

---

## 5. Section-by-section spec

### 5.1 Header (sticky)
- **Desktop:** single72px row — logo left · nav links (Loemart Local, Loemart Market, Deals, Start Selling) · flexible search (pill, `--r-sm` 10px, orange `--o-btn` Search button) · Account + Cart with red count badge.
- **Mobile:** two rows — row 1: hamburger, logo, account, cart; row 2: full-width search. 58px + 48px, `backdrop-filter: blur(12px)` on `rgba(255,255,255,.92)` (keep).
- Search submit already routes to `/search?q=` — keep. Add `aria-label` + focus ring (exists).

### 5.2 Hero + marketplace cards
- Two-column at ≥900px (copy left, cards stacked right); single column below.
- **Eyebrow pill** on `--o-soft`, `--o-ink` text (AA-safe).
- **H1:** "Shop Local." ink + "Shop Online." in `--o-ink` (not raw `#FF5C00` — contrast).
- **Trust chips (new):** three inline chips with lucide icons — `BadgeCheck` Verified sellers · `Truck` Managed delivery · `ShieldCheck` Paystack-secured. These map to real platform features already in the codebase.
- **Stat row (new):** `12k+ listings · 4.8★ buyers' rating · 24/7 support` — **placeholders**, wire to real metrics before launch (do not ship invented numbers; hide the row until an endpoint exists).
- **Marketplace cards v2:**
  - Replace emoji with lucide icons in a 52px tinted rounded square (`MapPin`, `ShoppingBag`).
  - Add **3 feature bullets** each (Local: Nearby listings / Direct seller chat / Negotiate & meet. Market: Secure checkout / Managed delivery / Buyer protection).
  - CTA becomes a real pill button (`white` bg, brand-ink text) with `ArrowRight` icon; whole card remains clickable (keep current keyboard behaviour).
  - Charcoal card gets a subtle dot-grid pattern; orange card keeps `linear-gradient(135deg,#FF5C00,#FF8749)` — both at `--r-xl 20px`.

### 5.3 Categories
- Same 8 categories. **Swap emoji → lucide outline icons** (Smartphone, Monitor, Headphones, Shirt, House, ShoppingBasket, Sparkles, Car) at 26px, `--ink` stroke, inside a 48px `--o-soft` circle.
- Desktop: 8-across tiles (unchanged grid). Tablet: 4×2. Mobile: 4×2 at 16px padding (unchanged) — tiles ≥72px tall for tap comfort.
- Hover/focus: border → `--o`, icon circle → white, lift 3px (existing behaviour, retokenised).

### 5.4 Flash deals (moved above campaign)
- Header: `Zap` icon in `--deal` + "Flash Deals" + dark countdown chip (only when `DEALS_HAVE_MIDNIGHT_EXPIRY` is real — keep that guard).
- Rail: horizontal snap, cards `200px` desktop / `72vw` max `176px` mobile, hidden scrollbar (exists), add edge-fade mask + "drag →" affordance on desktop.
- Card badges: `--deal` discount pill top-left, **new** wishlist heart top-right (localStorage key `loemart-wishlist` from `mobileHelpers`).
- Keep honest rule: section hidden when there are no genuine discounts; fallback heading "Deals of the Day" only if a curated endpoint appears.

### 5.5 Campaign spotlight
- Keep structure (banner + attached products). Changes:
  - Banner scrim strengthened: `linear-gradient(100deg, rgba(23,21,18,.82), rgba(23,21,18,.35))` so title passes AA over any image.
  - Content left-aligned on desktop (currently centered) for a more editorial feel; CTA `white` pill.
  - Product row → 6-up grid desktop, horizontal snap rail mobile (currently a 2-col grid on mobile — cramped).
  - Add slide dots if >1 active campaign (data already returns an array).

### 5.6 Featured on Loemart Market
- 4-col grid desktop / 3 tablet / 2 mobile (exists).
- Cards upgrade to **Product Card v2** (§6.3).
- Keep the honest fallback to first 8 products when none are promoted, but label the section subtitle dynamically: "Handpicked products from top sellers" (promoted) vs "Popular on Loemart Market" (fallback) — don't claim curation that isn't happening.

### 5.7 Fresh on Loemart Local
- Same grid; local card variant: `📍 location chip` (exists) + "Chat direct with seller" micro-line with `MessageCircle` icon instead of `by seller` text.
- Section band uses `--bg` (exists) to separate the two marketplaces visually.

### 5.8 Why Loemart (benefits)
- Emoji → lucide icons (`RepeatHandshake`, `Handshake`, `Truck`, `Globe2`) in 44px `--o-soft` circles.
- 4 cards desktop / 2 mobile (exists). Add a top hairline in `--o` on hover only.

### 5.9 Seller CTA
- Keep charcoal banner; add decorative concentric rings (CSS `repeating-radial-gradient`, low opacity) instead of the single radial blob.
- Button → `--o-btn` pill (AA), hover `translateY(-2px)` (exists).

### 5.10 Trust & payments strip (new)
- Full-width `--surface` band, 56–72px tall, muted greyscale items that colourise on hover:
  `Paystack secured` · `Bank transfer` · `Managed delivery` · `Buyer protection` · `Chat to buy`.
- Use text + lucide icons (no fake partner logos). Single row desktop, 2-col wrap mobile.
- This is the cheapest trust win on the page — it surfaces integrations you already ship.

### 5.11 Bottom chrome (collision fixes)
- BottomNav (existing portal) unchanged: `height 64px + env(safe-area-inset-bottom)`.
- `FloatingCartButton`: default `bottom: 110px` (exists).
- Scroll-to-top: move `bottom: 160px → 176px`, `right: 24px → 16px` on mobile; hide it while the FAB is visible at the same right edge (or pin scroll-top to the left edge on mobile — recommended: **left edge**, avoids the stack entirely).
- `.lm-test` padding-bottom: `80px → calc(64px + safe-area + 24px)`.

---

## 6. Component specs

### 6.1 Buttons
| Variant | Style |
|---------|-------|
| Primary | `--o-btn` bg, white, 14px/700, `--r-sm` 10px, hover `#BC4200`, active `scale(.98)` |
| On-dark | White bg, `--ink` text, hover `--o-soft` |
| Ghost | transparent, `--o-ink` text, 14px/700, hover underline |

### 6.2 Badges / chips
- Discount: `--deal` bg, white, 11px/800, pill.
- Featured: `rgba(23,21,18,.78)` bg, `#FFD166` text (keep current look — it works).
- Location: white/88 `blur(6px)` pill, `MapPin` 11px.
- Trust chip: `--surface` bg, 1px `--bd`, `--ink-2` text, icon `--o-ink`.

### 6.3 Product Card v2 (the key upgrade)
Adopt `MasonryCard`'s proven pattern in the lighter homepage card:
```
┌──────────────────────────┐
│ [img 1:1]     ♡ ← heart │  discount pill top-left (if any)
│              ⭐ Featured │  promo / location chips
├──────────────────────────┤
│ Title (2-line clamp)     │  14px/600
│ ★★★★☆ 4.2   (only if     │  reuse SVG star pattern from MasonryCard
│   rating > 0)            │
│ ₦12,500  ₦18,000         │  price 16px/800 --o-ink · old struck
│ by Seller · 📍 Lagos     │  12px --ink-2
└──────────────────────────┘
```
- Hover: `translateY(-4px)`, shadow, image `scale(1.04)` (exists).
- Wishlist: toggles `loemart-wishlist` key, `aria-pressed`, optimistic; hidden when the API payload has no id.
- Card stays fully clickable + keyboard operable (exists — keep).
- `loading="lazy"`, explicit `aspect-ratio:1/1` (exists) — keeps CLS at 0.

### 6.4 Skeletons
- Keep shimmer grids. Add a hero-level skeleton only for the stats row (cards themselves don't need data).

### 6.5 Empty / error states
- Pattern: 64px lucide icon in `--o-soft` circle + 14px `--ink-2` line + optional ghost button.
- Per-section: Flash → "No live deals right now — Browse Market →"; Featured → "Fresh stock is on the way"; Local → "No nearby listings yet — Post the first one →".
- Fetch failure keeps current `console.error` but sections should render the empty state instead of silently blank (market products already fall through to `lm-empty` — extend to local/campaign).

---

## 7. Interaction & motion

| Element | Behaviour |
|---------|-----------|
| Cards / tiles | hover lift 3–4px, 200ms `--ease`, shadow fade |
| Product image | `scale(1.04)` 300ms on hover only (pointer:fine) |
| Rails | `scroll-snap-type: x mandatory`, hidden scrollbar, edge fade |
| Drawer | slide-in 250ms (exists), focus trap (exists), scroll lock (exists) |
| Count badge | spring pop on change (BottomNav already does this via framer-motion) |
| Skeletons | shimmer 1.5s (exists) |
| All of the above | disabled/flattened under `prefers-reduced-motion: reduce` |

---

## 8. Accessibility checklist (acceptance)
- [ ] All text ≥ 4.5:1 (tokens table in §3 guarantees it if used as specified)
- [ ] Every interactive element has `:focus-visible` ring in `--o-btn`, 2–3px offset (exists — retokenise)
- [ ] Icon-only buttons keep `aria-label` (exists)
- [ ] Wishlist uses `aria-pressed`; countdown uses `aria-live="polite"` (exists)
- [ ] Images: meaningful `alt`, decorative marked `aria-hidden` (exists)
- [ ] Tap targets ≥ 44×44px on mobile (category tiles, header buttons)
- [ ] Drawer: Escape + focus trap + scroll lock + focus restore (exists — keep)
- [ ] `prefers-reduced-motion` honoured

---

## 9. Responsive matrix

| Breakpoint | Grid | Categories | Hero | Rails |
|------------|------|-----------|------|-------|
| ≤360 | 2-col, benefits 1-col | 2-col | stacked | cards 160px |
| ≤600 | 2-col | 4×2 | stacked, cards full-width | 72vw snap |
| ≤900 | 2-col | 4×2 | stacked | — |
| ≤1024 | 3-col | 4×2 | 2-col ≥900px | 200px |
| >1024 | 4-col | 8-across | 2-col | 200px |

---

## 10. Implementation plan

### Phase 1 — Foundation (1 PR)
1. Add `src/styles/loemart/home-tokens.css` (§3) and import from `Testpage.css`.
2. Replace Inter with DM Sans; sweep `Testpage.css` to use tokens (keep class names → zero JSX churn).
3. Fix bottom-chrome collisions (§5.11).

### Phase 2 — Hero & chrome (1 PR)
4. Header: desktop nav links, two-row mobile layout (§5.1).
5. Hero: 2-col layout, trust chips, stat row scaffold (hidden until real data), marketplace cards v2 with lucide icons + feature bullets (§5.2).
6. Categories: emoji → lucide (§5.3).

### Phase 3 — Content sections (1 PR)
7. Reorder: flash deals above campaign (§4).
8. Product Card v2 + wishlist + SVG ratings (extract `StarRating` from `MasonryCard.jsx` into `src/components/StarRating.jsx`, import in both) (§6.3).
9. Campaign left-aligned desktop + rail on mobile (§5.5).
10. Benefits icons, seller CTA rings, **new trust strip** (§5.8–5.10).

### Phase 4 — States & QA (1 PR)
11. Per-section empty/error states (§6.5).
12. Contrast + keyboard + reduced-motion pass (§8).
13. Visual QA at 360 / 390 / 768 / 1024 / 1440 against `docs/design/*.png`.

### Files touched
| File | Change |
|------|--------|
| `src/styles/loemart/home-tokens.css` | **new** — tokens |
| `src/styles/Testpage.css` | retokenise, sections, responsive fixes |
| `src/loemart/Testpage.jsx` | section order, lucide icons, card v2, trust strip, empty states |
| `src/components/StarRating.jsx` | **new** — extracted from `MasonryCard` |
| `src/loemart/mobile/MasonryCard.jsx` | import shared `StarRating` (no behaviour change) |
| `docs/design/*.png` | design mockups (this spec's companions) |

### Out of scope (deliberately)
- `/loemart` HomePageMobile/Desktop — same tokens should be adopted there in a follow-up.
- Real stats/metrics endpoint — spec hides placeholders until it exists.
- Dark theme — tokens are named so a dark skin can be added later (`--surface`/`--ink` are semantic).
