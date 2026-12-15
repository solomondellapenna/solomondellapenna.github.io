// Wiring: state, events, rendering. Storage is only reached through store.js.

import { createStore } from './store.js';
import { loadData, cuisineCounts, CATEGORIES } from './data.js';
import { defaultFilters, filterRestaurants, surprisePick, activeFilterCount, SORTS } from './filters.js';
import { chicagoNow } from './time.js';
import { renderTabs, renderCuisineChips, renderCard, renderSheet, renderCouplePanel, renderFooter, esc } from './render.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const params = new URLSearchParams(location.search);
const SAMPLE = params.get('sample') === '1';
const getNow = () => chicagoNow(params.get('at'));
const PAGE = 40;

const store = createStore({ namespace: SAMPLE ? 'sample' : 'default' });
let data = { restaurants: [] };
let byId = new Map();
let couple = {};
let now = getNow();
let f = defaultFilters(now.day);
let shown = PAGE;
let sheetId = null;
let sheetSurprise = false;
const seen = [];

// ---------- rendering ----------

function currentItems() {
  return filterRestaurants(data.restaurants, f, couple, now);
}

function renderList() {
  const items = currentItems();
  const list = $('#list');
  list.innerHTML = items.slice(0, shown).map((it) => renderCard(it, { now, f })).join('');
  $('#more').hidden = items.length <= shown;
  $('#more').textContent = `Show more (${items.length - shown} left)`;
  const dayTxt = f.day === 'any' ? 'any day' : { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }[f.day];
  $('#summary').textContent = items.length
    ? `${items.length} ${items.length === 1 ? 'place' : 'places'}${f.hasDeals ? ` with deals · ${dayTxt}` : ''}`
    : '';
  if (!items.length) {
    list.innerHTML = `<div class="empty"><p><strong>Nothing matches.</strong></p>
      <p class="muted">${data.restaurants.some((r) => r.deals.length) ? 'Try another day or loosen a filter.' : 'No deals have been collected yet — turn off “Has deals” to browse every restaurant.'}</p>
      ${f.hasDeals ? '<button class="btn" data-action="all-restaurants">Browse all restaurants</button>' : ''}</div>`;
  }
  const counts = { want: 0, been: 0, hidden: 0 };
  for (const e of Object.values(couple)) {
    if (e.status === 'want') counts.want++;
    if (e.status === 'been') counts.been++;
    if (e.hidden) counts.hidden++;
  }
  $$('[data-count]').forEach((el) => { el.textContent = counts[el.dataset.count] || ''; });
}

function syncControls() {
  $('#tabs').innerHTML = renderTabs(f, now.day);
  $$('[data-toggle]').forEach((b) => b.setAttribute('aria-pressed', String(!!f[b.dataset.toggle])));
  $$('[data-list]').forEach((b) => b.setAttribute('aria-pressed', String(f.list === b.dataset.list)));
  $$('[data-price]').forEach((b) => b.setAttribute('aria-pressed', String(f.prices.has(+b.dataset.price))));
  $$('[data-applies]').forEach((b) => b.setAttribute('aria-pressed', String(f.applies === b.dataset.applies)));
  $('#sort').value = f.sort;
  $('#reroll').hidden = f.sort !== 'discover';
  $('#category').value = f.category;
  $('#minRating').value = String(f.minRating);
  $('#maxDist').value = String(f.maxDist);
  $('#q').value = f.q;
  $('#cuisine-chips').innerHTML = renderCuisineChips(cuisineCounts(data.restaurants), f.cuisines);
  const n = activeFilterCount(f);
  $('#filters-count').textContent = n ? `(${n})` : '';
  $('#cuisine-count').textContent = f.cuisines.size ? `(${f.cuisines.size})` : '';
  const active = $('#tabs [aria-selected="true"]');
  active?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

function refresh({ resetPage = true } = {}) {
  if (resetPage) shown = PAGE;
  syncControls();
  renderList();
}

// ---------- detail sheet ----------

function openSheet(id, { surprise = false } = {}) {
  const r = byId.get(id);
  if (!r) return;
  sheetId = id;
  sheetSurprise = surprise;
  const dlg = $('#sheet');
  dlg.innerHTML = renderSheet(r, couple[id], now, { surprise });
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  $('.sheet-body', dlg)?.scrollTo?.(0, 0);
}

function refreshSheetPanel() {
  if (!sheetId || !$('#sheet').open) return;
  const panel = $('#couple-panel');
  if (!panel || document.activeElement?.id === 'note') return; // don't steal focus while typing
  panel.innerHTML = renderCouplePanel(byId.get(sheetId), couple[sheetId]);
}

// ---------- couple state ----------

function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `${esc(msg)}${undo ? ' <button class="link" type="button" id="undo">Undo</button>' : ''}`;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, 5000);
  if (undo) $('#undo').onclick = () => { undo(); t.hidden = true; };
}

async function act(action, id, ds = {}) {
  const e = couple[id] || {};
  const r = byId.get(id);
  if (action === 'want') {
    await store.set(id, { status: e.status === 'want' ? null : 'want' });
  } else if (action === 'been') {
    await store.set(id, { status: e.status === 'been' ? null : 'been' });
  } else if (action === 'hide') {
    const was = !!e.hidden;
    await store.set(id, { hidden: !was });
    if (!was) toast(`Hid ${r.name}`, () => store.set(id, { hidden: false }));
  } else if (action === 'rate') {
    const n = +ds.n;
    await store.set(id, { status: 'been', [ds.who]: e[ds.who] === n ? null : n });
  }
}

// ---------- events ----------

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action],[data-toggle],[data-list],[data-price],[data-applies]');
  if (ev.target === $('#sheet')) return $('#sheet').close(); // backdrop
  if (!el) return;
  const { action, id, toggle, list, price, applies } = el.dataset;

  if (toggle) {
    f[toggle] = !f[toggle];
    if (toggle === 'now' && f.now) f.day = now.day;
    return refresh();
  }
  if (list) { f.list = list; return refresh(); }
  if (price) {
    const p = +price;
    f.prices.has(p) ? f.prices.delete(p) : f.prices.add(p);
    return refresh();
  }
  if (applies !== undefined && el.closest('#applies')) { f.applies = applies; return refresh(); }

  switch (action) {
    case 'day':
      f.day = el.dataset.day;
      if (f.day !== now.day) f.now = false;
      return refresh();
    case 'cuisine': {
      const c = el.dataset.cuisine;
      f.cuisines.has(c) ? f.cuisines.delete(c) : f.cuisines.add(c);
      return refresh();
    }
    case 'open': return openSheet(id);
    case 'close': return $('#sheet').close();
    case 'want': case 'been': case 'hide': return act(action, id);
    case 'rate': return act('rate', sheetId, el.dataset);
    case 'surprise': return surprise();
    case 'all-restaurants': f.hasDeals = false; return refresh();
  }
});

$('#tabs').addEventListener('keydown', (ev) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) return;
  const tabs = $$('[role=tab]', $('#tabs'));
  let i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  i = ev.key === 'Home' ? 0 : ev.key === 'End' ? tabs.length - 1 : (i + (ev.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  ev.preventDefault();
  tabs[i].click();
  $('#tabs [aria-selected="true"]').focus();
});

let qTimer;
$('#q').addEventListener('input', (ev) => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { f.q = ev.target.value; shown = PAGE; renderList(); }, 150);
});

$('#sort').addEventListener('change', (ev) => { f.sort = ev.target.value; refresh(); });
$('#reroll').addEventListener('click', () => { f.seed = (Math.random() * 1e9) | 0; refresh(); });
$('#category').addEventListener('change', (ev) => { f.category = ev.target.value; refresh(); });
$('#minRating').addEventListener('change', (ev) => { f.minRating = +ev.target.value; refresh(); });
$('#maxDist').addEventListener('change', (ev) => { f.maxDist = +ev.target.value; refresh(); });
$('#more').addEventListener('click', () => { shown += PAGE; renderList(); });
$('#surprise').addEventListener('click', () => { seen.length = 0; surprise(); });
$('#reset').addEventListener('click', () => {
  const keep = { day: f.day, sort: f.sort, seed: f.seed };
  f = { ...defaultFilters(now.day), ...keep };
  refresh();
});
$('#filters-toggle').addEventListener('click', (ev) => {
  const open = ev.currentTarget.getAttribute('aria-expanded') !== 'true';
  ev.currentTarget.setAttribute('aria-expanded', String(open));
  $('#filters-panel').hidden = !open;
});

// notes: save on blur / after a pause, without re-rendering the panel (keeps focus)
let noteTimer;
document.addEventListener('input', (ev) => {
  if (ev.target.id !== 'note') return;
  clearTimeout(noteTimer);
  const { id } = ev.target.dataset, v = ev.target.value;
  noteTimer = setTimeout(() => store.set(id, { note: v }), 600);
});
document.addEventListener('change', (ev) => {
  if (ev.target.id === 'note') { clearTimeout(noteTimer); store.set(ev.target.dataset.id, { note: ev.target.value }); }
});

$('#sheet').addEventListener('close', () => { sheetId = null; });

function surprise() {
  const pick = surprisePick(currentItems(), seen);
  if (!pick) return toast('Nothing to pick — loosen the filters or turn off “Not visited”.');
  seen.push(pick.r.id);
  openSheet(pick.r.id, { surprise: true });
}

// ---------- boot ----------

async function boot() {
  $('#sort').innerHTML = Object.entries(SORTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('#category').innerHTML = '<option value="">Any</option>' + Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('#sample-banner').hidden = !SAMPLE;
  try {
    data = await loadData({ sample: SAMPLE });
  } catch (err) {
    console.error(err);
    const el = $('#error');
    el.textContent = `Couldn't load data: ${err.message}`;
    el.hidden = false;
    syncControls();
    return;
  }
  byId = new Map(data.restaurants.map((r) => [r.id, r]));
  couple = await store.getAll();
  store.subscribe((all) => {
    couple = all;
    renderList();
    refreshSheetPanel();
  });
  // No deals scraped yet? Don't greet with an empty screen.
  if (!data.restaurants.some((r) => r.deals.length)) f.hasDeals = false;
  $('#footnote').innerHTML = renderFooter(data) + (SAMPLE ? ' <strong>(Sample data.)</strong>' : '');
  refresh();
}

// Keep "Now"/"Open now" and the today marker fresh.
setInterval(() => {
  const next = getNow();
  const dayChanged = next.day !== now.day;
  const minuteChanged = next.minutes !== now.minutes;
  now = next;
  if (!$('#sheet').open && (dayChanged || (minuteChanged && (f.now || f.openNow)))) refresh({ resetPage: false });
}, 30000);

boot();
