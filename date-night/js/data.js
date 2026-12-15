// Loading + normalising restaurant data. Derived fields are prefixed with "_".

import { DAYS, parseHours, cleanHours } from './time.js';

export const CATEGORIES = {
  happy_hour: 'Happy hour',
  food_special: 'Food special',
  drink_special: 'Drink special',
  bogo: 'BOGO',
  kids_eat_free: 'Kids eat free',
  prix_fixe: 'Prix fixe',
  brunch_special: 'Brunch',
  late_night: 'Late night',
  all_you_can_eat: 'All you can eat',
  discount: 'Discount',
  other: 'Other',
};

export async function loadData({ sample = false } = {}) {
  const url = sample ? 'data/sample-deals.json' : 'data/restaurants.json';
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${url} (HTTP ${res.status}). Run scripts/sync_app_data.sh first.`);
  const raw = await res.json();
  const restaurants = (raw.restaurants || []).map(normalise);
  return { home: raw.home, generated: raw.generated, restaurants, sample };
}

function normalise(r) {
  const deals = (r.deals || []).map((d) => ({ ...d, applies_to: d.applies_to || 'both' }));
  const hoursClean = r.hours ? Object.fromEntries(Object.entries(r.hours).map(([k, v]) => [k, cleanHours(v)])) : null;
  const byDay = Object.fromEntries(DAYS.map((d) => [d, deals.filter((x) => x.days.includes(d))]));
  return {
    ...r,
    deals,
    _hoursClean: hoursClean,
    _hours: parseHours(r.hours),
    _dealsByDay: byDay,
    _search: [r.name, r.cuisine, ...(r.tags || []), r.neighborhood || ''].join(' ').toLowerCase(),
  };
}

/** Cuisine -> count, most common first. */
export function cuisineCounts(restaurants) {
  const m = new Map();
  for (const r of restaurants) m.set(r.cuisine, (m.get(r.cuisine) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function dealsStatusText(r) {
  const st = r.deals_status || { state: 'pending' };
  switch (st.state) {
    case 'found': return 'Deals found';
    case 'none_found': return 'No deals found';
    case 'no_sources': return 'No deal sources found';
    case 'failed': return 'Deal check failed';
    default: return 'Deals not checked yet';
  }
}
