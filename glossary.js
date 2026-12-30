// Underlines every hard word on the map page and explains it on hover/tap.
// The word list comes from the "explain everything" pass (/api/glossary), plus the map's own concepts.

let terms = [];        // [{ term, meaning }]
let lookup = new Map(); // lowercased form -> entry
let re = null;
let observer = null;
let pending = false;

const SKIP = 'input, textarea, script, style, pre, .term, .tip, button.del, .nm, .ty, .kicker';
// Everyday words that can also be tool or code names: never underline them.
const COMMON = new Set('just make run runs trusted logs log task tasks state app apps data file files page pages save saves saved fetch label labels computer computers storage network simple cheap set get key keys value values time test tests build user users'.split(' '));

export function setGlossary(list) {
  terms = list || [];
  lookup = new Map();
  for (const t of terms) for (const form of [t.term, ...(t.aliases || [])]) {
    const k = form.trim().toLowerCase();
    if (k.length >= 2 && !COMMON.has(k) && !lookup.has(k)) lookup.set(k, t);
  }
  const forms = [...lookup.keys()].sort((a, b) => b.length - a.length)
    .map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  re = forms.length ? new RegExp(`(?<![\\w-])(${forms.join('|')})(?![\\w-])`, 'gi') : null;
}

// Collects every bit of text a map shows, so the explain-everything pass sees it all.
export function textOfMap(D) {
  const parts = [D.title, D.standfirst, D.thesis, D.question];
  for (const c of D.cast || []) parts.push(c.name, c.who, c.role);
  for (const c of D.concepts || []) parts.push(c.term, c.meaning);
  for (const s of D.sections || []) parts.push(s.title, s.gist);
  for (const n of D.nodes || []) parts.push(n.headline, n.detail, n.how, n.plain, ...(n.steps || []).map((x) => `${x.actor}: ${x.action}`));
  for (const l of D.links || []) parts.push(l.label);
  for (const c of D.characters || []) parts.push(c.nickname, c.does, c.tech, c.bridge);
  const o = D.origin;
  if (o?.found) parts.push(o.builder, o.product, o.need, o.before, ...o.pains, ...o.rejected.flatMap((r) => [r.option, r.reason]), o.after, o.switchover, ...o.results);
  for (const u of D.usecases || []) {
    parts.push(u.title, u.persona, u.goal, u.before, u.solves, u.watchout, u.scale.headline);
    for (const j of u.journey) parts.push(j.action, j.plain, j.tech);
    for (const p of u.scale.pressures) parts.push(p.problem, p.without, p.solution, p.plain, p.tech);
  }
  for (const s of D.sources || []) parts.push(s.name);
  return parts.filter(Boolean).join('\n');
}

// Asks the server for the word list once per map (and again if stories were added later).
let inflight = null;
export async function ensureGlossary(D, save, { wait = false } = {}) {
  if (inflight === D) return;
  const base = (D.concepts || []).map((c) => ({ term: c.term, aliases: [], meaning: c.meaning }));
  const text = textOfMap(D);
  if (document.documentElement.hasAttribute('data-showcase')) { // published copy: use the saved list only
    setGlossary([...(D.glossary || []), ...base]);
    decorate(document.querySelector('#map'));
    return;
  }
  if (D.glossary?.length && D.glossaryFor === text.length) {
    setGlossary([...D.glossary, ...base]);
    decorate(document.querySelector('#map'));
    return;
  }
  setGlossary(base.concat(D.glossary || []));
  decorate(document.querySelector('#map'));
  if (wait) return;
  inflight = D;
  try {
    const r = await fetch('/api/glossary', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    D.glossary = data.terms;
    D.glossaryFor = text.length; // the text this list was built from
    save(D);
    setGlossary([...D.glossary, ...base]);
    decorate(document.querySelector('#map'));
  } catch (err) {
    console.warn('Glossary unavailable:', err.message);
  } finally {
    if (inflight === D) inflight = null;
    // Stories may have arrived while this was running: catch up once.
    if (D.glossaryFor && D.glossaryFor !== textOfMap(D).length) ensureGlossary(D, save);
  }
}

// Wraps hard words in <span class="term">. Safe to call repeatedly.
export function decorate(root) {
  if (!re || !root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (!n.nodeValue.trim() || n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const hits = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) { re.lastIndex = 0; if (re.test(n.nodeValue)) hits.push(n); }
  for (const n of hits) {
    const frag = document.createDocumentFragment();
    let last = 0;
    n.nodeValue.replace(re, (m, _g, i) => {
      if (i > last) frag.append(n.nodeValue.slice(last, i));
      const span = document.createElement('span');
      span.className = 'term';
      span.dataset.term = m.toLowerCase();
      span.textContent = m;
      frag.append(span);
      last = i + m.length;
      return m;
    });
    if (last < n.nodeValue.length) frag.append(n.nodeValue.slice(last));
    n.replaceWith(frag);
  }
}

// Keeps decorating as the page re-renders, and shows the explanation on hover or tap.
export function startGlossary(root, tipEl) {
  stopGlossary();
  observer = new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; decorate(root); });
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  decorate(root);
  const show = (e) => {
    const el = e.target.closest?.('.term');
    if (!el) return;
    const t = lookup.get(el.dataset.term);
    if (!t) return;
    tipEl.replaceChildren(Object.assign(document.createElement('b'), { textContent: t.term }), t.meaning);
    tipEl.hidden = false;
    const r = el.getBoundingClientRect();
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    tipEl.style.left = `${Math.min(innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2))}px`;
    tipEl.style.top = `${r.top - th - 8 < 8 ? r.bottom + 8 : r.top - th - 8}px`;
  };
  const hide = (e) => { if (e.target.closest?.('.term')) tipEl.hidden = true; };
  root.addEventListener('mouseover', show);
  root.addEventListener('mouseout', hide);
  root.addEventListener('click', show);
  observer.cleanup = () => { root.removeEventListener('mouseover', show); root.removeEventListener('mouseout', hide); root.removeEventListener('click', show); };
}

export function stopGlossary() {
  if (observer) { observer.disconnect(); observer.cleanup?.(); observer = null; }
}
