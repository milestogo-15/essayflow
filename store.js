// Where a person's own maps live. Every visitor has a separate space, so people using the page together never touch
// each other's work. Maps go to the person's private space in Claude when they are allowed to save there. Visitors who
// can only view the page, and anyone during an outage, get the same thing kept in their own browser.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idb = (table, mode, fn) => new Promise((res) => {
  try {
    const o = indexedDB.open('essayflow', 2);
    o.onupgradeneeded = () => { for (const t of ['zips', 'maps']) if (!o.result.objectStoreNames.contains(t)) o.result.createObjectStore(t); };
    o.onerror = o.onblocked = () => res(null);
    o.onsuccess = () => {
      const d = o.result;
      d.onversionchange = () => d.close();                    // let a newer copy of the page in another tab upgrade
      try { const t = d.transaction(table, mode), q = fn(t.objectStore(table)); t.oncomplete = () => { d.close(); res({ value: q.result }); }; t.onerror = t.onabort = () => { d.close(); res(null); }; } catch { d.close(); res(null); }
    };
  } catch { res(null); }
});

/* smaller records leave room for more people: about a quarter of the plain size */
async function pack(map) {
  const json = JSON.stringify(map);
  if (typeof CompressionStream === 'undefined') return { json };
  const buf = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
  return { gz: btoa(s) };
}
async function unpack(rec) {
  try {
    if (rec?.json) return JSON.parse(rec.json);
    const buf = Uint8Array.from(atob(rec.gz), (c) => c.charCodeAt(0));
    return JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  } catch { return null; }
}

let items = {}, db = null, uid = null, cloud = false, trouble = '';
const col = () => db.collection(`data/users/${uid}/lists/maps`);
const key = (id) => `${uid || 'anon'}/${id}`;                 // people who share a computer don't see each other's maps
export const progress = (m) => (m?.build?.steps || []).filter((x) => x.done || x.skipped).length;
const newer = (a, b) => (!a ? b : !b ? a : progress(a) !== progress(b) ? (progress(a) > progress(b) ? a : b) : (a.savedAt || 0) >= (b.savedAt || 0) ? a : b);

const who = (async () => {
  if (!window.claude?.use) return;
  try {
    const [d, u] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    uid = (u && await u.id()) || null;
    if (!d || !uid) return;
    db = d;
    cloud = (await u.can?.('data.write').catch(() => null)) !== false; // null means "not told": the first save decides
  } catch { /* the browser's own storage still works */ }
})();

// Short outages and busy moments: try again a few times, at random intervals so that many visitors don't retry together.
async function steady(fn) {
  for (let n = 0; ; n++) {
    try { return await fn(); } catch (e) {
      if (n >= 3 || ['invalid_argument', 'quota_exceeded', 'revoked', 'not_granted', 'capability_disabled', 'capability_removed', 'transform_error'].includes(e?.code)) throw e;
      await wait((400 + Math.random() * 1200) * (n + 1));
    }
  }
}
const inTime = (p, ms) => Promise.race([p, wait(ms).then(() => { throw { code: 'unavailable', message: 'timed out' }; })]);

async function load() {
  await who;
  const mine = {}, own = `${uid || 'anon'}/`;
  const keys = (await idb('maps', 'readonly', (o) => o.getAllKeys()))?.value || [];
  for (const k of keys) if (String(k).startsWith(own)) { const m = await unpack((await idb('maps', 'readonly', (o) => o.get(k)))?.value); if (m) mine[String(k).slice(own.length)] = m; }
  try {                                                       // maps from the first version of this page
    const old = JSON.parse(localStorage.getItem('essayflow.maps') || 'null');
    if (old) { for (const [id, m] of Object.entries(old)) { mine[id] = newer(mine[id], m); await keep(id, m); } localStorage.removeItem('essayflow.maps'); }
  } catch {}
  let all = { ...mine };
  if (db) {
    try {
      const q = await steady(() => inTime(col().get(), 12000)), there = {};
      for (const d of q.docs) { const m = await unpack(d.data()); if (m) there[d.id] = m; }
      trouble = '';
      all = { ...there };
      for (const [id, m] of Object.entries(mine)) {
        all[id] = newer(m, there[id]);
        if (cloud && all[id] === m && await send(id, m)) drop(id); // something kept in the browser during an outage
        else if (all[id] !== m) drop(id);
      }
    } catch { trouble = 'Your saved projects can’t be reached right now. They are safe, and will show up when the connection is back.'; all = { ...items, ...mine }; }
  }
  items = all;
}
const keep = async (id, m) => !!(await idb('maps', 'readwrite', (o) => o.put({ json: JSON.stringify(m) }, key(id))));
const drop = (id) => idb('maps', 'readwrite', (o) => o.delete(key(id)));
async function send(id, map) {
  if (!cloud) return false;
  try {
    let rec = await pack(map);
    if ((rec.gz || rec.json).length > 230000) rec = await pack({ ...map, sources: map.sources.map((x) => ({ ...x, text: x.text.slice(0, 500) })) });
    await steady(() => inTime(col().doc(id).set(rec), 20000));
    return true;
  } catch (e) {
    if (['invalid_argument', 'revoked', 'not_granted', 'capability_disabled'].includes(e?.code)) cloud = false; // this visitor can only view
    return false;
  }
}

let loading = null;
export const store = {
  get items() { return items; },
  get trouble() { return trouble; },
  get where() { return cloud ? 'claude' : 'browser'; },
  load: () => (loading ||= load().finally(() => { loading = null; })),
  // Returns 'claude', 'browser', or null when it could not be kept anywhere.
  async put(id, map) {
    await who;
    map.savedAt = Date.now();
    items[id] = map;
    if (await send(id, map)) { drop(id); return 'claude'; }
    return (await keep(id, map)) ? 'browser' : null;
  },
  async del(id) {
    delete items[id];
    drop(id); store.zipDel(id);
    if (db) try { await steady(() => col().doc(id).delete()); } catch { return false; }
    return true;
  },
  // The stored copy as it is now, in case another tab or device has moved it on. { state: 'ok' | 'gone' | 'unknown', map }
  async fresh(id) {
    await who;
    const here = await unpack((await idb('maps', 'readonly', (o) => o.get(key(id))))?.value);
    if (!db || !cloud) return here ? { state: 'ok', map: here } : { state: 'unknown' };
    try {
      const s = await steady(() => inTime(col().doc(id).get(), 10000));
      if (!s.exists) return here ? { state: 'ok', map: here } : { state: s.metadata?.fromCache ? 'unknown' : 'gone' };
      return { state: 'ok', map: newer(await unpack(s.data()), here) };
    } catch { return here ? { state: 'ok', map: here } : { state: 'unknown' }; }
  },
  // Only one tab at a time may build a given project. `job` gets false when another tab has it.
  async only(id, job) {
    await who;
    if (!navigator.locks) return job(true);
    return navigator.locks.request(`essayflow/${key(id)}`, { ifAvailable: true }, (l) => job(!!l));
  },
  zipPut: (id, file) => idb('zips', 'readwrite', (o) => o.put(file, key(id))),
  zipGet: async (id) => (await idb('zips', 'readonly', (o) => o.get(key(id))))?.value || null,
  zipDel: (id) => idb('zips', 'readwrite', (o) => o.delete(key(id))),
};
