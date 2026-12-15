// Pure filtering / sorting logic. No DOM, no storage.

import { dealActiveAt, isOpenAt } from './time.js';

export const SORTS = {
  rating: 'Rating',
  distance: 'Distance',
  reviews: 'Most reviews',
  price: 'Price (low → high)',
  deal_price: 'Deal price (low → high)',
  name: 'Name (A–Z)',
  discover: 'Discover (shuffle)',
};

export function defaultFilters(today) {
  return {
    day: today, // 'mon'..'sun' | 'any'
    now: false,
    q: '',
    cuisines: new Set(),
    category: '',
    minRating: 0,
    maxDist: 0,
    prices: new Set(),
    applies: '', // '' | 'food' | 'drinks'
    hideChains: true,
    openNow: false,
    hasDeals: true,
    notVisited: false,
    list: 'all', // 'all' | 'want' | 'been' | 'hidden'
    sort: 'rating',
    seed: 1,
  };
}

/** Deals of `r` that are relevant to the current day + deal-level filters. */
export function visibleDeals(r, f) {
  let deals = f.day === 'any' ? r.deals : r._dealsByDay[f.day];
  if (f.category) deals = deals.filter((d) => d.category === f.category);
  if (f.applies) deals = deals.filter((d) => d.applies_to === 'both' || d.applies_to === f.applies);
  return deals;
}

export function filterRestaurants(restaurants, f, couple, now) {
  const q = f.q.trim().toLowerCase();
  const needDeals = f.hasDeals || !!f.category || !!f.applies;
  const out = [];
  for (const r of restaurants) {
    const entry = couple[r.id] || null;
    if (f.list === 'hidden') { if (!entry?.hidden) continue; }
    else if (entry?.hidden) continue;
    if (f.list === 'want' && entry?.status !== 'want') continue;
    if (f.list === 'been' && entry?.status !== 'been') continue;
    if (f.notVisited && entry?.status === 'been') continue;
    if (f.hideChains && r.is_chain) continue;
    if (q && !r._search.includes(q)) continue;
    if (f.cuisines.size && !f.cuisines.has(r.cuisine)) continue;
    if (f.minRating && r.rating < f.minRating) continue;
    if (f.maxDist && r.distance_miles > f.maxDist) continue;
    if (f.prices.size && !f.prices.has(r.price_level)) continue;
    if (f.openNow && isOpenAt(r._hours, now) !== true) continue;
    const deals = visibleDeals(r, f);
    if (needDeals && !deals.length) continue;
    out.push({ r, deals, entry });
  }
  return sortItems(out, f);
}

// Deterministic hash -> [0,1) so the shuffle is stable until the seed changes.
function hash01(str, seed) {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

const minPrice = (deals) => {
  const p = deals.map((d) => d.price).filter((x) => typeof x === 'number');
  return p.length ? Math.min(...p) : Infinity;
};

function sortItems(items, f) {
  const byRating = (a, b) => b.r.rating - a.r.rating || b.r.rating_count - a.r.rating_count;
  const cmp = {
    rating: byRating,
    distance: (a, b) => a.r.distance_miles - b.r.distance_miles,
    reviews: (a, b) => b.r.rating_count - a.r.rating_count,
    price: (a, b) => (a.r.price_level ?? 99) - (b.r.price_level ?? 99) || byRating(a, b),
    deal_price: (a, b) => minPrice(a.deals) - minPrice(b.deals) || byRating(a, b),
    name: (a, b) => a.r.name.localeCompare(b.r.name),
    discover: (a, b) => hash01(a.r.id, f.seed) - hash01(b.r.id, f.seed),
  }[f.sort] || byRating;
  return items.sort(cmp);
}

/** Surprise pick: unvisited, non-hidden items from the already-filtered list; wishlist items weigh 3x. */
export function surprisePick(items, exclude = []) {
  let pool = items.filter((i) => i.entry?.status !== 'been' && !i.entry?.hidden);
  const fresh = pool.filter((i) => !exclude.includes(i.r.id));
  if (fresh.length) pool = fresh;
  if (!pool.length) return null;
  const w = pool.map((i) => (i.entry?.status === 'want' ? 3 : 1));
  let x = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < pool.length; k++) if ((x -= w[k]) < 0) return pool[k];
  return pool[pool.length - 1];
}

export function activeNow(deal, now) {
  return dealActiveAt(deal, now);
}

/** Number of non-default filters (for the "Filters" badge + reset). */
export function activeFilterCount(f) {
  return (f.cuisines.size ? 1 : 0) + (f.category ? 1 : 0) + (f.minRating ? 1 : 0) + (f.maxDist ? 1 : 0) +
    (f.prices.size ? 1 : 0) + (f.applies ? 1 : 0);
}
