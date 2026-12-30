import { query } from '../../db.js';
import { withDelivery } from './delivery.js';

// ─── Conditional promo engine (layer 2) ─────────────────────────────
// Applies a promo to a basket line only when the line's quantity meets the
// promo's min_qty. Club-only promos are tracked separately so the UI can
// toggle them. discounted_price semantics vary between chains (bundle total
// vs per-unit), so both readings are tried behind sanity guards and the
// cheaper valid one wins; promos that fit neither reading are ignored.
interface PromoRow { product_id: number; store_id: number; min_qty: any; club: boolean; discounted_price: any; }

async function fetchPromoIndex(pids: number[], storeIds?: number[]) {
  const params: any[] = [pids];
  let storeFilter = '';
  if (storeIds) { params.push(storeIds); storeFilter = 'AND pr.store_id = ANY($2)'; }
  const { rows } = await query(
    `SELECT pi.product_id, pr.store_id, pr.min_qty, pr.is_club_only as club, pr.discounted_price
     FROM promotion pr
     JOIN promotion_item pi ON pi.promotion_id = pr.id
     WHERE pi.product_id = ANY($1) ${storeFilter}
       AND pr.end_date > NOW() AND pr.discounted_price > 0`,
    params
  );
  const idx = new Map<string, PromoRow[]>();
  for (const r of rows as PromoRow[]) {
    const k = r.store_id + ':' + r.product_id;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k)!.push(r);
  }
  return idx;
}

// effective cost of q units at regular unit price p under this promo, or null
function promoLineCost(promo: PromoRow, p: number, q: number): number | null {
  const minQ = Math.max(1, Math.round(parseFloat(promo.min_qty) || 1));
  if (q < minQ) return null;
  const dp = +promo.discounted_price;
  if (!(dp > 0) || !(p > 0)) return null;
  const sane = (unit: number) => unit < p * 0.995 && unit > p * 0.2;
  if (minQ === 1) return sane(dp) ? dp * q : null;
  const candidates: number[] = [];
  if (sane(dp / minQ)) { // bundle total: "3 ב-30"
    const bundles = Math.floor(q / minQ);
    candidates.push(bundles * dp + (q - bundles * minQ) * p);
  }
  if (sane(dp)) candidates.push(dp * q); // per-unit price above a qty threshold
  return candidates.length ? Math.min(...candidates) : null;
}

// totals with promos applied: without club promos, and including them
function promoTotals(items: any[], storeId: number, prices: Map<number, number>, idx: Map<string, PromoRow[]>) {
  let effNoClub = 0, effClub = 0, any = false;
  for (const it of items) {
    const p = prices.get(it.productId);
    if (p === undefined) continue;
    const reg = p * it.qty;
    let bestNoClub = reg, bestClub = reg;
    for (const pr of idx.get(storeId + ':' + it.productId) ?? []) {
      const eff = promoLineCost(pr, p, it.qty);
      if (eff == null || eff >= reg) continue;
      any = true;
      if (!pr.club) bestNoClub = Math.min(bestNoClub, eff);
      bestClub = Math.min(bestClub, eff);
    }
    effNoClub += bestNoClub; effClub += bestClub;
  }
  if (!any) return {};
  return { promoTotal: +effNoClub.toFixed(2), promoClubTotal: +effClub.toFixed(2) };
}

export async function listRoutes(app) {
  app.post('/list', async (req) => {
    const { items, topN = 5, lat, lng, radiusKm } = req.body;
    if (!items || !items.length) return { bestStoreCandidates: [] };
    const pids = items.map(i => i.productId);
    let sql, params;
    if (lat && lng) {
      const radDeg = (radiusKm || 10) / 111;
      // online stores (national delivery) are inside every radius
      sql = `SELECT sp.store_id, sp.product_id, sp.price, sp.is_promo, sp.promo_price,
             s.name as store_name, s.city, rc.name as chain_name,
             s.subchain_name, COALESCE(s.is_online, false) as is_online,
             ((s.lat - $2) * (s.lat - $2) + (s.lng - $3) * (s.lng - $3)) as dist
             FROM store_price sp
             JOIN store s ON s.id = sp.store_id
             JOIN retailer_chain rc ON rc.id = s.chain_id
             WHERE sp.product_id = ANY($1)
             AND ((s.lat IS NOT NULL
                   AND s.lat BETWEEN $2 - $4 AND $2 + $4
                   AND s.lng BETWEEN $3 - $4 AND $3 + $4)
                  OR (COALESCE(s.is_online, false)
                      AND s.name NOT ILIKE '%אילת%'
                      AND COALESCE(s.city,'') NOT ILIKE '%אילת%'))`;
      params = [pids, parseFloat(lat), parseFloat(lng), radDeg];
    } else {
      sql = `SELECT sp.store_id, sp.product_id, sp.price, sp.promo_price,
             s.name as store_name, s.city, rc.name as chain_name,
             s.subchain_name, COALESCE(s.is_online, false) as is_online
             FROM store_price sp
             JOIN store s ON s.id = sp.store_id
             JOIN retailer_chain rc ON rc.id = s.chain_id
             WHERE sp.product_id = ANY($1)`;
      params = [pids];
    }
    const { rows } = await query(sql, params);
    const promoIdx = await fetchPromoIndex(pids);
    const sm = new Map();
    for (const r of rows) {
      if (!sm.has(r.store_id)) sm.set(r.store_id, { storeName: r.store_name, chainName: r.chain_name, subchainName: r.subchain_name || null, city: r.city, dist: r.dist, isOnline: !!r.is_online, prices: new Map(), promos: new Map() });
      const st = sm.get(r.store_id);
      const cur = st.prices.get(r.product_id);
      if (!cur || +r.price < cur) st.prices.set(r.product_id, +r.price);
      if (r.promo_price != null && +r.promo_price > 0) {
        const curP = st.promos.get(r.product_id);
        if (!curP || +r.promo_price < curP) st.promos.set(r.product_id, +r.promo_price);
      }
    }
    const cands = [];
    for (const [sid, s] of sm) {
      let total = 0; const bd = []; let miss = 0; let promoSavings = 0;
      for (const it of items) {
        const p = s.prices.get(it.productId);
        if (p !== undefined) {
          total += p * it.qty; bd.push({ productId: it.productId, price: p, qty: it.qty, subtotal: +(p * it.qty).toFixed(2) });
          // totals stay on regular prices; promo upside is reported separately
          // because promos may carry conditions (min qty / club membership)
          const pp = s.promos.get(it.productId);
          if (pp !== undefined && pp < p) promoSavings += (p - pp) * it.qty;
        }
        else miss++;
      }
      cands.push({ storeId: sid, storeName: s.storeName, chainName: s.chainName, subchainName: s.subchainName, city: s.city, dist: s.dist, isOnline: s.isOnline || undefined, total: +total.toFixed(2), availableCount: bd.length, missingCount: miss, promoSavings: +promoSavings.toFixed(2), ...promoTotals(items, sid, s.prices, promoIdx), breakdown: bd });
    }
    // a chain's online operation may appear as many regional warehouse
    // "stores" in the files (שוק העיר has 8); to the shopper it is ONE
    // delivery option — keep only the best online store per chain
    const bestOnline = new Map();
    for (const c of cands) {
      if (!c.isOnline) continue;
      const b = bestOnline.get(c.chainName);
      if (!b || c.missingCount < b.missingCount ||
          (c.missingCount === b.missingCount && c.total < b.total)) bestOnline.set(c.chainName, c);
    }
    let deduped = cands.filter(c => !c.isOnline || bestOnline.get(c.chainName) === c)
      // online rows carry delivery terms, and compete on what you'd actually
      // pay: products + delivery (fee waived above the free threshold)
      .map(c => c.isOnline ? withDelivery(c, c.chainName) : c);
    const eff = (c: any) => (c.isOnline && c.totalWithDelivery != null) ? c.totalWithDelivery : c.total;
    deduped.sort((a, b) => a.missingCount !== b.missingCount ? a.missingCount - b.missingCount : eff(a) - eff(b));
    // four רמי לוי branches at the same total tell the shopper nothing —
    // collapse identical (chain, total, missing) physical rows to the nearest
    const rowKey = (c: any) => `${c.chainName}|${c.total}|${c.missingCount}`;
    const nearestByKey = new Map<string, any>();
    for (const c of deduped) {
      if (c.isOnline) continue;
      const k = rowKey(c);
      const b = nearestByKey.get(k);
      if (!b || (c.dist ?? Infinity) < (b.dist ?? Infinity)) nearestByKey.set(k, c);
    }
    deduped = deduped.filter((c: any) => c.isOnline || nearestByKey.get(rowKey(c)) === c);
    // delivery fees push online rows below the cut in nearby mode — the one
    // combined board must still show the delivery option, so guarantee the
    // best few online rows a seat after the physical results
    const sliced = deduped.slice(0, topN);
    if (!sliced.some((c: any) => c.isOnline)) {
      sliced.push(...deduped.filter((c: any) => c.isOnline).slice(0, 3));
    }
    return { bestStoreCandidates: sliced, totalStoresSearched: sm.size };
  });
}

// --- Shared Lists ---
import crypto from 'crypto';
export async function sharedListRoutes(app: any) {

  // NEW: השוואת סל לפי רשת - סניף אחד לכל רשת
  app.post('/list/by-chain', async (req: any) => {
    const { items } = req.body;
    if (!items || !items.length) return { chains: [] };
    const pids = items.map((i: any) => i.productId);

    // physical branches (ex-Eilat, whose VAT-free prices skew national
    // comparisons) PLUS flagged online stores — the user's direction is one
    // combined board: branch prices and online prices side by side, labeled
    const { rows } = await query(`
      SELECT sp.store_id, sp.product_id, sp.price, sp.promo_price,
             s.name as store_name, s.city, rc.name as chain_name,
             s.subchain_name, COALESCE(s.is_online, false) as is_online
      FROM store_price sp
      JOIN store s ON s.id = sp.store_id
      JOIN retailer_chain rc ON rc.id = s.chain_id
      WHERE sp.product_id = ANY($1)
        AND ((COALESCE(s.is_online, false)
              AND s.name NOT ILIKE '%אילת%' AND COALESCE(s.city,'') NOT ILIKE '%אילת%')
             OR (s.lat IS NOT NULL AND s.city NOT ILIKE '%אילת%'))
    `, [pids]);
    const promoIdxBC = await fetchPromoIndex(pids);

    // Group by chain -> store -> products. A chain's online operation
    // competes as its own row ("שופרסל אונליין" next to "שופרסל"), so the
    // shopper sees the delivery option and the branch option separately.
    const chainMap = new Map<string, Map<number, any>>();
    for (const r of rows) {
      const groupName = r.is_online && !/אונליין|online/i.test(r.chain_name)
        ? `${r.chain_name} אונליין` : r.chain_name;
      if (!chainMap.has(groupName)) chainMap.set(groupName, new Map());
      const storeMap = chainMap.get(groupName)!;
      if (!storeMap.has(r.store_id)) storeMap.set(r.store_id, {
        storeId: r.store_id, storeName: r.store_name, city: r.city,
        subchainName: r.subchain_name || null, isOnline: !!r.is_online,
        prices: new Map(), promos: new Map()
      });
      const st = storeMap.get(r.store_id)!;
      const cur = st.prices.get(r.product_id);
      if (!cur || +r.price < cur) st.prices.set(r.product_id, +r.price);
      if (r.promo_price != null && +r.promo_price > 0) {
        const curP = st.promos.get(r.product_id);
        if (!curP || +r.promo_price < curP) st.promos.set(r.product_id, +r.promo_price);
      }
    }

    // For each chain, find the best store (most products, then cheapest)
    const results = [];
    for (const [chainName, storeMap] of chainMap) {
      let bestStore: any = null;
      let bestTotal = Infinity;
      let bestAvailable = 0;

      for (const [, store] of storeMap) {
        let total = 0; let available = 0; const bd = []; let promoSavings = 0;
        for (const it of items) {
          const p = store.prices.get(it.productId);
          if (p !== undefined) {
            total += p * it.qty; available++; bd.push({ productId: it.productId, price: p, qty: it.qty, subtotal: +(p * it.qty).toFixed(2) });
            const pp = store.promos.get(it.productId);
            if (pp !== undefined && pp < p) promoSavings += (p - pp) * it.qty;
          }
        }
        if (available > bestAvailable || (available === bestAvailable && total < bestTotal)) {
          bestAvailable = available;
          bestTotal = total;
          bestStore = { ...store, total: +total.toFixed(2), availableCount: available, missingCount: items.length - available, promoSavings: +promoSavings.toFixed(2), ...promoTotals(items, store.storeId, store.prices, promoIdxBC), breakdown: bd };
        }
      }
      if (bestStore) {
        const row = { chainName, ...bestStore };
        results.push(row.isOnline ? withDelivery(row, chainName) : row);
      }
    }

    const effBC = (c: any) => (c.isOnline && c.totalWithDelivery != null) ? c.totalWithDelivery : c.total;
    results.sort((a: any, b: any) => a.missingCount !== b.missingCount ? a.missingCount - b.missingCount : effBC(a) - effBC(b));
    return { chains: results };
  });

  app.post('/shared-list', async (req: any) => {
    const { items } = req.body;
    if (!items || !Array.isArray(items)) return { error: 'items required' };
    const id = crypto.randomBytes(4).toString('hex');
    await query('INSERT INTO shared_list (id, items) VALUES ($1, $2)', [id, JSON.stringify(items)]);
    return { id, items };
  });
  app.get('/shared-list/:id', async (req: any) => {
    const { id } = req.params;
    const result = await query('SELECT items, created_at, updated_at FROM shared_list WHERE id=$1', [id]);
    if (!result.rows[0]) return { error: 'Not found' };
    return { id, items: result.rows[0].items, createdAt: result.rows[0].created_at, updatedAt: result.rows[0].updated_at };
  });
  app.put('/shared-list/:id', async (req: any) => {
    const { id } = req.params;
    const { items } = req.body;
    if (!items || !Array.isArray(items)) return { error: 'items required' };
    const result = await query('UPDATE shared_list SET items=$1, updated_at=NOW() WHERE id=$2 RETURNING items, updated_at', [JSON.stringify(items), id]);
    if (!result.rows[0]) return { error: 'Not found' };
    return { id, items: result.rows[0].items, updatedAt: result.rows[0].updated_at };
  });
}

// --- Online Stores Compare ---
const ONLINE_STORE_IDS = [
  2422651, 2422654, 2423255, 2426049, 2426048, 2422713,
  2425873, 2425876, 2425736, 2426297, 2426296, 2426300,
  2426298, 2426299, 2426302, 2426301, 2426363,
];

export async function onlineListRoutes(app: any) {
  app.post('/online-compare', async (req: any) => {
    const { items, topN = 10 } = req.body;
    if (!items || !items.length) return { bestStoreCandidates: [] };
    const pids = items.map((i: any) => i.productId);
    const { rows } = await query(
      `SELECT sp.store_id, sp.product_id, sp.price, sp.is_promo, sp.promo_price,
              s.name as store_name, s.city, rc.name as chain_name
       FROM store_price sp
       JOIN store s ON s.id = sp.store_id
       JOIN retailer_chain rc ON rc.id = s.chain_id
       WHERE sp.product_id = ANY($1) AND sp.store_id = ANY($2)`,
      [pids, ONLINE_STORE_IDS]
    );
    const promoIdxOC = await fetchPromoIndex(pids, ONLINE_STORE_IDS);
    const sm = new Map();
    for (const r of rows) {
      if (!sm.has(r.store_id)) sm.set(r.store_id, { storeName: r.store_name, chainName: r.chain_name, city: r.city, prices: new Map(), promos: new Map() });
      const st = sm.get(r.store_id);
      const cur = st.prices.get(r.product_id);
      if (!cur || +r.price < cur) st.prices.set(r.product_id, +r.price);
      if (r.promo_price != null && +r.promo_price > 0) {
        const curP = st.promos.get(r.product_id);
        if (!curP || +r.promo_price < curP) st.promos.set(r.product_id, +r.promo_price);
      }
    }
    const cands = [];
    for (const [sid, s] of sm) {
      let total = 0; const bd = []; let miss = 0; let promoSavings = 0;
      for (const it of items) {
        const p = s.prices.get(it.productId);
        if (p !== undefined) {
          total += p * it.qty; bd.push({ productId: it.productId, price: p, qty: it.qty, subtotal: +(p * it.qty).toFixed(2) });
          const pp = s.promos.get(it.productId);
          if (pp !== undefined && pp < p) promoSavings += (p - pp) * it.qty;
        }
        else miss++;
      }
      cands.push({ storeId: sid, storeName: s.storeName, chainName: s.chainName, city: s.city, total: +total.toFixed(2), availableCount: bd.length, missingCount: miss, promoSavings: +promoSavings.toFixed(2), ...promoTotals(items, sid, s.prices, promoIdxOC), breakdown: bd });
    }
    cands.sort((a, b) => a.missingCount !== b.missingCount ? a.missingCount - b.missingCount : a.total - b.total);
    return { bestStoreCandidates: cands.slice(0, topN), totalStoresSearched: sm.size };
  });
}
