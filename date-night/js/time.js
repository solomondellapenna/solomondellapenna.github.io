// Time helpers. Everything is evaluated in America/Chicago (the couple's local time).

export const TZ = 'America/Chicago';
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const DAY_LABEL = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
export const DAY_FULL = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Current Chicago time -> { day:'tue', minutes:1170, date:'2026-12-15' }.
 *  Debug: add ?at=tue-19:30 to the page URL to pretend it's that moment. */
export function chicagoNow(override) {
  if (override) {
    const m = /^(mon|tue|wed|thu|fri|sat|sun)-(\d{1,2}):(\d{2})$/.exec(override);
    if (m) return { day: m[1], minutes: +m[2] * 60 + +m[3], date: '' };
  }
  const p = Object.fromEntries(fmt.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return {
    day: p.weekday.slice(0, 3).toLowerCase(),
    minutes: (+p.hour % 24) * 60 + +p.minute,
    date: `${p.year}-${p.month}-${p.day}`,
  };
}

export const prevDay = (d) => DAYS[(DAYS.indexOf(d) + 6) % 7];

const toMin = (hhmm) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);

/** "17:30" -> "5:30 PM" */
export function fmtTime(hhmm) {
  const h = +hhmm.slice(0, 2), m = hhmm.slice(3, 5);
  return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Deal window label. */
export function fmtWindow(start, end) {
  if (!start && !end) return 'All day';
  if (start && !end) return `${fmtTime(start)} – close`;
  if (!start && end) return `Until ${fmtTime(end)}`;
  const s = fmtTime(start), e = fmtTime(end);
  return s.slice(-2) === e.slice(-2) ? `${s.slice(0, -3)}–${e}` : `${s} – ${e}`;
}

/** Is a deal that runs on `day` active at (nowDay, minutes)? Handles past-midnight windows. */
export function dealActiveAt(deal, now) {
  if (!now.day) return false;
  const start = deal.start_time ? toMin(deal.start_time) : 0;
  const hasEnd = !!deal.end_time;
  const end = hasEnd ? toMin(deal.end_time) : 1440;
  const wraps = hasEnd && deal.start_time && end <= start;
  if (deal.days.includes(now.day)) {
    if (now.minutes >= start && (wraps || now.minutes < end)) return true;
  }
  if (wraps && deal.days.includes(prevDay(now.day)) && now.minutes < end) return true;
  return false;
}

/** "Mon–Fri", "Daily", "Tue · Thu" */
export function fmtDays(days) {
  const idx = DAYS.map((d) => days.includes(d));
  if (idx.every(Boolean)) return 'Daily';
  const runs = [];
  for (let i = 0; i < 7; i++) {
    if (!idx[i]) continue;
    let j = i;
    while (j + 1 < 7 && idx[j + 1]) j++;
    runs.push(j - i >= 2 ? `${DAY_LABEL[DAYS[i]]}–${DAY_LABEL[DAYS[j]]}` : DAYS.slice(i, j + 1).map((d) => DAY_LABEL[d]).join(' · '));
    i = j;
  }
  return runs.join(' · ');
}

// ---- Opening hours (Google's strings: "11:30 AM – 2:30 PM, 4:30 – 9:00 PM", "Closed", "Open 24 hours") ----

const clean = (s) => s.replace(/[   ]/g, ' ').replace(/\s+/g, ' ').trim();
export const cleanHours = clean;

function parseClock(s) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(s.trim());
  if (!m) return null;
  return { h: +m[1] % 12, m: +(m[2] || 0), ap: m[3] ? m[3].toUpperCase() : null };
}

/** one day string -> 'closed' | 'all' | [[startMin,endMin],...] (end may exceed 1440) | null (unknown) */
function parseDay(str) {
  const s = clean(str);
  if (/^closed$/i.test(s)) return 'closed';
  if (/^open 24/i.test(s)) return 'all';
  const ranges = [];
  for (const part of s.split(',')) {
    const [a, b] = part.split(/\s*[–-]\s*/);
    if (!a || !b) return null;
    const A = parseClock(a), B = parseClock(b);
    if (!A || !B || !B.ap) return null;
    const endH = B.h + (B.ap === 'PM' ? 12 : 0);
    const end = endH * 60 + B.m;
    let startH;
    if (A.ap) startH = A.h + (A.ap === 'PM' ? 12 : 0);
    else {
      // "4:30 – 9:00 PM": inherit the end's meridiem unless that puts start after end.
      startH = A.h + (B.ap === 'PM' ? 12 : 0);
      if (startH * 60 + A.m > end) startH = A.h + (B.ap === 'PM' ? 0 : 12);
    }
    const start = startH * 60 + A.m;
    ranges.push([start, end <= start ? end + 1440 : end]);
  }
  return ranges.length ? ranges : null;
}

export function parseHours(hours) {
  if (!hours) return null;
  const out = {};
  for (const d of DAYS) out[d] = hours[d] ? parseDay(hours[d]) : null;
  return out;
}

/** true / false / null (unknown) */
export function isOpenAt(parsed, now) {
  if (!parsed) return null;
  const today = parsed[now.day];
  if (today === 'all') return true;
  if (Array.isArray(today) && today.some(([s, e]) => now.minutes >= s && now.minutes < e)) return true;
  const yest = parsed[prevDay(now.day)];
  if (Array.isArray(yest) && yest.some(([, e]) => e > 1440 && now.minutes + 1440 < e)) return true;
  return today == null && yest == null ? null : false;
}
