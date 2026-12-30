// Essay Flow — front end. No framework: a small router, a library, and the interactive map.
import { renderUsecases, stopUsecases, ucKey } from './usecases.js';
import { ensureGlossary, startGlossary, stopGlossary } from './glossary.js';
import { addAvailable, openProject, planSteps, newMap, runStep, parseRepo, explainError, MAX_PARTS } from './add.js';
import { store, progress } from './store.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
};

const TYPE_LABEL = { scene: 'Scene', claim: 'Claim', evidence: 'Evidence', mechanism: 'How it works', counter: 'Counterpoint', question: 'Question', conclusion: 'Conclusion' };
const PROJECT_LABEL = { scene: 'Who & why', claim: 'What it does', evidence: 'In the code', mechanism: 'How it works', counter: 'Watch out', question: 'Decision', conclusion: 'Big picture' };
const isProject = () => D?.mode === 'project';
const TL = (t) => (isProject() ? PROJECT_LABEL : TYPE_LABEL)[t];
const KIND_ICON = { person: '🧑', group: '👥', institution: '🏛️', state: '🏳️', place: '📍', text: '📖', component: '🧩', service: '☁️', data: '🗄️', library: '📚', tool: '🛠️' };
const typeColor = (t) => `var(--t-${t})`;
// The published showcase is read-only: no building, no key, no model calls.
const SHOWCASE = document.documentElement.hasAttribute('data-showcase');

/* ================= library ================= */

// Maps a person adds are theirs alone; store.js decides where they are kept.
const saved = () => store.items;
const mineReady = store.load();
const hrefOf = (id) => `#m-${id.startsWith('ex:') ? `ex-${id.slice(3)}` : `my-${id}`}`;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'essay';

let examples = [];
async function loadExamples() {
  if (examples.length) return examples;
  for (let n = 0; n < 3 && !examples.length; n++) {
    try { const r = await fetch('examples/index.json'); if (r.ok) examples = await r.json(); } catch {}
    if (!examples.length) await new Promise((ok) => setTimeout(ok, 400 + Math.random() * 800));
  }
  return examples;
}

async function getMap(id) {
  if (id.startsWith('ex:')) {
    const ex = (await loadExamples()).find((e) => e.id === id.slice(3));
    if (!ex) return null;
    for (let n = 0; n < 3; n++) {                              // a dropped connection shouldn't leave a blank page
      try { const r = await fetch(`examples/${ex.file}`); if (r.ok) return await r.json(); } catch {}
      await new Promise((ok) => setTimeout(ok, 400 + Math.random() * 800));
    }
    return null;
  }
  return saved()[id] ? structuredClone(saved()[id]) : null; // a copy, so a build that is still running can't change the open map
}

/* ================= router ================= */

window.addEventListener('hashchange', route);
async function route() {
  const at = location.hash, m = at.match(/^#m-(ex|my)-(.+)$/), old = at.match(/^#\/map\/(.+)$/); // old: links from the first version
  if (!m && !old) return showHome();
  const id = m ? (m[1] === 'ex' ? `ex:${m[2]}` : m[2]) : decodeURIComponent(old[1]);
  if (!id.startsWith('ex:') && !saved()[id]) {
    await showHome();                                          // something to look at while the person's maps load
    setStatus('Opening your map…', true);
    await mineReady;
    if (location.hash !== at) return;
    setStatus('');
  }
  const data = await getMap(id);
  if (location.hash !== at) return;                            // they have moved on
  if (data) return showMap(data, id);
  await showHome();
  setStatus(id.startsWith('ex:') ? 'That map couldn’t be opened. Check your connection and try again.' : 'That map isn’t among your projects. Maps people add are private, so a link to one only works for the person who made it.', false, true);
}

/* ================= home ================= */

let claudeReady = null;
async function showHome() {
  teardownMap();
  $('#map').hidden = true;
  $('#home').hidden = false;
  document.title = 'Essay Flow';
  await drawLibrary();
}
async function drawLibrary() {
  const exs = await loadExamples(), lib = $('#library');
  lib.replaceChildren();
  const mine = Object.entries(saved()).sort((x, y) => (y[1].createdAt || '').localeCompare(x[1].createdAt || ''));
  for (const [id, d] of mine) lib.append(bookCard(id, d, false));
  for (const e of exs) lib.append(bookCard(`ex:${e.id}`, e, true));
}
const redraw = () => { if (!$('#home').hidden) drawLibrary(); if (store.trouble && !stop) setStatus(store.trouble, false, true); drawNote(); };
mineReady.then(() => {
  redraw();
  // The page was reloaded, or updated, in the middle of a build: offer to carry on. Nothing runs until they say so.
  let id = null;
  try { id = sessionStorage.getItem('essayflow.building'); sessionStorage.removeItem('essayflow.building'); } catch {}
  if (id && !B && saved()[id]?.build && canAdd !== false && !location.hash.startsWith('#m-')) { resume(id); setStatus('The page reloaded while this was being built. Finished steps are safe.'); }
});
// Coming back to this tab: pick up what other tabs or devices have added.
let seenAt = Date.now();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !stop && Date.now() - seenAt > 15000) { seenAt = Date.now(); store.load().then(redraw); } });
function drawNote() { if (canAdd !== false) $('#add-note').textContent = `Checking the size is free. Building uses your Claude usage. ${store.where === 'claude' ? 'Only you can see the projects you add.' : 'Projects you add are kept in this browser, and only you can see them.'}`; }

function bookCard(id, d, isExample) {
  const n = d.nodes?.length ?? d.steps;
  const todo = !isExample && d.build?.steps.some((x) => !x.done && !x.skipped), did = d.build?.steps.filter((x) => x.done || x.skipped).length;
  return h('a', { class: 'book', href: isExample || n ? hrefOf(id) : null },
    (isExample || d.mode === 'project') && h('span', { class: 'badge' }, [!isExample && 'Yours', isExample && !SHOWCASE && 'Example', isExample && d.mode === 'project' && 'Project'].filter(Boolean).join(' · ')),
    h('h3', {}, d.title),
    h('div', { class: 'by' }, d.author || ''),
    h('div', { class: 'meta' }, [n > 0 && `${n} steps`, d.cast && (d.mode === 'project' ? `${d.cast.length} parts explained` : `${d.cast.length} people & groups`)].filter(Boolean).join(' · ')),
    todo && h('div', { class: 'meta' }, `Unfinished: ${did} of ${d.build.steps.length} steps done`),
    todo && h('button', { class: 'ghost small', onclick: (e) => { e.preventDefault(); resume(id); } }, 'Carry on building'),
    !isExample && h('button', {
      class: 'del', title: 'Delete this map',
      onclick: (e) => { // two taps: this page can't open a browser dialog
        e.preventDefault();
        if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'delete for good?'; return; }
        if (B?.id === id) { stop?.abort(); B = null; drawAdd(); }
        store.del(id).then((ok) => { if (!ok) setStatus('That couldn’t be deleted everywhere. Try again when you’re back online.', false, true); }); drawLibrary();
      },
    }, 'delete'));
}

function setStatus(msg, busy, err) {
  const s = $('#status');
  s.hidden = !msg;
  s.className = 'status' + (err ? ' err' : '');
  s.replaceChildren(...(busy ? [h('span', { class: 'spin' })] : []), msg || '');
}

/* ================= add a project ================= */

// Three stages: pick a ZIP, see its size, then build. A build works through a list of steps and saves after each one.
let B = null;        // { stage: 'size'|'build', project, file, chosen, map, id, going, failed, auto }
let stop = null;     // AbortController while a step runs
let canAdd = null;

const MAX_MINE = 30; // keeps one person from filling the space everyone shares

const n0 = (n) => n.toLocaleString();
function drawAdd() {
  const repo = parseRepo($('#in-url').value), link = $('#zip-link'), at = !B ? 0 : B.stage === 'size' ? 1 : 2;
  $$('#crumbs li').forEach((li, i) => { li.classList.toggle('now', i === at); li.classList.toggle('past', i < at); });
  $('#form-add').hidden = canAdd === false || !!B;
  $('#stepbox').hidden = !B;
  link.hidden = !repo;
  if (repo) { link.href = `https://github.com/${repo}/archive/HEAD.zip`; link.textContent = `⬇ Download ${repo} as a ZIP`; }
  $('#drop-t').textContent = repo ? 'Then drop the ZIP here, or tap to choose it' : 'Drop the project’s ZIP here, or tap to choose it';
  $('#drop-s').textContent = 'On GitHub, it’s under Code, then Download ZIP.';
  if (B) $('#stepbox').replaceChildren(...(B.stage === 'size' ? sizeView() : buildView()).filter(Boolean));
}

/* stage 2: how big is it? */
const LEVELS = {
  small: ['🐣', 'Small project', 'Claude can read what matters in one go. Every step runs one after the other.'],
  medium: ['🐕', 'Medium project', 'Claude follows the main path through the code, so the map won’t cover every file.'],
  big: ['🐘', 'Big project', 'Too much for one go. Pick the parts you care about, and Claude does them one at a time. You decide when to move on.'],
};
function sizeView() {
  const p = B.project, [icon, name, text] = LEVELS[p.level], steps = planSteps(p, B.chosen), ok = p.level !== 'big' || B.chosen.length;
  return [
    h('div', { class: 'size' }, h('span', { class: 'big' }, icon), h('div', {}, h('b', {}, `${p.full}: ${name.toLowerCase()}`), h('p', {}, `${n0(p.files.size)} files, about ${n0(p.total)} lines of main code. ${text}`))),
    p.level === 'big' && h('fieldset', { class: 'areas' }, h('legend', {}, `Which parts? Pick up to ${MAX_PARTS}.`), p.areas.map((a, i) => {
      const on = B.chosen.includes(a.id);
      return h('label', { class: on ? 'on' : '' }, h('input', { type: 'checkbox', id: `area-${i}`, checked: on, disabled: !on && B.chosen.length >= MAX_PARTS,
        onchange: (e) => { B.chosen = p.areas.map((x) => x.id).filter((id) => (id === a.id ? e.target.checked : B.chosen.includes(id))); drawAdd(); $(`#area-${i}`)?.focus(); } }),
        h('span', { class: 'an' }, a.name), h('span', { class: 'al' }, `${n0(a.lines)} lines`), h('i', { style: { width: `${Math.max(2, (a.lines / p.areas[0].lines) * 100)}%` } }));
    })),
    h('p', { class: 'plan' }, `${steps.length} steps. Each one asks Claude a few times, because it opens files before it answers.`),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'primary', disabled: !ok || !canAdd, onclick: startBuild }, p.level === 'big' ? 'Start with step 1' : 'Create the story'), h('button', { type: 'button', class: 'ghost', onclick: () => { B = null; setStatus(''); drawAdd(); } }, 'Pick another project')),
  ];
}

/* stage 3: the list of steps */
function buildView() {
  const m = B.map, steps = m.build.steps, next = steps.find((x) => !x.done && !x.skipped), some = m.nodes.length > 0;
  const left = steps.filter((x) => !x.done && !x.skipped).length;
  return [
    h('b', { class: 'btitle' }, m.fullName),
    h('ol', { class: 'steps' }, steps.map((x) => {
      const now = B.going === x.id, bad = B.failed?.id === x.id;
      return h('li', { class: x.done ? 'done' : now ? 'now' : bad ? 'bad' : x.skipped ? 'skip' : '' }, h('span', { class: 'tick' }, x.done ? '✓' : now ? h('span', { class: 'spin' }) : bad ? '!' : ''),
        h('div', {}, x.label, now && h('small', { id: 'detail' }, 'Starting…'), bad && h('small', {}, B.failed.why), x.skipped && h('small', {}, 'Skipped')));
    })),
    h('div', { class: 'acts' },
      B.going && h('button', { type: 'button', class: 'ghost', onclick: () => stop?.abort() }, 'Stop'),
      !B.going && next && h('button', { type: 'button', class: 'primary', onclick: () => build(false) }, B.failed ? 'Try this step again' : `Next: ${next.label.charAt(0).toLowerCase()}${next.label.slice(1)}`),
      !B.going && next && left > 1 && h('button', { type: 'button', class: 'ghost', onclick: () => build(true) }, `Do all ${left} left without stopping`),
      !B.going && B.failed && next?.optional && h('button', { type: 'button', class: 'ghost', onclick: () => { next.skipped = true; B.failed = null; store.put(B.id, B.map); finishOr(); } }, 'Skip it'),
      !B.going && some && h('button', { type: 'button', class: next ? 'ghost' : 'primary', onclick: () => { location.hash = hrefOf(B.id); } }, next ? 'See the map so far' : 'Open the map'),
      !B.going && h('button', { type: 'button', class: 'ghost', onclick: () => { B = null; setStatus(''); drawAdd(); showHome(); } }, next ? 'Finish later' : 'Close')),
  ];
}

async function takeZip(f) {
  if (!f || stop) return;
  if (!/\.zip$/i.test(f.name)) return setStatus('That isn’t a ZIP. On GitHub, choose Code, then Download ZIP.', false, true);
  setStatus('Opening the ZIP and counting lines…', true);
  try {
    const project = await openProject(f, parseRepo($('#in-url').value));
    setStatus('');
    if (B?.stage === 'build' && !B.project) {                  // the ZIP for a build that is being picked up again
      if (project.full.split('/').pop().toLowerCase() !== B.map.title.toLowerCase()) return setStatus(`That is ${project.full}. This build needs the ZIP for ${B.map.fullName}.`, false, true);
      B.project = matchProject(project, B.map); B.file = f;
      store.zipPut(B.id, f);
    } else B = { stage: 'size', project, file: f, chosen: project.areas.slice(0, 4).map((a) => a.id) };
    drawAdd();
  } catch (err) { setStatus(explainError(err), false, true); }
}
// A newer ZIP can have other folders: drop chosen parts that are gone.
function matchProject(project, map) {
  for (const x of map.build.steps) if (x.area && !x.done && !project.areas.some((a) => a.id === x.area)) x.skipped = true;
  return project;
}

async function startBuild() {
  const job = B;
  await mineReady;                                             // so the build is kept under the right person
  if (B !== job) return;
  if (Object.keys(saved()).length >= MAX_MINE) return setStatus(`You have ${MAX_MINE} projects, which is the most this page keeps for one person. Delete one first.`, false, true);
  const map = newMap(B.project, planSteps(B.project, B.chosen));
  const id = `${slug(map.fullName)}-${Math.random().toString(36).slice(2, 8)}`; // unique even if two tabs add the same project at once
  store.zipPut(id, B.file);
  B = { stage: 'build', project: B.project, map, id };
  build(!map.build.big);
}

// Runs the next step, or all that are left when `auto` is on. A lock keeps a second tab from building the same project.
const mark = (id) => { try { id ? sessionStorage.setItem('essayflow.building', id) : sessionStorage.removeItem('essayflow.building'); } catch {} };
async function build(auto) {
  if (stop || !B) return;
  const job = B; job.failed = null; setStatus('');
  stop = new AbortController();                                // claimed at once, so a double click can't start two builds
  try {
    await store.only(job.id, async (mine) => {
      if (!mine) return setStatus('This project is being built in another tab. Carry on there, or close that tab first.', false, true);
      do { if (!await oneStep(job)) break; } while (auto && B === job && !job.failed);
    });
  } finally { stop = null; job.going = null; mark(null); }
  if (B !== job) return;
  if (!$('#home').hidden) drawLibrary();
  finishOr();
}
// Takes over a further-on copy that another tab or device has saved. False means the project was deleted there.
async function catchUp(job) {
  if (!job.kept) return true;                                  // not saved yet, so nobody else can have it
  const f = await store.fresh(job.id);
  if (f.state === 'gone') { B = null; drawAdd(); drawLibrary(); setStatus(`${job.map.fullName} was deleted in another tab, so building has stopped.`); store.zipDel(job.id); return false; }
  if (f.state === 'ok' && progress(f.map) > progress(job.map)) job.map = f.map;
  return true;
}
async function oneStep(job) {
  if (!await catchUp(job)) return false;
  const step = job.map.build.steps.find((x) => !x.done && !x.skipped);
  if (!step) return false;
  if (!job.project && !['stories', 'words'].includes(step.id)) {
    const f = await store.zipGet(job.id);
    if (f) try { job.project = matchProject(await openProject(f, job.map.fullName.includes('/') ? job.map.fullName : null), job.map); } catch {}
    if (!job.project) { setTimeout(() => { setStatus(`Drop the ZIP for ${job.map.fullName} here to carry on.`); $('#form-add').hidden = false; }); return false; }
    if (step.skipped) return true;
  }
  if (stop.signal.aborted) return false;
  job.going = step.id; mark(job.id); drawAdd();
  try {
    await runStep(job.map, step, { project: job.project, signal: stop.signal, onDetail: (t) => { const d = $('#detail'); if (d) d.textContent = t; } });
    if (B !== job || !await catchUp(job)) return false;        // deleted meanwhile
    const kept = await store.put(job.id, job.map);
    job.kept = true;
    if (!kept) setStatus('This couldn’t be saved, so keep the page open until you are done.', false, true);
    drawNote();
  } catch (err) { job.failed = { id: step.id, why: explainError(err) }; }
  job.going = null; if (B === job) drawAdd();
  return !job.failed;
}
function finishOr() {
  if (!B) return;
  const steps = B.map.build.steps, open = steps.some((x) => !x.done && !x.skipped);
  if (!open) {
    const { id, map } = B;
    store.put(id, map); store.zipDel(id);
    B = null; $('#in-url').value = '';
    if (!$('#home').hidden) location.hash = hrefOf(id);
  }
  drawAdd();
}
function resume(id) {
  if (stop) return setStatus('Another project is being built. Stop it first, or wait.', false, true);
  B = { stage: 'build', project: null, map: structuredClone(saved()[id]), id, kept: true };
  setStatus(''); drawAdd(); $('#add').scrollIntoView({ behavior: 'smooth' });
}

$('#in-url').addEventListener('input', drawAdd);
$('#form-add').addEventListener('submit', (e) => { e.preventDefault(); if (parseRepo($('#in-url').value)) $('#zip-link').focus(); });
$('#in-zip').addEventListener('change', (e) => { takeZip(e.target.files[0]); e.target.value = ''; });
['dragenter', 'dragover'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); $('#drop').classList.add('over'); }));
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('#drop').classList.remove('over'); });
document.addEventListener('drop', (e) => { e.preventDefault(); $('#drop').classList.remove('over'); if (!$('#home').hidden) takeZip(e.dataTransfer.files[0]); });
addAvailable().then((ok) => {
  canAdd = ok;
  if (!ok) {
    B = null; $('#crumbs').hidden = true;
    const there = $('#add').dataset.claude;                    // the copy of this page that runs inside Claude
    if (!window.claude && there) $('#add-note').replaceChildren('Claude reads the code and draws the map, so this part runs inside Claude. You need to be signed in, and it uses your own Claude usage.', h('br'), h('a', { class: 'go-claude', href: there, target: '_blank', rel: 'noopener' }, 'Add a project in Claude ↗'));
    else $('#add-note').textContent = 'Adding a project works when this page is open in Claude and you are signed in. The maps below work anywhere.';
  }
  drawAdd();
});
drawAdd();

/* ================= map ================= */

let D = null;          // current essay data
let S = null;          // interaction state
let G = null;          // graph indexes
let cleanup = [];

function teardownMap() {
  stopUsecases();
  stopGlossary();
  cleanup.forEach((f) => f());
  cleanup = [];
  D = S = G = null;
}

function indexGraph(d) {
  const order = d.nodes.map((n) => n.id);
  const pos = Object.fromEntries(order.map((id, i) => [id, i]));
  const byId = Object.fromEntries(d.nodes.map((n) => [n.id, n]));
  const cast = Object.fromEntries(d.cast.map((c) => [c.id, c]));
  const concepts = Object.fromEntries(d.concepts.map((c) => [c.id, c]));
  const preds = {}, succs = {};
  order.forEach((id) => { preds[id] = []; succs[id] = []; });
  d.edges.forEach((e, i) => {
    e.i = i;
    if (e.kind === 'callback' || pos[e.from] >= pos[e.to]) return; // structural edges only point forward
    preds[e.to].push(e);
    succs[e.from].push(e);
  });
  const walk = (start, next, key) => {
    const seen = new Set(), stack = [start];
    while (stack.length) for (const e of next[stack.pop()]) if (!seen.has(e[key])) { seen.add(e[key]); stack.push(e[key]); }
    return seen;
  };
  const ancestors = (id) => walk(id, preds, 'from');
  const descendants = (id) => walk(id, succs, 'to');
  return { order, pos, byId, cast, concepts, preds, succs, ancestors, descendants };
}

// Rows: a node sits one row below its latest predecessor; sections never share rows.
function layoutRows(d) {
  const rank = {};
  let floor = 0, curSection = null, maxRank = -1;
  for (const n of d.nodes) {
    if (n.section !== curSection) { floor = maxRank + 1; curSection = n.section; }
    let r = floor;
    for (const e of G.preds[n.id]) if (G.byId[e.from].section === n.section) r = Math.max(r, rank[e.from] + 1);
    rank[n.id] = r;
    maxRank = Math.max(maxRank, r);
  }
  const bySection = d.sections.map((s) => {
    const nodes = d.nodes.filter((n) => n.section === s.id);
    const rows = [];
    for (const n of nodes) (rows[rank[n.id]] ||= []).push(n);
    return { section: s, rows: rows.filter(Boolean) };
  }).filter((x) => x.rows.length);
  return bySection;
}

function showMap(data, mapId) {
  if (mapId) MAP_ID.set(data, mapId);
  teardownMap();
  D = data;
  G = indexGraph(D);
  S = { hover: null, pin: null, sel: null, walk: -1, folded: new Set(), typesOff: new Set(), compact: false, zoom: 1, search: '', visible: new Set(), mapId };
  $('#home').hidden = true;
  $('#map').hidden = false;
  document.title = `${D.title} — Essay Flow`;

  $('#m-title').textContent = D.title;
  const st = D.stats || {};
  $('#m-byline').replaceChildren(...(isProject()
    ? [D.standfirst || '', h('span', {}, /^https:/.test(D.url) && ' · ', /^https:/.test(D.url) && h('a', { href: D.url, target: '_blank', rel: 'noopener' }, 'view on GitHub ↗')),
       ` · ${[st.language, st.stars != null && `★ ${st.stars.toLocaleString()}`, st.license, `${D.nodes.length} steps`, `${D.sources?.length || 0} ${MAP_ID.get(D)?.startsWith('ex:') ? 'files read' : 'code passages'}`].filter(Boolean).join(' · ')}`]
    : [D.author ? `by ${D.author}` : '',
       D.url ? h('span', {}, ' · ', h('a', { href: D.url, target: '_blank', rel: 'noopener' }, 'read the original ↗')) : '',
       ` · ${D.nodes.length} steps · ${D.paragraphs?.length || '?'} paragraphs`]));
  $('#l-thesis').textContent = isProject() ? 'What it is' : 'Thesis';
  $('#l-question').textContent = isProject() ? 'Key question' : 'Asks';
  $('.stab[data-stab="cast"]').textContent = isProject() ? 'The parts' : "Who's who";
  $('.stab[data-stab="concepts"]').textContent = isProject() ? 'Jargon, explained' : 'Key ideas';
  $('#viewtog').hidden = !isProject();
  $('#viewtog [data-view="arch"]').hidden = !D.links?.length;
  // Use cases are no longer written for new projects; maps that already have stories keep the tab.
  const hasStories = isProject() && D.usecases?.length > 0;
  $('#viewtog [data-view="uc"]').hidden = !hasStories;
  setView(hasStories ? 'uc' : 'flow');
  $('#m-thesis').textContent = D.thesis;
  $('#m-question').textContent = D.question;

  renderSectionNav();
  renderSide();
  renderLegend();
  renderFlow();
  $('#drawer').hidden = true;
  $('#walker').hidden = true;
  $('#pinbar').hidden = true;
  $('#search').value = '';
  $('#btn-compact').classList.remove('on');
  $('#canvas').classList.remove('compact');
  // Explain every hard word on the page (dotted underline + hover).
  if (mapId?.startsWith('ex:') && !D.glossary) {
    try { Object.assign(D, JSON.parse(localStorage.getItem(`essayflow.gloss.${mapId}`)) || {}); } catch {}
  }
  startGlossary($('#map'), $('#tip'));
  // Projects still waiting for their stories build the word list once, after the stories arrive.
  ensureGlossary(D, saveMap);
  setZoom(1);
  $('#canvas').scrollTo(0, 0);
  // Start with the story centred, even when some rows are wide.
  requestAnimationFrame(() => { const c = $('#canvas'); c.scrollLeft = Math.max(0, ($('#stage').scrollWidth - c.clientWidth) / 2); });
  wireMap();
}

/* ---------- rendering ---------- */

function renderSectionNav() {
  $('#m-sections').replaceChildren(...D.sections.map((s, i) =>
    h('button', { 'data-sec': s.id, title: s.gist, onclick: () => goToSection(s.id) }, h('span', { class: 'n' }, i + 1), s.title)));
}

function renderSide() {
  const groups = {};
  for (const c of D.cast) (groups[c.kind] ||= []).push(c);
  const count = (key, id) => D.nodes.filter((n) => n[key].includes(id)).length;
  const firstSection = (key, id) => {
    const n = D.nodes.find((x) => x[key].includes(id));
    return n ? D.sections.findIndex((s) => s.id === n.section) + 1 : null;
  };
  const kindName = { person: 'People', group: 'Groups', institution: 'Institutions', state: 'States', place: 'Places', text: 'Texts', component: 'Parts of the code', service: 'Outside services', data: 'Where data lives', library: 'Built on (other projects)', tool: 'Build & test tools' };
  const castEls = [];
  for (const kind of ['person', 'group', 'state', 'institution', 'place', 'text', 'component', 'service', 'data', 'library', 'tool']) {
    if (!groups[kind]) continue;
    castEls.push(h('div', { class: 'side-group' }, kindName[kind]));
    for (const c of groups[kind]) {
      const n = count('who', c.id);
      castEls.push(h('div', { class: 'who', 'data-cast': c.id },
        h('div', { class: 'nm' }, h('i', { class: 'dot' }), isProject() ? `${KIND_ICON[c.kind] || ''} ${c.name}` : c.name),
        h('div', { class: 'd' }, c.who),
        h('div', { class: 'r' }, c.role),
        h('div', { class: 'cnt' }, `${n} step${n === 1 ? '' : 's'}${n ? ` · first in §${firstSection('who', c.id)}` : ''}`)));
    }
  }
  $('#cast').replaceChildren(...castEls);
  $('#concepts').replaceChildren(...D.concepts.map((c) => {
    const n = count('concepts', c.id);
    return h('div', { class: 'who', 'data-concept': c.id },
      h('div', { class: 'nm' }, h('i', { class: 'dot' }), c.term),
      h('div', { class: 'd' }, c.meaning),
      h('div', { class: 'cnt' }, `${n} step${n === 1 ? '' : 's'}${n ? ` · first in §${firstSection('concepts', c.id)}` : ''}`));
  }));
}

function renderLegend() {
  const used = [...new Set(D.nodes.map((n) => n.type))];
  $('#legend').replaceChildren(...used.map((t) =>
    h('button', { 'data-type': t, title: 'Click to hide/show this kind of step', class: S.typesOff.has(t) ? 'off' : '' },
      h('i', { style: { background: typeColor(t) } }), TL(t))));
}

function nodeCard(n) {
  const paras = !n.paras.length ? '' : isProject() ? `📄 ${n.paras.length} file${n.paras.length === 1 ? '' : 's'}` : `¶${n.paras[0]}${n.paras.length > 1 ? `–${n.paras.at(-1)}` : ''}`;
  return h('div', { class: 'node', 'data-id': n.id, style: { '--c': typeColor(n.type) }, tabindex: 0 },
    h('div', { class: 'ty' }, h('span', {}, TL(n.type)), h('span', { class: 'pn' }, `${G.pos[n.id] + 1} · ${paras}`)),
    h('h3', {}, n.headline),
    h('p', { class: 'dt' }, n.detail),
    n.how && h('p', { class: 'how' }, h('b', {}, 'How'), n.how),
    n.plain && h('p', { class: 'plain' }, h('b', {}, '☀ In plain words'), n.plain),
    n.steps?.length > 0 && h('div', { class: 'seqbadge' }, `▸ ${n.steps.length}-step diagram inside`),
    h('div', { class: 'chips' },
      n.who.map((id) => h('span', { class: 'chip', 'data-cast': id }, G.cast[id].name)),
      n.concepts.map((id) => h('span', { class: 'chip c', 'data-concept': id }, G.concepts[id].term))));
}

function renderFlow() {
  const flow = $('#flow');
  const groups = layoutRows(D);
  flow.replaceChildren(...groups.map(({ section, rows }) => {
    const idx = D.sections.indexOf(section) + 1;
    const folded = S.folded.has(section.id);
    const nodeCount = rows.flat().length;
    return h('section', { class: 'band', 'data-sec': section.id },
      h('div', { class: 'band-head', title: folded ? 'Click to unfold' : 'Click to fold this section away', 'data-fold': section.id },
        h('span', { class: 'num' }, `§${idx}`), h('h2', {}, section.title), h('span', { class: 'gist' }, section.gist),
        h('span', { class: 'fold' }, folded ? '▸ unfold' : '▾ fold')),
      folded
        ? h('div', { class: 'rows' }, h('div', { class: 'folded', 'data-id': `sec:${section.id}`, 'data-fold': section.id },
            h('b', {}, `${nodeCount} steps folded`), ' — ', rows.flat().map((n) => n.headline).slice(0, 2).join(' → '), nodeCount > 2 ? ' → …' : ''))
        : h('div', { class: 'rows' }, rows.map((r) => h('div', { class: 'row' }, r.map(nodeCard)))));
  }));
  observeVisible();
  requestAnimationFrame(() => { drawEdges(); applyFocus(); });
}

/* ---------- edges ---------- */

const svgNS = 'http://www.w3.org/2000/svg';
let edgeEls = [];

function endpointEl(id) {
  const n = G.byId[id];
  if (S.folded.has(n.section)) return $(`[data-id="sec:${n.section}"]`);
  return $(`.node[data-id="${id}"]`);
}

function box(el, stageRect) {
  const r = el.getBoundingClientRect();
  const z = S.zoom;
  const x = (r.left - stageRect.left) / z, y = (r.top - stageRect.top) / z, w = r.width / z, hh = r.height / z;
  return { x, y, w, h: hh, cx: x + w / 2, cy: y + hh / 2, b: y + hh, r: x + w };
}

const bez = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
};

function drawEdges() {
  const svg = $('#edges'), labels = $('#labels'), stage = $('#stage');
  const sr = stage.getBoundingClientRect();
  svg.setAttribute('width', stage.scrollWidth);
  svg.setAttribute('height', stage.scrollHeight);
  svg.replaceChildren(defs());
  labels.replaceChildren();
  edgeEls = [];

  // Global row of each element, to spot edges that skip over rows.
  const rowOf = new Map();
  $$('#flow .row, #flow .rows > .folded').forEach((row, i) => {
    (row.classList.contains('row') ? $$('.node', row) : [row]).forEach((el) => rowOf.set(el, i));
  });

  for (const e of D.edges) {
    const a = endpointEl(e.from), b = endpointEl(e.to);
    if (!a || !b || a === b) continue;
    const A = box(a, sr), B = box(b, sr);
    let d, lx, ly;
    const skip = Math.abs((rowOf.get(b) ?? 0) - (rowOf.get(a) ?? 0));
    if (e.kind === 'callback') {
      const x = Math.min(A.x, B.x) - 50 - Math.min(90, Math.abs(B.cy - A.cy) * 0.05);
      d = `M${A.x},${A.cy} C${x},${A.cy} ${x},${B.cy} ${B.x},${B.cy}`;
      lx = bez(A.x, x, x, B.x, 0.5); ly = (A.cy + B.cy) / 2;
    } else if (skip > 1 && B.y > A.b) {
      const x = Math.max(A.r, B.r) + 40 + Math.min(80, (B.cy - A.cy) * 0.04);
      d = `M${A.r},${A.cy} C${x},${A.cy} ${x},${B.cy} ${B.r},${B.cy}`;
      lx = bez(A.r, x, x, B.r, 0.5); ly = (A.cy + B.cy) / 2;
    } else if (B.y > A.b - 4) {
      const dy = B.y - A.b;
      d = `M${A.cx},${A.b} C${A.cx},${A.b + dy * 0.55} ${B.cx},${B.y - dy * 0.55} ${B.cx},${B.y}`;
      lx = (A.cx + B.cx) / 2; ly = (A.b + B.y) / 2;
    } else { // same row, side by side
      const [L, R] = A.cx < B.cx ? [A, B] : [B, A];
      d = `M${L.r},${L.cy} L${R.x},${R.cy}`;
      lx = (L.r + R.x) / 2; ly = L.cy - 12;
    }
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', `edge k-${e.kind}`);
    svg.append(path);
    const lbl = e.label ? h('div', { class: `lbl k-${e.kind}`, style: { left: `${lx}px`, top: `${ly}px` } }, e.label) : null;
    if (lbl) labels.append(lbl);
    edgeEls.push({ e, path, lbl });
  }
  paintEdges();
}

function defs() {
  const dfs = document.createElementNS(svgNS, 'defs');
  for (const [name, color] of [['base', '#b08a5a'], ['contrasts', '#e5534b'], ['supports', '#4f8a3a'], ['callback', '#1fa3a0'], ['hot', '#2f6b22']]) {
    const m = document.createElementNS(svgNS, 'marker');
    Object.entries({ id: `arr-${name}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' })
      .forEach(([k, v]) => m.setAttribute(k, v));
    const p = document.createElementNS(svgNS, 'path');
    p.setAttribute('d', 'M0,0 L10,5 L0,10 z');
    p.setAttribute('fill', color);
    m.append(p);
    dfs.append(m);
  }
  return dfs;
}

/* ---------- focus & highlighting ---------- */

function focusSets() {
  // Returns { nodes: Set|null (null = everything normal), hits: Set, hotEdges: Set }
  if (S.walk >= 0) {
    const cur = G.order[S.walk];
    const hot = new Set(D.edges.filter((e) => e.to === cur && G.pos[e.from] < S.walk || e.from === cur && e.kind === 'callback').map((e) => e.i));
    return { nodes: null, hits: new Set(), hotEdges: hot, future: S.walk };
  }
  if (S.hover) {
    const id = S.hover;
    // Light up the step, what feeds straight into it, what it leads to, and any echoes.
    const near = new Set([id]);
    const hot = new Set();
    for (const e of D.edges) if (e.from === id || e.to === id) { hot.add(e.i); near.add(e.from); near.add(e.to); }
    return { nodes: near, hits: new Set([id]), hotEdges: hot };
  }
  if (S.pin) {
    const key = S.pin.kind === 'cast' ? 'who' : 'concepts';
    const set = new Set(D.nodes.filter((n) => n[key].includes(S.pin.id)).map((n) => n.id));
    return { nodes: set, hits: set, hotEdges: new Set(D.edges.filter((e) => set.has(e.from) && set.has(e.to)).map((e) => e.i)) };
  }
  if (S.search) {
    const q = S.search.toLowerCase();
    const set = new Set(D.nodes.filter((n) => [n.headline, n.detail, n.how, ...n.who.map((id) => G.cast[id].name), ...n.concepts.map((id) => G.concepts[id].term)]
      .join(' ').toLowerCase().includes(q)).map((n) => n.id));
    return { nodes: set, hits: set, hotEdges: new Set() };
  }
  return { nodes: null, hits: new Set(), hotEdges: new Set() };
}

function applyFocus() {
  if (!D) return;
  const f = focusSets();
  for (const el of $$('#flow .node')) {
    const id = el.dataset.id, n = G.byId[id];
    el.classList.toggle('dim', !!f.nodes && !f.nodes.has(id));
    el.classList.toggle('hit', f.hits.has(id) && !S.hover);
    el.classList.toggle('sel', S.sel === id && S.walk < 0);
    el.classList.toggle('current', S.walk >= 0 && G.order[S.walk] === id);
    el.classList.toggle('future', S.walk >= 0 && G.pos[id] > S.walk);
    el.classList.toggle('typeoff', S.typesOff.has(n.type));
    for (const chip of $$('.chip', el)) {
      chip.classList.toggle('on', !!S.pin && ((S.pin.kind === 'cast' && chip.dataset.cast === S.pin.id) || (S.pin.kind === 'concept' && chip.dataset.concept === S.pin.id)));
    }
  }
  S.focus = f;
  paintEdges();
  for (const el of $$('#cast .who, #concepts .who')) {
    const pinned = S.pin && ((S.pin.kind === 'cast' && el.dataset.cast === S.pin.id) || (S.pin.kind === 'concept' && el.dataset.concept === S.pin.id));
    el.classList.toggle('pinned', !!pinned);
  }
  updateLive();
}

function paintEdges() {
  const f = S.focus || { nodes: null, hotEdges: new Set() };
  for (const { e, path, lbl } of edgeEls) {
    const hot = f.hotEdges.has(e.i);
    const future = f.future != null && (G.pos[e.to] > f.future || G.pos[e.from] > f.future);
    const off = S.typesOff.has(G.byId[e.from].type) || S.typesOff.has(G.byId[e.to].type);
    const dim = !hot && (future || off || (f.nodes ? !(f.nodes.has(e.from) && f.nodes.has(e.to)) : f.hotEdges.size > 0));
    path.classList.toggle('hot', hot);
    path.classList.toggle('dim', dim);
    path.classList.toggle('flow-anim', hot && (S.hover || S.walk >= 0) && e.kind !== 'callback');
    path.setAttribute('marker-end', `url(#arr-${hot ? 'hot' : ['contrasts', 'supports', 'callback'].includes(e.kind) ? e.kind : 'base'})`);
    if (lbl) { lbl.classList.toggle('hot', hot); lbl.classList.toggle('dim', dim); }
  }
}

/* ---------- what's on screen ---------- */

let io = null;
function observeVisible() {
  io?.disconnect();
  S.visible = new Set();
  io = new IntersectionObserver((entries) => {
    if (!S) return; // left the map before this fired
    for (const en of entries) {
      const id = en.target.dataset.id;
      if (en.isIntersecting) S.visible.add(id); else S.visible.delete(id);
    }
    updateLive();
  }, { root: $('#canvas'), threshold: 0.4 });
  $$('#flow .node').forEach((el) => io.observe(el));
}

function updateLive() {
  if (!D) return;
  const ids = S.walk >= 0 ? new Set([G.order[S.walk]]) : S.visible;
  const live = new Set(), liveC = new Set(), secCount = {};
  for (const id of ids) {
    const n = G.byId[id];
    if (!n) continue;
    n.who.forEach((w) => live.add(w));
    n.concepts.forEach((c) => liveC.add(c));
    secCount[n.section] = (secCount[n.section] || 0) + 1;
  }
  $$('#cast .who').forEach((el) => el.classList.toggle('live', live.has(el.dataset.cast)));
  $$('#concepts .who').forEach((el) => el.classList.toggle('live', liveC.has(el.dataset.concept)));
  // "You are here" in the section nav: the earliest section with a visible step.
  const here = D.sections.find((s) => secCount[s.id]);
  $$('#m-sections button').forEach((b) => b.classList.toggle('here', !!here && b.dataset.sec === here.id));
}

/* ---------- drawer ---------- */

function openDrawer(id) {
  const n = G.byId[id];
  S.sel = id;
  const i = G.pos[id];

  // The trail: walk back along the latest predecessor each time.
  const trail = [];
  let cur = id;
  while (trail.length < 6) {
    const p = G.preds[cur].slice().sort((a, b) => G.pos[b.from] - G.pos[a.from])[0];
    if (!p) break;
    trail.unshift({ id: p.from, via: p.label });
    cur = p.from;
  }
  const earlier = G.ancestors(id).size - trail.length;
  const next = G.succs[id];
  const echoes = D.edges.filter((e) => e.kind === 'callback' && (e.from === id || e.to === id));

  const goto = (nid) => () => { selectNode(nid, true); };
  const paras = (D.paragraphs || []);

  $('#drawer-body').replaceChildren(...[
    h('div', { class: 'ty', style: { color: typeColor(n.type) } }, `${TL(n.type)} · step ${i + 1} of ${G.order.length} · §${D.sections.findIndex((s) => s.id === n.section) + 1} ${D.sections.find((s) => s.id === n.section)?.title || ''}`),
    h('h2', {}, n.headline),
    h('p', {}, n.detail),
    n.how && h('p', { class: 'how' }, h('b', {}, 'How: '), n.how),
    n.plain && h('p', { class: 'plain big' }, h('b', {}, '☀ In plain words'), n.plain),
    n.steps?.length > 0 && h('h4', {}, 'Step by step'),
    n.steps?.length > 0 && seqDiagram(n.steps),

    n.who.length > 0 && h('h4', {}, isProject() ? 'Parts involved' : "Who's in this step"),
    n.who.length > 0 && h('div', { class: 'persons' }, n.who.map((w) => {
      const c = G.cast[w];
      return h('div', { class: 'p' }, h('b', { onclick: () => pin('cast', w), title: 'Show every step with them' }, c.name), ' ', h('span', {}, `— ${c.who} `), h('div', {}, h('i', {}, c.role)));
    })),
    n.concepts.length > 0 && h('h4', {}, isProject() ? 'Jargon in this step' : 'Key ideas used'),
    n.concepts.length > 0 && h('div', { class: 'persons' }, n.concepts.map((cid) => {
      const c = G.concepts[cid];
      return h('div', { class: 'p' }, h('b', { onclick: () => pin('concept', cid) }, c.term), ' ', h('span', {}, `— ${c.meaning}`));
    })),

    h('h4', {}, 'How we got here'),
    h('ul', { class: 'trail' },
      earlier > 0 && h('li', { style: { '--c': 'var(--rule)' }, onclick: goto(G.order[0]) }, h('i', {}, `…${earlier} earlier step${earlier === 1 ? '' : 's'} (start at the beginning)`)),
      trail.map((t) => h('li', { style: { '--c': typeColor(G.byId[t.id].type) }, onclick: goto(t.id) }, G.byId[t.id].headline, h('span', { class: 'via' }, `↓ ${t.via}`))),
      h('li', { class: 'me', style: { '--c': typeColor(n.type) } }, n.headline)),

    next.length > 0 && h('h4', {}, 'Where it leads'),
    next.length > 0 && h('ul', { class: 'trail' }, next.map((e) => h('li', { style: { '--c': typeColor(G.byId[e.to].type) }, onclick: goto(e.to) },
      h('span', { class: 'via' }, `${e.label} →`), G.byId[e.to].headline))),

    echoes.length > 0 && h('h4', {}, isProject() ? 'Related steps' : 'Echoes elsewhere in the essay'),
    echoes.length > 0 && h('ul', { class: 'trail' }, echoes.map((e) => {
      const other = e.from === id ? e.to : e.from;
      return h('li', { style: { '--c': 'var(--accent)' }, onclick: goto(other) }, h('span', { class: 'via' }, e.label), G.byId[other].headline);
    })),

    isProject() && n.paras.length > 0 && h('h4', {}, 'In the files'),
    isProject() && n.paras.length > 0 && h('div', { class: 'files' }, n.paras.map((p) => {
      const s = D.sources[p - 1];
      return h('details', { class: 'file' }, h('summary', {}, '📄 ', s.name, ' ', s.url && h('a', { href: s.url, target: '_blank', rel: 'noopener', onclick: (e) => e.stopPropagation() }, 'open ↗')),
        h('pre', {}, s.text.slice(0, 3000) + (s.text.length > 3000 ? '\n…' : '')));
    })),
    !isProject() && n.paras.length > 0 && paras.length > 0 && h('details', { class: 'src', open: true },
      h('summary', {}, h('h4', { style: { display: 'inline' } }, `In the essay (¶${n.paras.join(', ')})`)),
      n.paras.map((p) => h('p', {}, h('sup', {}, p), paras[p - 1]))),

    h('div', { class: 'nextbtns' },
      i > 0 && h('button', { class: 'ghost small', onclick: goto(G.order[i - 1]) }, '← Previous step'),
      i < G.order.length - 1 && h('button', { class: 'primary small', onclick: goto(G.order[i + 1]) }, 'Next step →'))].filter(Boolean));

  const dr = $('#drawer');
  const wasHidden = dr.hidden;
  dr.hidden = false;
  dr.scrollTop = 0;
  if (wasHidden) requestAnimationFrame(drawEdges);
  applyFocus();
}

// A tiny sequence diagram: who does what, in order, with hand-offs between parts.
const ACTOR_COLORS = ['#3a8fd6', '#4f9a3a', '#e8743b', '#9b72cf', '#1fa3a0', '#e5534b', '#8a5a33', '#c79a16'];
function seqDiagram(steps) {
  const actors = [...new Set(steps.map((s) => s.actor))];
  const color = (a) => ACTOR_COLORS[actors.indexOf(a) % ACTOR_COLORS.length];
  const nameOf = (a) => G.cast[a]?.name || a;
  return h('ol', { class: 'seq' }, steps.map((s, k) => {
    const handoff = k > 0 && steps[k - 1].actor !== s.actor;
    return h('li', { style: { '--a': color(s.actor) } },
      handoff && h('div', { class: 'handoff' }, `↳ handed to ${nameOf(s.actor)}`),
      h('div', { class: 'seq-row' },
        h('span', { class: 'seq-n' }, k + 1),
        h('span', { class: 'seq-actor', title: G.cast[s.actor]?.who || '', onclick: G.cast[s.actor] ? () => pin('cast', s.actor) : null }, `${KIND_ICON[G.cast[s.actor]?.kind] || '•'} ${nameOf(s.actor)}`),
        h('span', { class: 'seq-act' }, s.action)));
  }));
}

/* ---------- architecture view (projects) ---------- */

const ARCH_LAYERS = [['person', 'People who use or build it'], ['component', 'This project’s own parts'], ['service', 'Outside services it talks to'], ['data', 'Where information is kept'], ['library', 'Other projects it is built on'], ['tool', 'Tools for building & testing']];
let archEls = [];

// Saves the open map (examples keep only their glossary, in a side slot).
// Each map remembers its own id, so work that finishes in the background (word lists, stories)
// is saved to the map it belongs to, not to whichever map happens to be open by then.
const MAP_ID = new WeakMap();
function saveMap(d) {
  const id = MAP_ID.get(d);
  if (!id) return;
  if (id.startsWith('ex:')) { try { localStorage.setItem(`essayflow.gloss.${id}`, JSON.stringify({ glossary: d.glossary, glossaryFor: d.glossaryFor })); } catch {} }
  else store.put(id, d);
}

function setView(v) {
  S.view = v;
  $$('#viewtog button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $('#canvas').hidden = v !== 'flow';
  $('#arch').hidden = v !== 'arch';
  $('#uc').hidden = v !== 'uc';
  $('.side').classList.toggle('uc-mode', v === 'uc');
  $('.tools').style.visibility = v === 'flow' ? '' : 'hidden';
  if (v !== 'uc') stopUsecases();
  if (v === 'uc') {
    if (S.walk >= 0) stopWalk();
    $('#drawer').hidden = true;
    $('#m-sections').style.visibility = 'hidden';
    renderUsecases({ D, G, h, KIND_ICON, mapId: S.mapId, isActive: () => S?.view === 'uc', save: saveMap, onStories: () => ensureGlossary(D, saveMap) });
    return;
  }
  $('#m-sections').style.visibility = v === 'flow' ? '' : 'hidden';
  if (v === 'arch') {
    if (S.walk >= 0) stopWalk();
    renderArch();
  } else requestAnimationFrame(drawEdges);
  // The first time a wide view is shown, start in its middle (it can't be measured while hidden).
  if (!(S.centred ||= new Set()).has(v)) {
    S.centred.add(v);
    requestAnimationFrame(() => { const c = v === 'arch' ? $('#arch') : $('#canvas'); c.scrollLeft = Math.max(0, (c.scrollWidth - c.clientWidth) / 2); });
  }
}

function renderArch() {
  const wrap = $('#arch-flow');
  wrap.replaceChildren(h('div', { class: 'arch-hint' }, 'Point at any box to see what it connects to. Click it for the full explanation.'), ...ARCH_LAYERS.filter(([k]) => D.cast.some((c) => c.kind === k)).map(([k, title]) =>
    h('div', { class: 'layer' }, h('div', { class: 'layer-title' }, `${KIND_ICON[k]} ${title}`),
      h('div', { class: 'layer-row' }, D.cast.filter((c) => c.kind === k).map((c) =>
        h('div', { class: `abox k-${k}`, 'data-cast': c.id }, h('b', {}, c.name), h('span', {}, c.who)))))));
  requestAnimationFrame(drawArch);
}

function drawArch() {
  const svg = $('#arch-edges'), labels = $('#arch-labels'), stage = $('#arch-stage');
  const sr = stage.getBoundingClientRect();
  svg.setAttribute('width', stage.scrollWidth);
  svg.setAttribute('height', stage.scrollHeight);
  svg.replaceChildren(defs());
  labels.replaceChildren();
  archEls = [];
  const z = S.zoom; S.zoom = 1; // the architecture view is not zoomed
  for (const l of D.links || []) {
    const a = $(`.abox[data-cast="${l.from}"]`), b = $(`.abox[data-cast="${l.to}"]`);
    if (!a || !b) continue;
    const A = box(a, sr), B = box(b, sr);
    let d, lx, ly;
    if (Math.abs(A.cy - B.cy) < 10) { // same layer: arc over the top
      const top = Math.min(A.y, B.y) - 30 - Math.min(60, Math.abs(A.cx - B.cx) * 0.08);
      d = `M${A.cx},${A.y} C${A.cx},${top} ${B.cx},${top} ${B.cx},${B.y}`;
      lx = (A.cx + B.cx) / 2; ly = bez(A.y, top, top, B.y, 0.5);
    } else {
      const [y1, y2] = A.cy < B.cy ? [A.b, B.y] : [A.y, B.b];
      const dy = y2 - y1;
      d = `M${A.cx},${y1} C${A.cx},${y1 + dy * 0.5} ${B.cx},${y2 - dy * 0.5} ${B.cx},${y2}`;
      lx = (A.cx + B.cx) / 2; ly = (y1 + y2) / 2;
    }
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'edge');
    path.setAttribute('marker-end', 'url(#arr-base)');
    svg.append(path);
    const lbl = h('div', { class: 'lbl', style: { left: `${lx}px`, top: `${ly}px` } }, l.label);
    labels.append(lbl);
    archEls.push({ l, path, lbl });
  }
  S.zoom = z;
}

function focusArch(id) {
  const near = new Set(id ? [id] : []);
  for (const { l, path, lbl } of archEls) {
    const hot = !!id && (l.from === id || l.to === id);
    if (hot) { near.add(l.from); near.add(l.to); }
    path.classList.toggle('hot', hot);
    path.classList.toggle('dim', !!id && !hot);
    path.setAttribute('marker-end', `url(#arr-${hot ? 'hot' : 'base'})`);
    lbl.classList.toggle('hot', hot);
    lbl.classList.toggle('dim', !!id && !hot);
  }
  $$('.abox').forEach((el) => { el.classList.toggle('dim', !!id && !near.has(el.dataset.cast)); el.classList.toggle('hit', el.dataset.cast === id); });
}

function openPart(id) {
  const c = G.cast[id];
  const out = (D.links || []).filter((l) => l.from === id), inn = (D.links || []).filter((l) => l.to === id);
  const steps = D.nodes.filter((n) => n.who.includes(id));
  const toStep = (nid) => () => { setView('flow'); selectNode(nid, true); };
  $('#drawer-body').replaceChildren(...[
    h('div', { class: 'ty', style: { color: 'var(--leaf)' } }, `${KIND_ICON[c.kind] || ''} ${({ person: 'Person', component: 'Part of this project', service: 'Outside service', data: 'Where data lives', library: 'Built on', tool: 'Tool' })[c.kind] || c.kind}`),
    h('h2', {}, c.name),
    h('p', {}, c.who),
    h('p', { class: 'plain big' }, h('b', {}, 'Its job'), c.role),
    out.length > 0 && h('h4', {}, 'It connects to'),
    out.length > 0 && h('ul', { class: 'trail' }, out.map((l) => h('li', { onclick: () => openPart(l.to) }, h('span', { class: 'via' }, `${l.label} →`), G.cast[l.to].name))),
    inn.length > 0 && h('h4', {}, 'These connect to it'),
    inn.length > 0 && h('ul', { class: 'trail' }, inn.map((l) => h('li', { onclick: () => openPart(l.from) }, G.cast[l.from].name, h('span', { class: 'via' }, `→ ${l.label}`)))),
    steps.length > 0 && h('h4', {}, `Shows up in ${steps.length} step${steps.length === 1 ? '' : 's'} of the story`),
    steps.length > 0 && h('ul', { class: 'trail' }, steps.map((n) => h('li', { style: { '--c': typeColor(n.type) }, onclick: toStep(n.id) }, n.headline))),
  ].filter(Boolean));
  $('#drawer').hidden = false;
  $('#drawer').scrollTop = 0;
  requestAnimationFrame(drawArch);
}

function closeDrawer() {
  S.sel = null;
  $('#drawer').hidden = true;
  requestAnimationFrame(drawEdges);
  applyFocus();
}

function selectNode(id, scroll) {
  if (S.walk >= 0) { S.walk = G.pos[id]; updateWalker(); }
  const n = G.byId[id];
  if (S.folded.has(n.section)) { S.folded.delete(n.section); renderFlow(); }
  openDrawer(id);
  if (scroll) scrollToNode(id);
}

function scrollToNode(id) {
  const el = $(`.node[data-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

/* ---------- pin / walk / fold / zoom ---------- */

function pin(kind, id) {
  S.pin = S.pin && S.pin.kind === kind && S.pin.id === id ? null : { kind, id };
  const bar = $('#pinbar');
  if (S.pin) {
    const name = kind === 'cast' ? G.cast[id].name : G.concepts[id].term;
    const key = kind === 'cast' ? 'who' : 'concepts';
    const steps = D.nodes.filter((n) => n[key].includes(id));
    // Unfold sections that hide pinned steps.
    let changed = false;
    steps.forEach((n) => { if (S.folded.delete(n.section)) changed = true; });
    if (changed) renderFlow();
    bar.replaceChildren(`Showing the ${steps.length} step${steps.length === 1 ? '' : 's'} with ${name}`,
      h('button', { onclick: () => cycleThrough(steps) }, 'Jump to next'),
      h('button', { onclick: () => pin(kind, id) }, 'Clear ×'));
    bar.hidden = false;
    S.pinCursor = -1;
    if (steps[0]) scrollToNode(steps[0].id);
  } else bar.hidden = true;
  applyFocus();
}

function cycleThrough(steps) {
  S.pinCursor = (S.pinCursor + 1) % steps.length;
  scrollToNode(steps[S.pinCursor].id);
}

function startWalk(at = 0) {
  S.pin = null; $('#pinbar').hidden = true;
  S.search = ''; $('#search').value = '';
  S.walk = at;
  $('#walker').hidden = false;
  $('#btn-walk').textContent = '■ Stop walk';
  stepWalk(0);
}

function stopWalk() {
  S.walk = -1;
  $('#walker').hidden = true;
  $('#btn-walk').textContent = '▶ Walk through';
  applyFocus();
}

function stepWalk(delta) {
  S.walk = Math.max(0, Math.min(G.order.length - 1, S.walk + delta));
  updateWalker();
  selectNode(G.order[S.walk], true);
}

function updateWalker() {
  const pct = ((S.walk + 1) / G.order.length) * 100;
  $('#walk-pos').replaceChildren(`Step ${S.walk + 1} of ${G.order.length}`, h('div', { class: 'bar' }, h('i', { style: { width: `${pct}%` } })));
  $('#walk-prev').disabled = S.walk === 0;
  $('#walk-next').textContent = S.walk === G.order.length - 1 ? 'The end ✓' : 'Next →';
}

function toggleFold(secId) {
  if (S.folded.has(secId)) S.folded.delete(secId); else S.folded.add(secId);
  renderFlow();
}

function goToSection(secId) {
  if (S.folded.has(secId)) { S.folded.delete(secId); renderFlow(); }
  $(`.band[data-sec="${secId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function setZoom(z) {
  const canvas = $('#canvas');
  const old = S.zoom || 1;
  z = Math.max(0.4, Math.min(1.6, Math.round(z * 100) / 100));
  const cx = (canvas.scrollLeft + canvas.clientWidth / 2) / old, cy = (canvas.scrollTop + canvas.clientHeight / 2) / old;
  S.zoom = z;
  $('#stage').style.zoom = z;
  $('#zoom-val').textContent = `${Math.round(z * 100)}%`;
  canvas.scrollLeft = cx * z - canvas.clientWidth / 2;
  canvas.scrollTop = cy * z - canvas.clientHeight / 2;
  requestAnimationFrame(drawEdges);
}

/* ---------- tooltips ---------- */

function showTip(target, title, body) {
  const tip = $('#tip');
  tip.replaceChildren(h('b', {}, title), body);
  tip.hidden = false;
  const r = target.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = `${Math.min(window.innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2))}px`;
  tip.style.top = `${r.top - th - 8 < 8 ? r.bottom + 8 : r.top - th - 8}px`;
}
const hideTip = () => { $('#tip').hidden = true; };

/* ---------- event wiring ---------- */

function on(el, ev, fn, opts) { el.addEventListener(ev, fn, opts); cleanup.push(() => el.removeEventListener(ev, fn, opts)); }

function wireMap() {
  const flow = $('#flow'), canvas = $('#canvas');

  on(flow, 'mouseover', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) {
      if (chip.dataset.cast) { const c = G.cast[chip.dataset.cast]; showTip(chip, c.name, `${c.who} — ${c.role}`); }
      else { const c = G.concepts[chip.dataset.concept]; showTip(chip, c.term, c.meaning); }
    } else hideTip();
    const node = e.target.closest('.node');
    const id = node && !chip ? node.dataset.id : null;
    if (id !== S.hover && S.walk < 0) { S.hover = id; applyFocus(); }
  });
  on(flow, 'mouseleave', () => { hideTip(); if (S.hover) { S.hover = null; applyFocus(); } });

  on(flow, 'click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) { e.stopPropagation(); hideTip(); return pin(chip.dataset.cast ? 'cast' : 'concept', chip.dataset.cast || chip.dataset.concept); }
    const fold = e.target.closest('[data-fold]');
    if (fold) return toggleFold(fold.dataset.fold);
    const node = e.target.closest('.node');
    if (node) { S.hover = null; selectNode(node.dataset.id, false); }
  });

  // Side panel: hover previews, click pins.
  for (const list of [$('#cast'), $('#concepts')]) {
    on(list, 'mouseover', (e) => {
      const it = e.target.closest('.who');
      if (!it || S.pin || S.walk >= 0) return;
      const kind = it.dataset.cast ? 'cast' : 'concept', id = it.dataset.cast || it.dataset.concept;
      const key = kind === 'cast' ? 'who' : 'concepts';
      const set = new Set(D.nodes.filter((n) => n[key].includes(id)).map((n) => n.id));
      $$('#flow .node').forEach((el) => { el.classList.toggle('dim', !set.has(el.dataset.id)); el.classList.toggle('hit', set.has(el.dataset.id)); });
    });
    on(list, 'mouseleave', () => applyFocus());
    on(list, 'click', (e) => {
      const it = e.target.closest('.who');
      if (it) pin(it.dataset.cast ? 'cast' : 'concept', it.dataset.cast || it.dataset.concept);
    });
  }
  $$('.stab').forEach((t) => on(t, 'click', () => {
    $$('.stab').forEach((x) => x.classList.toggle('active', x === t));
    $('#cast').hidden = t.dataset.stab !== 'cast';
    $('#concepts').hidden = t.dataset.stab !== 'concepts';
    $('#side-hint').textContent = t.dataset.stab === 'cast'
      ? "Hover a name to see every step it appears in. Click to pin."
      : 'Terms the essay leans on. Hover to light up where each is used; click to pin.';
  }));

  on($('#legend'), 'click', (e) => {
    const b = e.target.closest('button[data-type]');
    if (!b) return;
    const t = b.dataset.type;
    if (S.typesOff.has(t)) S.typesOff.delete(t); else S.typesOff.add(t);
    b.classList.toggle('off', S.typesOff.has(t));
    applyFocus();
  });

  $$('#viewtog button').forEach((b) => on(b, 'click', () => setView(b.dataset.view)));
  const arch = $('#arch');
  on(arch, 'mouseover', (e) => { const b = e.target.closest('.abox'); focusArch(b ? b.dataset.cast : null); });
  on(arch, 'mouseleave', () => focusArch(null));
  on(arch, 'click', (e) => { const b = e.target.closest('.abox'); if (b) openPart(b.dataset.cast); });

  on($('#search'), 'input', (e) => { S.search = e.target.value.trim(); applyFocus(); });
  on($('#search'), 'keydown', (e) => {
    if (e.key === 'Enter') { const first = D.nodes.find((n) => S.focus?.nodes?.has(n.id)); if (first) scrollToNode(first.id); }
    if (e.key === 'Escape') { e.target.value = ''; S.search = ''; e.target.blur(); applyFocus(); }
  });
  on($('#btn-walk'), 'click', () => (S.walk >= 0 ? stopWalk() : startWalk(S.sel ? G.pos[S.sel] : 0)));
  on($('#walk-prev'), 'click', () => stepWalk(-1));
  on($('#walk-next'), 'click', () => (S.walk === G.order.length - 1 ? stopWalk() : stepWalk(1)));
  on($('#walk-exit'), 'click', stopWalk);
  on($('#btn-compact'), 'click', toggleCompact);
  on($('#zoom-in'), 'click', () => setZoom(S.zoom + 0.1));
  on($('#zoom-out'), 'click', () => setZoom(S.zoom - 0.1));
  on($('#drawer-close'), 'click', () => { if (S.walk >= 0) stopWalk(); closeDrawer(); });

  // Ctrl/⌘ + wheel zooms; dragging the background pans.
  on(canvas, 'wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(S.zoom * (e.deltaY < 0 ? 1.08 : 0.93)); } }, { passive: false });
  let drag = null;
  on(canvas, 'mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('.node, .chip, .band-head, .folded')) return;
    drag = { x: e.clientX, y: e.clientY, l: canvas.scrollLeft, t: canvas.scrollTop };
    canvas.classList.add('dragging');
  });
  on(window, 'mousemove', (e) => { if (drag) { canvas.scrollLeft = drag.l - (e.clientX - drag.x); canvas.scrollTop = drag.t - (e.clientY - drag.y); } });
  on(window, 'mouseup', () => { drag = null; canvas.classList.remove('dragging'); });

  let rt;
  on(window, 'resize', () => { clearTimeout(rt); rt = setTimeout(() => (S.view === 'arch' ? drawArch() : drawEdges()), 120); });

  on(document, 'keydown', (e) => {
    if (!e.target.matches('input, textarea') && S.view === 'uc') return ucKey(e);
    if (e.target.matches('input, textarea') || S.view === 'arch') { if (e.key === 'Escape' && S.view === 'arch') closeDrawer(); return; }
    const k = e.key;
    if (k === 'Escape') {
      if (S.walk >= 0) stopWalk();
      else if (S.pin) pin(S.pin.kind, S.pin.id);
      else if (S.sel) closeDrawer();
    } else if (k === 'ArrowRight' || k === 'j') {
      e.preventDefault();
      if (S.walk >= 0) stepWalk(1); else selectNode(G.order[S.sel ? Math.min(G.order.length - 1, G.pos[S.sel] + 1) : 0], true);
    } else if (k === 'ArrowLeft' || k === 'k') {
      e.preventDefault();
      if (S.walk >= 0) stepWalk(-1); else if (S.sel) selectNode(G.order[Math.max(0, G.pos[S.sel] - 1)], true);
    } else if (k === '/') { e.preventDefault(); $('#search').focus(); }
    else if (k === 'w') S.walk >= 0 ? stopWalk() : startWalk(S.sel ? G.pos[S.sel] : 0);
    else if (k === 'c') toggleCompact();
    else if (k === '+' || k === '=') setZoom(S.zoom + 0.1);
    else if (k === '-') setZoom(S.zoom - 0.1);
  });
}

function toggleCompact() {
  S.compact = !S.compact;
  $('#canvas').classList.toggle('compact', S.compact);
  $('#btn-compact').classList.toggle('on', S.compact);
  requestAnimationFrame(drawEdges);
}

route();
