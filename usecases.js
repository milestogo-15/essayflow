// "Use cases" view for projects: follow one person through the system, then multiply it.
// Exposes renderUsecases(ctx) where ctx gives access to the current map and helpers from app.js.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

let ctx = null;      // { D, G, h, KIND_ICON, save }
let UC = null;       // { i, b, playing }
let timer = null, swarm = [], counterAnim = null;

export function renderUsecases(context) {
  ctx = context;
  const body = $('#uc-body');
  stopAll();
  if (!ctx.D.usecases?.length || !ctx.D.characters) return body.replaceChildren();
  if (!UC || UC.mapId !== ctx.mapId) UC = { mapId: ctx.mapId, i: 0, b: 0 };
  const { h } = ctx;
  body.replaceChildren(...[
    primer(),
    originPanel(),
    h('div', { class: 'uc-intro' },
      h('h2', {}, 'Pick a real-life situation'),
      h('p', {}, 'Follow one person, step by step. Then multiply it to real-world size and see what this project solves.')),
    h('div', { class: 'uc-picks' }, ctx.D.usecases.map((u, k) =>
      h('button', { class: `uc-pick${k === UC.i ? ' on' : ''}`, onclick: () => { UC.i = k; UC.b = 0; renderUsecases(ctx); } },
        h('span', { class: 'e' }, u.emoji),
        h('b', {}, u.title, u.kind === 'origin' && h('em', { class: 'real' }, '⭐ Real story')),
        h('small', {}, u.persona)))),
    h('div', { class: 'uc-stage', id: 'uc-stage' }),
    dictionary(),
  ].filter(Boolean));
  buildStage(ctx.D.usecases[UC.i]);
}

export function stopUsecases() { stopAll(); }

export function ucKey(e) {
  if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); step(1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
}

/* ---------- the stage ---------- */

function beatsOf(u) {
  return [
    ...u.journey.map((j, k) => ({ t: 'step', k })),
    { t: 'scale' },
    ...u.scale.pressures.flatMap((p, k) => [{ t: 'problem', k }, { t: 'solution', k }]),
    { t: 'end' },
  ];
}

const charOf = (a) => (ctx.D.characters || []).find((c) => c.id === a);
const nameOf = (a) => charOf(a)?.nickname || ctx.G.cast[a]?.name || a;
const iconOf = (a) => charOf(a)?.emoji || ctx.KIND_ICON[ctx.G.cast[a]?.kind] || '⚙️';
const techShort = (a) => (charOf(a)?.tech || '').split(/\s[—–(-]\s?|\(/)[0].trim();
const fmt = (n) => Math.round(n).toLocaleString();

function buildStage(u) {
  const { h } = ctx;
  const actors = [...new Set(u.journey.map((j) => j.actor))];
  const stage = $('#uc-stage');
  stage.replaceChildren(
    h('div', { class: 'uc-goal' }, h('span', { class: 'big' }, u.emoji), h('div', {}, h('b', {}, u.persona), h('div', {}, `wants to ${u.goal.charAt(0).toLowerCase()}${u.goal.slice(1)}`))),
    u.before && h('div', { class: 'uc-before' }, h('b', {}, '⏪ Before: '), u.before),
    h('div', { class: 'uc-lane-wrap' },
      h('div', { class: 'uc-lane', id: 'uc-lane' },
        actors.map((a, k) => h('div', { class: 'station', 'data-actor': a, title: charOf(a)?.bridge || '', style: { '--d': `${k * 80}ms` } },
          h('div', { class: 'kiosk' }, h('span', {}, iconOf(a)), h('i', { class: 'badge' })),
          h('b', {}, nameOf(a)),
          techShort(a) && h('small', { class: 'tech' }, `🔧 ${techShort(a)}`))),
        h('div', { class: 'traveler', id: 'uc-traveler' }, u.emoji),
        h('div', { class: 'swarm', id: 'uc-swarm' }))),
    h('div', { class: 'uc-counter', id: 'uc-counter', hidden: true }, h('span', { class: 'num' }, '0'), h('span', { class: 'unit' }, ` ${u.scale.unit}`)),
    h('div', { class: 'uc-narr', id: 'uc-narr' }),
    h('div', { class: 'uc-controls' },
      h('button', { class: 'ghost', id: 'uc-back', onclick: () => step(-1) }, '← Back'),
      h('div', { class: 'uc-dots', id: 'uc-dots' }),
      h('button', { class: 'ghost', id: 'uc-play', onclick: togglePlay }, '▶ Auto-play'),
      h('button', { class: 'primary', id: 'uc-next', onclick: () => step(1) }, 'Next →')));
  $('#uc-dots').replaceChildren(...beatsOf(u).map((b, k) => h('i', { class: `t-${b.t}`, onclick: () => { UC.b = k; show(); } })));
  requestAnimationFrame(show);
}

function step(d) {
  const u = ctx.D.usecases[UC.i];
  const n = beatsOf(u).length;
  UC.b = Math.max(0, Math.min(n - 1, UC.b + d));
  show();
  if (UC.b === n - 1) stopPlay();
}

function togglePlay() {
  if (timer) return stopPlay();
  const u = ctx.D.usecases[UC.i];
  if (UC.b >= beatsOf(u).length - 1) UC.b = 0, show();
  $('#uc-play').textContent = '⏸ Pause';
  timer = setInterval(() => step(1), 3600);
}
function stopPlay() { clearInterval(timer); timer = null; const b = $('#uc-play'); if (b) b.textContent = '▶ Auto-play'; }
function stopAll() { stopPlay(); stopSwarm(); cancelAnimationFrame(counterAnim); }

// Renders the scene for the current beat. Deterministic, so Back works.
function show() {
  const { h } = ctx;
  const u = ctx.D.usecases[UC.i];
  const beats = beatsOf(u);
  const beat = beats[UC.b];
  const scaleAt = beats.findIndex((b) => b.t === 'scale');
  const lastStep = u.journey.length - 1;

  // traveler
  const k = beat.t === 'step' ? beat.k : lastStep;
  moveTraveler(u.journey[k].actor, beat.t !== 'step');
  $$('.station').forEach((s) => s.classList.toggle('visited', u.journey.slice(0, k + 1).some((j) => j.actor === s.dataset.actor)));
  $$('.station').forEach((s) => s.classList.toggle('here', beat.t === 'step' && s.dataset.actor === u.journey[k].actor));

  // swarm + counter
  const scaled = UC.b >= scaleAt;
  if (scaled && !swarm.length) startSwarm(u);
  if (!scaled) stopSwarm();
  const counter = $('#uc-counter');
  counter.hidden = !scaled;
  if (beat.t === 'scale') countUp(u.scale.count);
  else if (scaled) $('.num', counter).textContent = fmt(u.scale.count);

  // heat: stations under pressure glow red until their fix is shown
  const revealed = beats.slice(0, UC.b + 1);
  const hot = new Set(), cool = new Set();
  for (const b of revealed) {
    const p = u.scale.pressures[b.k];
    if (b.t === 'problem') p.actors.forEach((a) => hot.add(a));
    if (b.t === 'solution') p.actors.forEach((a) => { hot.delete(a); cool.add(a); });
  }
  if (beat.t === 'scale') actorsOf(u).forEach((a) => hot.add(a));
  $$('.station').forEach((s) => {
    s.classList.toggle('hot', hot.has(s.dataset.actor));
    s.classList.toggle('cool', cool.has(s.dataset.actor) && !hot.has(s.dataset.actor));
  });
  $('#uc-lane').classList.toggle('stressed', beat.t === 'scale' || beat.t === 'problem');

  // narration
  const narr = $('#uc-narr');
  narr.className = `uc-narr t-${beat.t}`;
  if (beat.t === 'step') {
    const j = u.journey[beat.k];
    narr.replaceChildren(
      h('div', { class: 'kicker' }, `Step ${beat.k + 1} of ${u.journey.length} · ${iconOf(j.actor)} ${nameOf(j.actor)}`),
      h('div', { class: 'say' }, j.action),
      h('div', { class: 'plainline' }, '☀ ', j.plain),
      j.tech && h('div', { class: 'techline' }, h('b', {}, '🔧 What engineers call this: '), j.tech));
  } else if (beat.t === 'scale') {
    narr.replaceChildren(
      h('div', { class: 'kicker' }, '× Now multiply it'),
      h('div', { class: 'say big' }, u.scale.headline),
      h('div', { class: 'plainline' }, 'One person was easy. What happens when everyone shows up at once? Press Next to see what would break — and how this project copes.'));
  } else if (beat.t === 'problem') {
    const p = u.scale.pressures[beat.k];
    narr.replaceChildren(
      h('div', { class: 'kicker' }, `🔥 Problem ${beat.k + 1} of ${u.scale.pressures.length}`),
      h('div', { class: 'say' }, p.problem),
      h('div', { class: 'without' }, h('b', {}, 'Without a fix: '), p.without));
  } else if (beat.t === 'solution') {
    const p = u.scale.pressures[beat.k];
    narr.replaceChildren(
      h('div', { class: 'kicker' }, `✅ How ${ctx.D.title.split('/').pop()} handles it`),
      h('div', { class: 'say' }, p.solution),
      h('div', { class: 'plainline' }, '☀ ', p.plain),
      p.tech && h('div', { class: 'techline' }, h('b', {}, '🔧 What engineers call this: '), p.tech),
      p.actors.length > 0 && h('div', { class: 'who-fixes' }, p.actors.map((a) => h('span', {}, `${iconOf(a)} ${nameOf(a)}`))));
  } else {
    const others = ctx.D.usecases.map((x, i) => ({ x, i })).filter((o) => o.i !== UC.i);
    narr.replaceChildren(
      h('div', { class: 'kicker' }, '🎉 What this shows'),
      h('div', { class: 'say' }, u.solves),
      h('div', { class: 'without' }, h('b', {}, '⚠ Keep in mind: '), u.watchout),
      others.length > 0 && h('div', { class: 'next-cases' }, 'Try another: ', others.map((o) =>
        h('button', { class: 'ghost small', onclick: () => { UC.i = o.i; UC.b = 0; renderUsecases(ctx); } }, `${o.x.emoji} ${o.x.title}`))));
  }
  narr.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });

  $('#uc-back').disabled = UC.b === 0;
  $('#uc-next').textContent = beat.t === 'step' && beat.k === lastStep ? `× Multiply by ${fmt(u.scale.count)} →`
    : beat.t === 'end' ? 'The end ✓' : beat.t === 'problem' ? 'How is it solved? →' : 'Next →';
  $('#uc-next').disabled = beat.t === 'end';
  $$('#uc-dots i').forEach((d, i) => { d.classList.toggle('on', i === UC.b); d.classList.toggle('past', i < UC.b); });
}

function actorsOf(u) { return [...new Set(u.journey.map((j) => j.actor))]; }

function centerOf(actor) {
  const lane = $('#uc-lane'), st = $(`.station[data-actor="${CSS.escape(actor)}"] .kiosk`);
  if (!lane || !st) return { x: 0, y: 0 };
  const lr = lane.getBoundingClientRect(), r = st.getBoundingClientRect();
  return { x: r.left - lr.left + r.width / 2, y: r.top - lr.top + r.height / 2 };
}

function moveTraveler(actor, faded) {
  const t = $('#uc-traveler');
  const c = centerOf(actor);
  t.style.transform = `translate(${c.x - 22}px, ${c.y - 70}px)`;
  t.classList.toggle('faded', faded);
}

function startSwarm(u) {
  const lane = $('#uc-swarm');
  const pts = u.journey.map((j) => centerOf(j.actor));
  const frames = pts.map((p) => ({ transform: `translate(${p.x - 7}px, ${p.y - 7}px)` }));
  for (let i = 0; i < 46; i++) {
    const dot = document.createElement('i');
    dot.textContent = i % 5 === 0 ? u.emoji : '';
    if (i % 5 === 0) dot.className = 'em';
    const jitter = () => (Math.random() - 0.5) * 34;
    const fr = frames.map((f, k) => ({ transform: `translate(${pts[k].x - 7 + jitter()}px, ${pts[k].y - 7 + jitter()}px)` }));
    lane.append(dot);
    swarm.push(dot.animate(fr, { duration: 2200 + Math.random() * 1600, iterations: Infinity, delay: -Math.random() * 3000, easing: 'ease-in-out' }));
  }
}
function stopSwarm() {
  swarm.forEach((a) => a.cancel());
  swarm = [];
  const s = $('#uc-swarm');
  if (s) s.replaceChildren();
}

function countUp(target) {
  cancelAnimationFrame(counterAnim);
  const el = $('#uc-counter .num');
  const t0 = performance.now(), dur = 1600;
  const tick = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    el.textContent = fmt(target * (1 - Math.pow(1 - p, 3)));
    if (p < 1) counterAnim = requestAnimationFrame(tick);
  };
  counterAnim = requestAnimationFrame(tick);
}

/* ---------- "Start here": the foundation words, in order, before anything else ---------- */

let primerBusy = false;

function primer() {
  const { h } = ctx;
  const D = ctx.D;
  if (!D.primer) {
    if (document.documentElement.hasAttribute('data-showcase')) return null;
    loadPrimer(D);
    return h('section', { class: 'primer' },
      h('div', { class: 'primer-head' }, h('span', { class: 'big' }, '🧒'),
        h('div', {}, h('h2', {}, 'Start here: the basics'), h('p', { class: 'sub' }, 'Writing a short beginner’s guide to the words used below…'))));
  }
  return h('details', { class: 'primer', open: true },
    h('summary', {}, h('span', { class: 'big' }, '🧒'),
      h('div', {}, h('h2', {}, 'Start here: the basics'),
        h('p', { class: 'sub' }, `New to tech? Read these ${D.primer.length} first — each one builds on the last.`))),
    h('ol', { class: 'primer-list' }, D.primer.map((b, i) =>
      h('li', {},
        h('div', { class: 'pnum' }, i + 1),
        h('div', { class: 'pbody' },
          h('div', { class: 'pterm' }, h('span', { class: 'e' }, b.emoji), h('b', {}, b.term)),
          h('p', { class: 'plike' }, '💡 Like ', b.like.replace(/^like\s+/i, '').replace(/^./, (c) => c.toLowerCase())),
          h('p', {}, b.what),
          h('p', { class: 'phere' }, '📍 Here: ', b.here))))));
}

async function loadPrimer(D) {
  if (primerBusy) return;
  primerBusy = true;
  try {
    const r = await fetch('/api/primer', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: D.title, characters: D.characters, origin: D.origin, terms: (D.glossary || []).map((t) => t.term) }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    D.primer = data.basics;
    ctx.save(D);
    if (ctx.D === D && ctx.isActive()) renderUsecases(ctx);
  } catch (err) {
    console.warn('Basics not written:', err.message);
  } finally {
    primerBusy = false;
  }
}

/* ---------- the real story, and the plain ↔ tech dictionary ---------- */

function originPanel() {
  const o = ctx.D.origin;
  if (!o?.found) return null;
  const { h } = ctx;
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  return h('section', { class: 'origin' },
    h('div', { class: 'origin-head' },
      h('span', { class: 'big' }, '📜'),
      h('div', {}, h('div', { class: 'kicker' }, 'Why this was built — the real story'),
        h('h2', {}, `${o.builder} built it for ${o.product}`),
        h('p', {}, o.need))),
    h('div', { class: 'origin-flow' },
      h('div', { class: 'ocol before' }, h('h3', {}, '⏪ Before'), h('p', {}, o.before),
        h('ul', {}, o.pains.map((p) => h('li', {}, '🔥 ', p)))),
      h('div', { class: 'oarrow' }, '→'),
      o.rejected.length > 0 && h('div', { class: 'ocol tried' }, h('h3', {}, '🤔 Also considered'),
        h('details', {}, h('summary', {}, `${o.rejected.length} options ruled out`),
          h('ul', {}, o.rejected.map((r) => h('li', {}, h('b', {}, '❌ ', r.option), h('span', {}, r.reason)))))),
      o.rejected.length > 0 && h('div', { class: 'oarrow' }, '→'),
      h('div', { class: 'ocol after' }, h('h3', {}, '✅ After'), h('p', {}, o.after),
        o.switchover && h('p', { class: 'switch' }, '🔁 ', o.switchover),
        o.results.length > 0 && h('div', { class: 'results' }, o.results.map((r) => h('span', {}, r))))),
    o.sources.length > 0 && h('div', { class: 'sources' }, 'Sources: ', o.sources.slice(0, 5).map((u, i) =>
      h('span', {}, i ? ' · ' : '', h('a', { href: u, target: '_blank', rel: 'noopener' }, host(u))))));
}

function dictionary() {
  const chars = ctx.D.characters || [];
  if (!chars.length) return null;
  const { h } = ctx;
  return h('details', { class: 'dict' },
    h('summary', {}, h('h2', {}, `📖 Plain words ↔ tech words (${chars.length})`), h('span', { class: 'sub' }, ' What engineers call each character.')),
    h('div', { class: 'dict-grid' }, chars.map((c) =>
      h('div', { class: 'dict-card' },
        h('div', { class: 'plainside' }, h('span', { class: 'e' }, c.emoji), h('div', {}, h('b', {}, c.nickname), h('small', {}, c.does))),
        h('div', { class: 'link' }, '⇅'),
        h('div', { class: 'techside' }, h('code', {}, c.tech), h('p', {}, c.bridge))))));
}
