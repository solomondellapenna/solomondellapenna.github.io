// Per-couple state persistence. The ONLY module that knows where state lives.
//
// Interface (all a storage backend must provide):
//   getAll()              -> Promise<{ [placeId]: Entry }>
//   set(placeId, patch)   -> Promise<Entry|null>   merge patch; empty entry deletes the key
//   subscribe(cb)         -> unsubscribe fn;  cb(allEntries) fires after any change (local or remote)
//
// Entry: { status: 'want'|'been'|null, hidden: bool, me: 1-5|null, her: 1-5|null, note: string, updated: ISO string }
//
// To wire a remote adapter later, implement the same three methods and return it from createStore().

const EMPTY = { status: null, hidden: false, me: null, her: null, note: '' };

function isEmpty(e) {
  return !e.status && !e.hidden && !e.me && !e.her && !e.note;
}

function clean(e) {
  const rating = (n) => (Number.isInteger(n) && n >= 1 && n <= 5 ? n : null);
  return {
    status: e.status === 'want' || e.status === 'been' ? e.status : null,
    hidden: !!e.hidden,
    me: rating(e.me),
    her: rating(e.her),
    note: typeof e.note === 'string' ? e.note.slice(0, 500) : '',
    updated: e.updated || new Date().toISOString(),
  };
}

export function createLocalStore({ namespace = 'default' } = {}) {
  const KEY = `restaurant-deals:couple:v1:${namespace}`;
  const listeners = new Set();

  function read() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {
      return {};
    }
  }
  function write(all) {
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch (err) {
      console.warn('store: could not persist', err);
    }
  }
  const notify = () => {
    const all = read();
    listeners.forEach((cb) => cb(all));
  };

  // Changes made in another tab.
  window.addEventListener('storage', (ev) => {
    if (ev.key === KEY) notify();
  });

  return {
    async getAll() {
      return read();
    },
    async set(placeId, patch) {
      const all = read();
      const next = clean({ ...EMPTY, ...(all[placeId] || {}), ...patch, updated: new Date().toISOString() });
      if (isEmpty(next)) delete all[placeId];
      else all[placeId] = next;
      write(all);
      notify();
      return all[placeId] || null;
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

// Shared backend: the artifact `db` capability (one doc per restaurant at couple/<placeId>).
// Both of you open the same page, so marks sync live. Falls back to localStorage when db is
// unavailable (e.g. opened from a plain static server).
function createRemoteStore(local) {
  const listeners = new Set();
  let cache = {};
  let col = null;
  let ready = null;

  function init() {
    if (ready) return ready;
    ready = (async () => {
      const claude = window.claude;
      const db = claude && claude.use ? await claude.use('db').catch(() => null) : null;
      if (!db) return false;
      col = db.collection('couple');
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 10000);
        col.onSnapshot(
          (snap) => {
            const next = {};
            snap.docs.forEach((d) => { if (d.exists) next[d.id] = clean({ ...EMPTY, ...d.data() }); });
            cache = next;
            clearTimeout(timer);
            listeners.forEach((cb) => cb(cache));
            resolve();
          },
          () => { clearTimeout(timer); resolve(); }
        );
      });
      return true;
    })();
    return ready;
  }

  return {
    async getAll() {
      if (!(await init())) return local.getAll();
      return cache;
    },
    async set(placeId, patch) {
      if (!(await init())) return local.set(placeId, patch);
      const next = clean({ ...EMPTY, ...(cache[placeId] || {}), ...patch, updated: new Date().toISOString() });
      const ref = col.doc(placeId);
      cache = { ...cache };
      try {
        if (isEmpty(next)) { delete cache[placeId]; await ref.delete(); }
        else { cache[placeId] = next; await ref.set(next); }
      } catch (err) {
        console.warn('store: remote write failed', err);
      }
      listeners.forEach((cb) => cb(cache));
      return cache[placeId] || null;
    },
    subscribe(cb) {
      listeners.add(cb);
      const offLocal = local.subscribe((all) => { if (!col) cb(all); });
      init();
      return () => { listeners.delete(cb); offLocal(); };
    },
  };
}

export function createStore(opts = {}) {
  const local = createLocalStore(opts);
  // Sample mode and non-artifact hosts keep everything local.
  if (opts.namespace === 'sample' || !(window.claude && window.claude.use)) return local;
  return createRemoteStore(local);
}
