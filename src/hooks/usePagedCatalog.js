import { useCallback, useEffect, useRef, useState } from "react";
import { fetchProductsPage } from "../loemart/mobile/mobileHelpers";

const LIMIT = 30;     // items per fetch
const BATCHES = 3;    // fetches per page: 30 + 30 + 30 = 90

const keyOf = (p) => String(p?.id ?? p?.product_id ?? p?._id ?? p?.slug ?? "");

/**
 * One hook owns all catalog paging.
 * - Page 0 loads 30, scrolling adds 30, then 30 more (90).
 * - After that, auto-load stops and the pager bar shows.
 * - Next page continues from API page (block * 3 + 1).
 */
export function usePagedCatalog({ sort = "newest" } = {}) {
  const [block, setBlock] = useState(0);
  const [items, setItems] = useState([]);
  const [batch, setBatch] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [total, setTotal] = useState(null);
  const [loaded, setLoaded] = useState(false);

  const seed = useRef(Math.random().toString(36).slice(2));
  const cache = useRef(new Map());
  const lock = useRef(false);
  const sentinelRef = useRef(null);

  const run = useCallback(
    async (b, n, base) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        const r = await fetchProductsPage(
          b * BATCHES + n + 1, LIMIT, sort, seed.current
        );
        const seen = new Set(base.map(keyOf));
        const fresh = r.products.filter((p) => !seen.has(keyOf(p)));
        const next = [...base, ...fresh];
        const more = r.hasMore && fresh.length > 0;

        setItems(next);
        setBatch(n + 1);
        setHasMore(more);
        if (r.total != null) setTotal(r.total);
        cache.current.set(b, { items: next, batch: n + 1, hasMore: more });
      } finally {
        lock.current = false;
        setBusy(false);
        setLoaded(true);
      }
    },
    [sort]
  );

  const goTo = useCallback(
    (b) => {
      if (lock.current || b < 0) return;
      window.scrollTo({ top: 0, behavior: "auto" });
      setBlock(b);
      const hit = cache.current.get(b);
      if (hit) {
        setItems(hit.items);
        setBatch(hit.batch);
        setHasMore(hit.hasMore);
        return;
      }
      setItems([]);
      setBatch(0);
      setHasMore(true);
      run(b, 0, []);
    },
    [run]
  );

  const loadMore = useCallback(() => {
    if (busy || !hasMore || batch >= BATCHES) return;
    run(block, batch, items);
  }, [busy, hasMore, batch, block, items, run]);

  // first load
  useEffect(() => {
    goTo(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pageDone = batch >= BATCHES || (batch > 0 && !hasMore);
  const autoLoad = batch > 0 && !pageDone && !busy;

  // infinite-scroll sentinel (only active while autoLoad is true)
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !autoLoad) return;
    const io = new IntersectionObserver(
      ([e]) => e.isIntersecting && loadMore(),
      { rootMargin: "350px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [autoLoad, loadMore]);

  return {
    items,
    total,
    page: block + 1,
    totalPages: total ? Math.ceil(total / (LIMIT * BATCHES)) : null,
    busy,
    loaded,
    showPager: pageDone && !busy && items.length > 0,
    canNext: hasMore,
    canPrev: block > 0,
    next: () => hasMore && goTo(block + 1),
    prev: () => goTo(block - 1),
    sentinelRef,
  };
}
