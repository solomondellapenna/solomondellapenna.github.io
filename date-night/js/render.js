// HTML string builders. Pure functions: data in, markup out. Events are wired in main.js by data-action.

import { CATEGORIES, dealsStatusText } from './data.js';
import { DAYS, DAY_LABEL, DAY_FULL, fmtWindow, fmtDays, isOpenAt } from './time.js';
import { activeNow } from './filters.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '');
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const money = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const count = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));
const dollars = (lvl) => (lvl ? '$'.repeat(lvl) : '');
const CAT_HUE = {
  happy_hour: 28, food_special: 12, drink_special: 280, bogo: 340, kids_eat_free: 150, prix_fixe: 45,
  brunch_special: 60, late_night: 230, all_you_can_eat: 100, discount: 190, other: 0,
};
const SOURCE_KIND = {
  website: 'their website', menu: 'their menu', facebook: 'Facebook', instagram: 'Instagram',
  google_business: 'Google', third_party: 'third-party site', other: 'source',
};
const CONF_LABEL = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

export function renderTabs(f, today) {
  const tab = (key, label) => {
    const sel = f.day === key;
    return `<button role="tab" class="tab" id="tab-${key}" aria-selected="${sel}" tabindex="${sel ? 0 : -1}" data-action="day" data-day="${key}">` +
      `${label}${key === today ? '<span class="today-dot" title="Today" aria-label="(today)"></span>' : ''}</button>`;
  };
  return tab('any', 'Any day') + DAYS.map((d) => tab(d, DAY_LABEL[d])).join('');
}

export function renderCuisineChips(counts, selected) {
  return counts.map(([c, n]) =>
    `<button type="button" class="chip choice" aria-pressed="${selected.has(c)}" data-action="cuisine" data-cuisine="${esc(c)}">${esc(c)} <span class="n">${n}</span></button>`
  ).join('');
}

export function renderDeal(deal, { now, showDays = false, tight = false } = {}) {
  const live = activeNow(deal, now);
  const bits = [`<span class="win">${esc(fmtWindow(deal.start_time, deal.end_time))}</span>`];
  if (typeof deal.price === 'number') bits.push(`<span class="price">${money(deal.price)}</span>`);
  if (deal.discount) bits.push(`<span class="disc">${esc(deal.discount)}</span>`);
  bits.push(`<span class="applies">${{ food: 'Food', drinks: 'Drinks', both: 'Food & drinks' }[deal.applies_to]}</span>`);
  if (deal.bar_only) bits.push('<span class="note">Bar only</span>');
  if (deal.dine_in_only) bits.push('<span class="note">Dine-in</span>');
  if (showDays) bits.unshift(`<span class="days">${esc(fmtDays(deal.days))}</span>`);
  const s = deal.source;
  const quote = s.quote ? `“${s.quote}” — ` : '';
  return `<li class="deal${live ? ' is-now' : ''}">
    <div class="deal-top">
      <span class="chip cat" style="--h:${CAT_HUE[deal.category] ?? 0}">${esc(CATEGORIES[deal.category] || deal.category)}</span>
      <strong class="deal-title">${esc(deal.title)}</strong>${live ? '<span class="badge-now">Now</span>' : ''}
    </div>
    <div class="deal-meta">${bits.join('<span class="sep" aria-hidden="true">·</span>')}</div>
    ${deal.description && !tight ? `<p class="deal-desc">${esc(deal.description)}</p>` : ''}
    <div class="deal-src">
      <a href="${safeUrl(s.url)}" target="_blank" rel="noopener noreferrer" title="${esc(quote + 'retrieved ' + s.retrieved_at)}">Source: ${esc(SOURCE_KIND[s.kind] || 'source')} ↗</a>
      <span class="conf conf-${esc(deal.confidence)}">${CONF_LABEL[deal.confidence] || esc(deal.confidence)}</span>
    </div>
  </li>`;
}

function statusBadges(entry) {
  const out = [];
  if (entry?.status === 'want') out.push('<span class="tag want">♥ Want to try</span>');
  if (entry?.status === 'been') {
    const r = [entry.me && `Me ${entry.me}/5`, entry.her && `Her ${entry.her}/5`].filter(Boolean).join(' · ');
    out.push(`<span class="tag been">✓ Been${r ? ' · ' + r : ''}</span>`);
  }
  if (entry?.hidden) out.push('<span class="tag hid">Hidden</span>');
  return out.join('');
}

function metaLine(r, now) {
  const open = isOpenAt(r._hours, now);
  return [
    `<span class="rating" aria-label="Rated ${r.rating} out of 5, ${r.rating_count} reviews">★ ${r.rating.toFixed(1)} <span class="muted">(${count(r.rating_count)})</span></span>`,
    `<span>${esc(r.cuisine)}</span>`,
    r.price_level ? `<span aria-label="Price level ${r.price_level} of 4">${dollars(r.price_level)}</span>` : '',
    `<span>${r.distance_miles.toFixed(1)} mi</span>`,
    open === true ? '<span class="open">Open now</span>' : open === false ? '<span class="muted">Closed now</span>' : '',
    r.is_chain ? '<span class="muted">Chain</span>' : '',
  ].filter(Boolean).join('<span class="sep" aria-hidden="true">·</span>');
}

const NEVER = { day: '', minutes: -1 }; // matches no deal: used when "Now" highlighting is off

export function renderCard({ r, deals, entry }, { now, f }) {
  const hl = f.now ? now : NEVER;
  const want = entry?.status === 'want', been = entry?.status === 'been', hid = !!entry?.hidden;
  const dealsHtml = deals.length
    ? `<ul class="deals">${deals.map((d) => renderDeal(d, { now: hl, showDays: f.day === 'any' })).join('')}</ul>`
    : `<p class="no-deals">${esc(dealsStatusText(r))}${f.day !== 'any' && r.deals.length ? ` · none on ${DAY_FULL[f.day]}` : ''}</p>`;
  return `<article class="card${been ? ' is-been' : ''}" data-id="${esc(r.id)}">
    <button class="card-head" data-action="open" data-id="${esc(r.id)}" aria-label="Details for ${esc(r.name)}">
      <h2 class="card-name">${esc(r.name)}</h2>
      <div class="meta">${metaLine(r, now)}</div>
      ${entry && (want || been || hid) ? `<div class="tags">${statusBadges(entry)}</div>` : ''}
    </button>
    ${dealsHtml}
    <div class="card-actions">
      <button class="btn small${want ? ' on' : ''}" data-action="want" data-id="${esc(r.id)}" aria-pressed="${want}">${want ? '♥ Wishlisted' : '♡ Want to try'}</button>
      <button class="btn small${been ? ' on' : ''}" data-action="been" data-id="${esc(r.id)}" aria-pressed="${been}">${been ? '✓ Been' : 'Been there'}</button>
      <button class="btn small ghost" data-action="hide" data-id="${esc(r.id)}" aria-pressed="${hid}">${hid ? 'Unhide' : 'Hide'}</button>
    </div>
  </article>`;
}

// ---------- detail sheet ----------

export function renderCouplePanel(r, entry) {
  const want = entry?.status === 'want', been = entry?.status === 'been', hid = !!entry?.hidden;
  const hearts = (who, label) => {
    const val = entry?.[who] || 0;
    return `<div class="rate-row"><span class="rate-label" id="lbl-${who}">${label}</span>
      <div class="hearts" role="group" aria-labelledby="lbl-${who}">${[1, 2, 3, 4, 5].map((n) =>
        `<button type="button" class="heart${n <= val ? ' on' : ''}" data-action="rate" data-who="${who}" data-n="${n}" aria-pressed="${n === val}" aria-label="${n} ${n === 1 ? 'heart' : 'hearts'}">${n <= val ? '♥' : '♡'}</button>`).join('')}
      </div></div>`;
  };
  return `<div class="status-row">
      <button class="btn${want ? ' on' : ''}" data-action="want" data-id="${esc(r.id)}" aria-pressed="${want}">${want ? '♥ Wishlisted' : '♡ Want to try'}</button>
      <button class="btn${been ? ' on' : ''}" data-action="been" data-id="${esc(r.id)}" aria-pressed="${been}">${been ? '✓ Been there' : 'Been there'}</button>
      <button class="btn ghost" data-action="hide" data-id="${esc(r.id)}" aria-pressed="${hid}">${hid ? 'Unhide' : 'Hide'}</button>
    </div>
    ${been ? `<div class="been-panel">${hearts('me', 'Me')}${hearts('her', 'Her')}
      <label class="note-label" for="note">Note</label>
      <textarea id="note" maxlength="500" rows="2" placeholder="What did we think? What to order next time…" data-id="${esc(r.id)}">${esc(entry?.note || '')}</textarea></div>` : ''}`;
}

function hoursTable(r, now) {
  if (!r._hoursClean) return '<p class="muted">Hours not available.</p>';
  return `<table class="hours"><tbody>${DAYS.map((d) =>
    `<tr${d === now.day ? ' class="today" aria-current="date"' : ''}><th scope="row">${DAY_FULL[d]}</th><td>${esc(r._hoursClean[d] || '—')}</td></tr>`).join('')}</tbody></table>`;
}

function dealsByDay(r, now) {
  if (!r.deals.length) return '';
  return DAYS.filter((d) => r._dealsByDay[d].length).map((d) =>
    `<section class="day-group${d === now.day ? ' today' : ''}"><h4>${DAY_FULL[d]}${d === now.day ? ' <span class="muted">(today)</span>' : ''}</h4>
      <ul class="deals">${r._dealsByDay[d].map((x) => renderDeal(x, { now: d === now.day ? now : NEVER })).join('')}</ul></section>`).join('');
}

export function renderSheet(r, entry, now, { surprise = false } = {}) {
  const st = r.deals_status || { state: 'pending' };
  const dir = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(r.name + ' ' + r.address)}&destination_place_id=${encodeURIComponent(r.id)}`;
  const maps = r.maps_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.name + ' ' + r.address)}&query_place_id=${encodeURIComponent(r.id)}`;
  const phoneDigits = (r.phone || '').replace(/[^\d+]/g, '');
  const sources = (st.sources_checked || []).map((u) => `<a href="${safeUrl(u)}" target="_blank" rel="noopener noreferrer">${esc(host(u))}</a>`).join(', ');
  return `<header class="sheet-head">
      ${surprise ? '<p class="surprise-tag">🎲 How about…</p>' : ''}
      <div class="sheet-title"><h2 id="sheet-title">${esc(r.name)}</h2>
        <button class="icon-btn" data-action="close" aria-label="Close details">✕</button></div>
      <div class="meta">${metaLine(r, now)}</div>
      <p class="addr">${esc(r.address)}</p>
    </header>
    <div class="sheet-body">
      <div id="couple-panel" class="couple">${renderCouplePanel(r, entry)}</div>
      <div class="links">
        <a class="btn primary" href="${esc(dir)}" target="_blank" rel="noopener noreferrer">Directions</a>
        <a class="btn" href="${esc(maps)}" target="_blank" rel="noopener noreferrer">Google Maps</a>
        ${r.phone ? `<a class="btn" href="tel:${esc(phoneDigits)}">Call ${esc(r.phone)}</a>` : ''}
        ${safeUrl(r.website) ? `<a class="btn" href="${safeUrl(r.website)}" target="_blank" rel="noopener noreferrer">Website</a>` : ''}
        ${surprise ? '<button class="btn" data-action="surprise">🎲 Another</button>' : ''}
      </div>
      <h3>Deals</h3>
      ${dealsByDay(r, now)}
      <p class="status-line"><strong>${esc(dealsStatusText(r))}</strong>${st.last_checked ? ` · last checked ${esc(st.last_checked)}` : ''}
        <span class="muted">(${esc(st.state)})</span>${sources ? `<br>Sources checked: ${sources}` : ''}${st.notes ? `<br><span class="muted">${esc(st.notes)}</span>` : ''}</p>
      <h3>Hours</h3>
      ${hoursTable(r, now)}
      <p class="footnote">Deals come from scraped websites and social posts and may be outdated — verify before going.</p>
    </div>`;
}

export function renderFooter(data) {
  return `Deals data generated <strong>${esc(data.generated || 'unknown')}</strong>. Deals come from scraped restaurant websites and social posts and may be outdated or wrong — <strong>verify with the restaurant before going</strong>. Distances are from ${esc(data.home || 'home')}.`;
}
