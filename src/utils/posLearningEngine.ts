import { storeDb as supabase } from '../lib/storeDb';
import { Product } from '../types';

export type PairAffinityMap = Map<string, Map<string, number>>;

export interface CoPurchaseRecommendation {
  product: Product;
  score: number;
  totalPairHits: number;
}

interface CachedProductMetrics {
  total_sold_qty: number;
  bill_appearances: number;
  last_sold_at: string | null;
}

interface CachedStoreLearning {
  products: Record<string, CachedProductMetrics>;
  pairs: Record<string, number>; // key: `${a}::${b}` where a < b
  backfilledAt?: string;
}

const STORAGE_KEY_PREFIX = 'nivopos_learning_v1_';
const backfillSessionDone = new Set<string>();

const makePairKey = (id1: string, id2: string): [string, string, string] => {
  return id1 < id2 ? [id1, id2, `${id1}::${id2}`] : [id2, id1, `${id2}::${id1}`];
};

const isSchemaMissingError = (err: any): boolean => {
  const msg = String(err?.message || err?.details || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find') ||
    msg.includes('schema cache')
  );
};

const readLocalCache = (storeId: string): CachedStoreLearning => {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${storeId}`);
    if (!raw) return { products: {}, pairs: {} };
    const parsed = JSON.parse(raw);
    return {
      products: parsed?.products && typeof parsed.products === 'object' ? parsed.products : {},
      pairs: parsed?.pairs && typeof parsed.pairs === 'object' ? parsed.pairs : {},
      backfilledAt: typeof parsed?.backfilledAt === 'string' ? parsed.backfilledAt : undefined,
    };
  } catch {
    return { products: {}, pairs: {} };
  }
};

const writeLocalCache = (storeId: string, cache: CachedStoreLearning) => {
  try {
    localStorage.setItem(`${STORAGE_KEY_PREFIX}${storeId}`, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
};

export const clonePairAffinityMap = (source: PairAffinityMap): PairAffinityMap => {
  const copy: PairAffinityMap = new Map();
  source.forEach((inner, key) => {
    copy.set(key, new Map(inner));
  });
  return copy;
};

const incrementPairInMap = (map: PairAffinityMap, a: string, b: string, delta: number) => {
  if (!a || !b || a === b || delta <= 0) return;
  let innerA = map.get(a);
  if (!innerA) {
    innerA = new Map<string, number>();
    map.set(a, innerA);
  }
  innerA.set(b, (innerA.get(b) || 0) + delta);

  let innerB = map.get(b);
  if (!innerB) {
    innerB = new Map<string, number>();
    map.set(b, innerB);
  }
  innerB.set(a, (innerB.get(a) || 0) + delta);
};

/**
 * Computes Smart Velocity Score for a product:
 * score = (bill_appearances * 3.0) + (total_sold_qty * 1.0) + recencyBoost
 * where recencyBoost adds +15 if last_sold_at <= 7 days ago, +6 if <= 30 days ago.
 */
export const computeSmartVelocityScore = (product: Product, nowMs = Date.now()): number => {
  const appearances = Math.max(0, Number(product.bill_appearances) || 0);
  const totalQty = Math.max(0, Number(product.total_sold_qty) || 0);

  let recencyBoost = 0;
  if (product.last_sold_at) {
    const soldMs = Date.parse(product.last_sold_at);
    if (!Number.isNaN(soldMs)) {
      const ageDays = (nowMs - soldMs) / (1000 * 60 * 60 * 24);
      if (ageDays <= 7) {
        recencyBoost = 15;
      } else if (ageDays <= 30) {
        recencyBoost = 6;
      }
    }
  }

  return appearances * 3.0 + totalQty * 1.0 + recencyBoost;
};

/**
 * Merges any locally cached metrics onto products when DB metrics are zero/absent.
 */
export const mergeCachedMetricsIntoProducts = (storeId: string, products: Product[]): Product[] => {
  if (!storeId || products.length === 0) return products;
  const cache = readLocalCache(storeId);
  if (Object.keys(cache.products).length === 0) return products;

  return products.map((p) => {
    const dbApp = Number(p.bill_appearances) || 0;
    const dbQty = Number(p.total_sold_qty) || 0;
    const cached = cache.products[p.id];
    if (!cached) return p;

    if (cached.bill_appearances > dbApp || cached.total_sold_qty > dbQty) {
      return {
        ...p,
        bill_appearances: Math.max(dbApp, cached.bill_appearances),
        total_sold_qty: Math.max(dbQty, cached.total_sold_qty),
        last_sold_at: p.last_sold_at || cached.last_sold_at,
      };
    }
    return p;
  });
};

/**
 * Loads `public.product_pair_affinity` for `storeId` into a symmetric adjacency map.
 * Merges cached fallback entries if the table is unavailable or still populating.
 */
export const loadPairAffinityMap = async (storeId: string): Promise<PairAffinityMap> => {
  const map: PairAffinityMap = new Map();
  if (!storeId) return map;

  const cache = readLocalCache(storeId);
  for (const [key, count] of Object.entries(cache.pairs)) {
    const [a, b] = key.split('::');
    if (a && b && count > 0) {
      incrementPairInMap(map, a, b, Number(count) || 0);
    }
  }

  try {
    const { data, error } = await supabase
      .from('product_pair_affinity')
      .select('product_a_id, product_b_id, pair_count')
      .eq('store_id', storeId);

    if (error) {
      if (!isSchemaMissingError(error)) {
        console.warn('[posLearningEngine] product_pair_affinity fetch note:', error.message);
      }
      return map;
    }

    if (data && data.length > 0) {
      // DB rows are authoritative for pairs present in DB
      for (const row of data) {
        const a = String(row.product_a_id || '');
        const b = String(row.product_b_id || '');
        const count = Number(row.pair_count) || 0;
        if (a && b && a !== b && count > 0) {
          let innerA = map.get(a);
          if (!innerA) {
            innerA = new Map();
            map.set(a, innerA);
          }
          innerA.set(b, Math.max(innerA.get(b) || 0, count));

          let innerB = map.get(b);
          if (!innerB) {
            innerB = new Map();
            map.set(b, innerB);
          }
          innerB.set(a, Math.max(innerB.get(a) || 0, count));
        }
      }
    }
  } catch (err: any) {
    console.warn('[posLearningEngine] Could not load pair affinity:', err?.message);
  }

  return map;
};

/**
 * Persists unordered pairs from a map delta / counts into `public.product_pair_affinity`.
 */
const persistPairsToSupabase = async (
  storeId: string,
  pairDeltas: Map<string, { a: string; b: string; count: number; lastPairedAt: string }>,
  mode: 'set' | 'increment'
) => {
  if (!storeId || pairDeltas.size === 0) return;

  try {
    // Load existing pair rows for this store once to merge safely without relying on custom SQL RPCs
    const { data: existingRows, error: fetchErr } = await supabase
      .from('product_pair_affinity')
      .select('id, product_a_id, product_b_id, pair_count')
      .eq('store_id', storeId);

    if (fetchErr) {
      if (!isSchemaMissingError(fetchErr)) {
        console.warn('[posLearningEngine] pair affinity read warning:', fetchErr.message);
      }
      return;
    }

    const existingByKey = new Map<string, { id?: string; pair_count: number }>();
    for (const row of existingRows || []) {
      const [, , key] = makePairKey(String(row.product_a_id), String(row.product_b_id));
      existingByKey.set(key, {
        id: row.id,
        pair_count: Number(row.pair_count) || 0,
      });
    }

    const upsertRows: any[] = [];
    pairDeltas.forEach((entry, key) => {
      const existing = existingByKey.get(key);
      const nextCount =
        mode === 'increment'
          ? (existing?.pair_count || 0) + entry.count
          : Math.max(existing?.pair_count || 0, entry.count);

      upsertRows.push({
        store_id: storeId,
        product_a_id: entry.a,
        product_b_id: entry.b,
        pair_count: nextCount,
        last_paired_at: entry.lastPairedAt,
      });
    });

    if (upsertRows.length === 0) return;

    const { error: upsertErr } = await supabase
      .from('product_pair_affinity')
      .upsert(upsertRows, { onConflict: 'store_id,product_a_id,product_b_id' });

    if (upsertErr && !isSchemaMissingError(upsertErr)) {
      // Fallback row-by-row if unique constraint differs
      for (const row of upsertRows) {
        const [, , key] = makePairKey(row.product_a_id, row.product_b_id);
        const existing = existingByKey.get(key);
        if (existing?.id) {
          await supabase
            .from('product_pair_affinity')
            .update({ pair_count: row.pair_count, last_paired_at: row.last_paired_at })
            .eq('id', existing.id)
            .eq('store_id', storeId);
        } else {
          await supabase.from('product_pair_affinity').insert(row);
        }
      }
    }
  } catch (err: any) {
    console.warn('[posLearningEngine] pair persistence note:', err?.message);
  }
};

/**
 * Silent one-time background backfill for a store whose products have `bill_appearances === 0`
 * yet already has past bills in `public.invoices` / `public.invoice_items`.
 */
export const backfillStoreLearningIfNeeded = async (
  storeId: string,
  products: Product[]
): Promise<{
  didBackfill: boolean;
  products: Product[];
  pairMap: PairAffinityMap;
}> => {
  const emptyResult = { didBackfill: false, products, pairMap: new Map() as PairAffinityMap };
  if (!storeId || products.length === 0) return emptyResult;

  const hasExistingSignals = products.some((p) => (Number(p.bill_appearances) || 0) > 0);
  if (hasExistingSignals || backfillSessionDone.has(storeId)) {
    return emptyResult;
  }

  backfillSessionDone.add(storeId);

  try {
    const validProductIds = new Set(products.map((p) => p.id));

    const { data: invoices, error: invErr } = await supabase
      .from('invoices')
      .select('id, created_at, items_json')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false })
      .limit(500);

    if (invErr || !invoices || invoices.length === 0) {
      return emptyResult;
    }

    const invoiceCreatedMap = new Map<string, string>();
    for (const inv of invoices) {
      invoiceCreatedMap.set(inv.id, inv.created_at || new Date().toISOString());
    }

    const { data: invoiceItems, error: itemsErr } = await supabase
      .from('invoice_items')
      .select('invoice_id, product_id, qty')
      .eq('store_id', storeId);

    const itemsByInvoice = new Map<string, Array<{ product_id: string; qty: number }>>();

    if (!itemsErr && invoiceItems && invoiceItems.length > 0) {
      for (const row of invoiceItems) {
        const invId = String(row.invoice_id || '');
        const prodId = String(row.product_id || '');
        if (!invId || !prodId || !validProductIds.has(prodId)) continue;
        const list = itemsByInvoice.get(invId) || [];
        list.push({ product_id: prodId, qty: Math.max(0, Number(row.qty) || 0) });
        itemsByInvoice.set(invId, list);
      }
    }

    // Fallback: inspect items_json on invoices that don't have invoice_items rows
    for (const inv of invoices) {
      if (itemsByInvoice.has(inv.id)) continue;
      if (!Array.isArray(inv.items_json)) continue;
      const list: Array<{ product_id: string; qty: number }> = [];
      for (const ji of inv.items_json) {
        const prodId = String(ji?.product_id || '');
        if (prodId && validProductIds.has(prodId)) {
          list.push({ product_id: prodId, qty: Math.max(0, Number(ji?.qty) || 0) });
        }
      }
      if (list.length > 0) {
        itemsByInvoice.set(inv.id, list);
      }
    }

    if (itemsByInvoice.size === 0) {
      return emptyResult;
    }

    const metricsMap = new Map<string, CachedProductMetrics>();
    const pairStats = new Map<string, { a: string; b: string; count: number; lastPairedAt: string }>();
    const pairMap: PairAffinityMap = new Map();

    itemsByInvoice.forEach((rows, invId) => {
      const invDate = invoiceCreatedMap.get(invId) || new Date().toISOString();
      const uniqueInBill = new Set<string>();

      for (const row of rows) {
        uniqueInBill.add(row.product_id);
        const cur = metricsMap.get(row.product_id) || {
          total_sold_qty: 0,
          bill_appearances: 0,
          last_sold_at: null,
        };
        cur.total_sold_qty += row.qty;
        if (!cur.last_sold_at || invDate > cur.last_sold_at) {
          cur.last_sold_at = invDate;
        }
        metricsMap.set(row.product_id, cur);
      }

      const ids = Array.from(uniqueInBill).sort();
      for (const id of ids) {
        const cur = metricsMap.get(id)!;
        cur.bill_appearances += 1;
      }

      for (let i = 0; i < ids.length; i += 1) {
        for (let j = i + 1; j < ids.length; j += 1) {
          const [a, b, key] = makePairKey(ids[i], ids[j]);
          const existing = pairStats.get(key) || {
            a,
            b,
            count: 0,
            lastPairedAt: invDate,
          };
          existing.count += 1;
          if (invDate > existing.lastPairedAt) {
            existing.lastPairedAt = invDate;
          }
          pairStats.set(key, existing);
          incrementPairInMap(pairMap, a, b, 1);
        }
      }
    });

    if (metricsMap.size === 0) {
      return emptyResult;
    }

    // Update local cache so it persists even if DB schema lacks columns/tables
    const cache = readLocalCache(storeId);
    metricsMap.forEach((m, prodId) => {
      cache.products[prodId] = m;
    });
    pairStats.forEach((p, key) => {
      cache.pairs[key] = Math.max(cache.pairs[key] || 0, p.count);
    });
    cache.backfilledAt = new Date().toISOString();
    writeLocalCache(storeId, cache);

    // Silently persist product stats to Supabase `public.products` (scoped by store_id)
    let productColumnsMissing = false;
    for (const [prodId, m] of metricsMap.entries()) {
      if (productColumnsMissing) break;
      const { error: updErr } = await supabase
        .from('products')
        .update({
          total_sold_qty: m.total_sold_qty,
          bill_appearances: m.bill_appearances,
          last_sold_at: m.last_sold_at,
        })
        .eq('id', prodId)
        .eq('store_id', storeId);

      if (updErr && isSchemaMissingError(updErr)) {
        productColumnsMissing = true;
      }
    }

    // Silently persist co-purchase pairs to Supabase `public.product_pair_affinity`
    await persistPairsToSupabase(storeId, pairStats, 'set');

    const updatedProducts = products.map((p) => {
      const m = metricsMap.get(p.id);
      if (!m) return p;
      return {
        ...p,
        total_sold_qty: m.total_sold_qty,
        bill_appearances: m.bill_appearances,
        last_sold_at: m.last_sold_at,
      };
    });

    return {
      didBackfill: true,
      products: updatedProducts,
      pairMap,
    };
  } catch (err: any) {
    console.warn('[posLearningEngine] Backfill skipped:', err?.message);
    return emptyResult;
  }
};

/**
 * Scores every other in-stock product Y not yet in the active cart using normalized co-occurrence lift:
 * affinity(Y | Cart) = Σ_{X ∈ Cart} (pairCount(X, Y) / Math.sqrt(Math.max(1, appearances(X)) * Math.max(1, appearances(Y))))
 */
export const getCoPurchaseRecommendations = ({
  cartProductIds,
  storeProducts,
  pairMap,
  limit = 4,
}: {
  cartProductIds: string[];
  storeProducts: Product[];
  pairMap: PairAffinityMap;
  limit?: number;
}): CoPurchaseRecommendation[] => {
  if (cartProductIds.length === 0 || pairMap.size === 0 || storeProducts.length === 0) {
    return [];
  }

  const cartSet = new Set(cartProductIds.filter(Boolean));
  if (cartSet.size === 0) return [];

  const productById = new Map<string, Product>();
  for (const p of storeProducts) {
    productById.set(p.id, p);
  }

  const candidateScores = new Map<string, { score: number; hits: number }>();

  cartSet.forEach((xId) => {
    const neighbors = pairMap.get(xId);
    if (!neighbors) return;

    const prodX = productById.get(xId);
    const appX = Math.max(1, Number(prodX?.bill_appearances) || 1);

    neighbors.forEach((pairCount, yId) => {
      if (pairCount <= 0 || cartSet.has(yId)) return;
      const prodY = productById.get(yId);
      if (!prodY || (Number(prodY.stock_qty) || 0) <= 0) return;

      const appY = Math.max(1, Number(prodY.bill_appearances) || 1);
      const liftContribution = pairCount / Math.sqrt(appX * appY);

      const cur = candidateScores.get(yId) || { score: 0, hits: 0 };
      cur.score += liftContribution;
      cur.hits += pairCount;
      candidateScores.set(yId, cur);
    });
  });

  if (candidateScores.size === 0) return [];

  const nowMs = Date.now();
  const ranked: CoPurchaseRecommendation[] = [];
  candidateScores.forEach(({ score, hits }, yId) => {
    if (score <= 0) return;
    const prod = productById.get(yId);
    if (!prod) return;
    ranked.push({
      product: prod,
      score,
      totalPairHits: hits,
    });
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return computeSmartVelocityScore(b.product, nowMs) - computeSmartVelocityScore(a.product, nowMs);
  });

  return ranked.slice(0, limit);
};

/**
 * Computes optimistic updated product rankings & pair affinity map right upon checkout
 * so the POS UI updates immediately without reloading.
 */
export const applyOptimisticCheckoutLearning = (
  products: Product[],
  pairMap: PairAffinityMap,
  billedItems: Array<{ product_id?: string | null; qty: number }>,
  nowIso: string
): {
  updatedProducts: Product[];
  updatedPairMap: PairAffinityMap;
} => {
  const billedQtyById = new Map<string, number>();
  for (const item of billedItems) {
    if (!item.product_id) continue;
    billedQtyById.set(item.product_id, (billedQtyById.get(item.product_id) || 0) + (Number(item.qty) || 0));
  }

  if (billedQtyById.size === 0) {
    return { updatedProducts: products, updatedPairMap: pairMap };
  }

  const updatedProducts = products.map((p) => {
    const soldQty = billedQtyById.get(p.id);
    if (!soldQty) return p;
    return {
      ...p,
      total_sold_qty: (Number(p.total_sold_qty) || 0) + soldQty,
      bill_appearances: (Number(p.bill_appearances) || 0) + 1,
      last_sold_at: nowIso,
    };
  });

  const updatedPairMap = clonePairAffinityMap(pairMap);
  const uniqueIds = Array.from(billedQtyById.keys()).sort();
  for (let i = 0; i < uniqueIds.length; i += 1) {
    for (let j = i + 1; j < uniqueIds.length; j += 1) {
      incrementPairInMap(updatedPairMap, uniqueIds[i], uniqueIds[j], 1);
    }
  }

  return { updatedProducts, updatedPairMap };
};

/**
 * Asynchronously persists per-bill sales velocity and unordered product pairs to Supabase
 * (`store_id` scoped) and updates local cache.
 */
export const persistCheckoutLearningToSupabase = async (
  storeId: string,
  billedItems: Array<{ product_id?: string | null; qty: number }>,
  productsBeforeBill: Product[],
  nowIso: string
): Promise<void> => {
  if (!storeId) return;

  const billedQtyById = new Map<string, number>();
  for (const item of billedItems) {
    if (!item.product_id) continue;
    billedQtyById.set(item.product_id, (billedQtyById.get(item.product_id) || 0) + (Number(item.qty) || 0));
  }
  if (billedQtyById.size === 0) return;

  const productLookup = new Map<string, Product>();
  for (const p of productsBeforeBill) {
    productLookup.set(p.id, p);
  }

  // 1. Update local cache immediately
  const cache = readLocalCache(storeId);
  billedQtyById.forEach((soldQty, prodId) => {
    const baseProd = productLookup.get(prodId);
    const prevApp = Math.max(cache.products[prodId]?.bill_appearances || 0, Number(baseProd?.bill_appearances) || 0);
    const prevQty = Math.max(cache.products[prodId]?.total_sold_qty || 0, Number(baseProd?.total_sold_qty) || 0);
    cache.products[prodId] = {
      total_sold_qty: prevQty + soldQty,
      bill_appearances: prevApp + 1,
      last_sold_at: nowIso,
    };
  });

  const uniqueIds = Array.from(billedQtyById.keys()).sort();
  const pairDeltas = new Map<string, { a: string; b: string; count: number; lastPairedAt: string }>();
  for (let i = 0; i < uniqueIds.length; i += 1) {
    for (let j = i + 1; j < uniqueIds.length; j += 1) {
      const [a, b, key] = makePairKey(uniqueIds[i], uniqueIds[j]);
      cache.pairs[key] = (cache.pairs[key] || 0) + 1;
      pairDeltas.set(key, { a, b, count: 1, lastPairedAt: nowIso });
    }
  }
  writeLocalCache(storeId, cache);

  // 2. Persist product sales counters to `public.products` scoped by store_id
  let productColumnsMissing = false;
  for (const [prodId, soldQty] of billedQtyById.entries()) {
    if (productColumnsMissing) break;
    const baseProd = productLookup.get(prodId);
    const nextQty = (Number(baseProd?.total_sold_qty) || 0) + soldQty;
    const nextApp = (Number(baseProd?.bill_appearances) || 0) + 1;

    const { error } = await supabase
      .from('products')
      .update({
        total_sold_qty: nextQty,
        bill_appearances: nextApp,
        last_sold_at: nowIso,
      })
      .eq('id', prodId)
      .eq('store_id', storeId);

    if (error && isSchemaMissingError(error)) {
      productColumnsMissing = true;
    }
  }

  // 3. Persist co-purchase pairs to `public.product_pair_affinity` scoped by store_id
  await persistPairsToSupabase(storeId, pairDeltas, 'increment');
};
