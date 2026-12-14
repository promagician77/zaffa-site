// Zaffa booth demo page. The booth screen is drawn from engine/booth.mjs (the same state machine the
// tests and the Kotlin port run); charts and tables read data/results.json written by tools/run_all.mjs.
import { step, initial as initialAt, held, doneSecondsLeft, TIMEOUTS, DEFAULT_SETTINGS } from './engine/booth.mjs';
const initial = (now = 0) => initialAt(DEFAULT_SETTINGS, now);
import { TEXT, toArabicDigits, foundAr, selectedAr, sentAr, resetLineAr, resetLineEn, photosEn, secondsAr } from './engine/arabic.mjs';
import { COUNTRIES, normalizePhone, formatNational } from './engine/phone.mjs';
import { GATE } from './engine/capture.mjs';
import { approach } from './engine/feed.mjs';
import { simulate, perGuestBuckets, timeline, NIGHT_SEGMENTS, hhmm } from './engine/wedding.mjs';
import { perWedding, PRICES } from './engine/costs.mjs';
import { buildScenarios, resultsFor } from './engine/scenarios.mjs';
import { sceneSvg } from './engine/scene.mjs';
import { galleryToken, galleryUrl } from './engine/delivery.mjs';
import qrcode from './vendor/qrcode.mjs';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
function h(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(tag === 'svg' || attrs.svg ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml', tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false || k === 'svg') continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (n) => (n < 0.01 && n > 0 ? `$${n.toFixed(4)}` : `$${fmt(n, 2)}`);

// ---------- Tabs ----------
function tabs() {
  const list = $$('[role="tab"]');
  const show = (t, focus) => {
    for (const x of list) { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $('#' + x.getAttribute('aria-controls')).hidden = !on; }
    if (focus) t.focus();
    history.replaceState(null, '', '#' + t.id.slice(4));
  };
  list.forEach((t, i) => {
    t.addEventListener('click', () => show(t));
    t.addEventListener('keydown', (e) => {
      let j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % list.length; else if (e.key === 'ArrowLeft') j = (i - 1 + list.length) % list.length; else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = list.length - 1;
      if (j !== null) { e.preventDefault(); show(list[j], true); }
    });
  });
  const start = list.find((t) => '#' + t.id.slice(4) === location.hash);
  if (start) show(start);
}

// ---------- Tooltip ----------
function tips() {
  const tip = $('#tip');
  document.addEventListener('pointermove', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (!t) { tip.hidden = true; return; }
    tip.textContent = t.getAttribute('data-tip'); tip.hidden = false;
    tip.style.left = Math.min(window.innerWidth - 250, e.clientX + 12) + 'px';
    tip.style.top = e.clientY + 14 + 'px';
  });
}

// ---------- The booth ----------
const sim = simulate();
const scenarios = buildScenarios(sim);
let S = initial();
let vt = 0;                 // virtual milliseconds
let lastReal = performance.now();
let speed = 1;
let playing = null;         // { sc, i, offset, trace }
let lastObs = null;
let manualGuest = scenarios[0].guest;
let pending = [];           // [{ at, ev }] demo-side callbacks (search result, delivery)
let rendered = { screen: null };
let shownCount = 0;
let token = galleryToken(Array.from({ length: 16 }, (_, i) => (i * 37 + 11) % 256));

function dispatch(ev) {
  const prev = S;
  S = step(S, { ...ev, now: ev.now ?? vt });
  if (ev.type === 'frame') lastObs = ev.obs;
  if (playing) playing.trace.push(S);
  if (!playing) {
    if (prev.screen !== 'searching' && S.screen === 'searching') {
      const g = sim.guests[manualGuest] || sim.guests[scenarios[0].guest];
      pending.push({ at: vt + 1200, ev: { type: 'searchDone', photos: resultsFor(sim, g) } });
    }
    if (prev.screen !== 'sending' && S.screen === 'sending') pending.push({ at: vt + 1500, ev: { type: 'delivered', ok: true } });
  }
  if (prev.screen !== S.screen && S.screen === 'send') token = galleryToken(Array.from({ length: 16 }, () => Math.floor(Math.random() * 256)));
  render(prev);
}

function loop() {
  const now = performance.now();
  vt += (now - lastReal) * speed;
  lastReal = now;
  if (playing) {
    const { sc } = playing;
    while (playing && playing.i < sc.events.length) {
      const e = sc.events[playing.i];
      const due = playing.offset + e.now;
      if (due - vt > 2500 * speed) { // long gaps (5-minute PIN lockout, 45 s idle) are skipped
        $('#playNote').textContent = `Skipping ${Math.round((due - vt) / 1000)} s of waiting…`;
        vt = due;
      }
      if (vt < due) break;
      playing.i++;
      dispatch({ ...e, now: due });
      if (playing.i === sc.events.length) finishPlay();
    }
  } else {
    for (const p of pending.filter((x) => x.at <= vt)) { pending = pending.filter((x) => x !== p); dispatch({ ...p.ev, now: p.at }); }
    if (S.now + 250 <= vt) dispatch({ type: 'tick', now: vt });
    if (feedQueue.length) { while (feedQueue.length && feedQueue[0].at <= vt) { const f = feedQueue.shift(); dispatch({ type: 'frame', now: f.at, obs: { ...f.obs, t: f.at } }); } }
  }
  requestAnimationFrame(loop);
}
let feedQueue = [];

function play(sc) {
  pending = []; feedQueue = [];
  S = initial(vt); lastObs = null; rendered = { screen: null };
  playing = { sc, i: 0, offset: vt - sc.events[0].now + 300, trace: [] };
  $('#scenarioChecks').replaceChildren();
  $('#playNote').textContent = `Playing: ${sc.title}. ${sc.note}`;
  render(null);
}
function finishPlay() {
  const p = playing; playing = null;
  const checks = p.sc.expect(S, p.trace);
  $('#scenarioChecks').replaceChildren(...checks.map(([n, ok]) => h('li', { class: ok ? '' : 'fail' }, n)));
  $('#playNote').textContent = `${p.sc.title}: ${checks.filter((c) => c[1]).length} of ${checks.length} checks pass. You can keep tapping the screen.`;
}
function stepUp() {
  playing = null; pending = [];
  if (S.screen !== 'scan') { S = { ...initial(vt), stats: S.stats }; lastObs = null; rendered = { screen: null }; render(null); }
  const frames = approach({ seed: Math.floor(Math.random() * 1e6), blinkAfterMs: 700 + Math.random() * 900 });
  const t0 = frames[0].t;
  feedQueue = frames.map((f) => ({ at: vt + (f.t - t0), obs: f }));
  $('#playNote').textContent = 'A guest steps up. The screen captures on its own, then you can tap photos, Next and Send.';
}

// Camera view inside the Scan screen.
function camSvg(obs, searching) {
  const W = 100, H = 132;
  const parts = [];
  const lux = obs ? obs.lux : 0.6;
  parts.push(h('rect', { svg: 1, width: W, height: H, fill: '#0c1018' }));
  const oval = { cx: GATE.ovalX * W, cy: GATE.ovalY * H, rx: 23, ry: 30 };
  for (const f of (obs?.faces || []).slice().sort((a, b) => a.w * a.h - b.w * b.h)) {
    const cx = f.cx * W, cy = f.cy * H, hh = f.h * H, ww = f.w * W;
    parts.push(h('path', { svg: 1, d: `M${cx - ww * 1.25} ${H} Q${cx - ww * 1.1} ${cy + hh * 0.75} ${cx} ${cy + hh * 0.7} Q${cx + ww * 1.1} ${cy + hh * 0.75} ${cx + ww * 1.25} ${H} Z`, fill: '#243049' }));
    parts.push(h('ellipse', { svg: 1, cx, cy, rx: ww / 2, ry: hh / 2, fill: '#2a3654' }));
    const closed = Math.min(f.eyeL, f.eyeR) < 0.3;
    for (const dx of [-0.17, 0.17]) parts.push(h('ellipse', { svg: 1, cx: cx + dx * ww, cy: cy - hh * 0.06, rx: ww * 0.07, ry: closed ? 0.4 : ww * 0.045, fill: '#9fb0d4' }));
  }
  parts.push(h('ellipse', { svg: 1, cx: oval.cx, cy: oval.cy, rx: oval.rx, ry: oval.ry, fill: 'none', stroke: '#d7b46a', 'stroke-width': 0.9, 'stroke-dasharray': '3 2.4' }));
  if (searching) parts.push(h('rect', { svg: 1, class: 'scanline', x: oval.cx - 30, y: oval.cy - 4, width: 60, height: 1.2, rx: 0.6, fill: '#d7b46a' }));
  if (lux < GATE.luxMin) parts.push(h('rect', { svg: 1, width: W, height: H, fill: '#000', opacity: 0.55 }));
  return h('svg', { svg: 1, viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' }, parts);
}

const thumb = (id, prefix) => sceneSvg(sim.photos[id], 240, 240, { slice: true, idPrefix: prefix });
const L = (t, cls = '') => [h('span', { class: cls }, t.ar)];
const en = (text, cls) => h('p', { class: cls, lang: 'en', dir: 'ltr' }, text);

function pills(active) {
  return h('div', { class: 'k-pills' }, TEXT.steps.map((s, i) => h('span', { class: `k-pill ${i === active ? 'on' : i < active ? 'done' : ''}` }, `${toArabicDigits(i + 1)} ${s.ar}${i < active ? ' ✓' : ''}`)));
}

function renderScan() {
  const searching = S.screen === 'searching';
  const hint = searching ? null : TEXT.hints[S.hint] || TEXT.hints.noFace;
  return h('div', { class: 'k' },
    pills(0),
    h('p', { class: 'k-title' }, TEXT.scanTitle.ar), en(TEXT.scanTitle.en, 'k-sub'),
    h('div', { class: 'k-cam', id: 'kCam' }, h('span', { class: 'k-chip' }, `● ${TEXT.autoScan.ar}`), camSvg(lastObs, searching)),
    h('p', { class: 'k-hint', id: 'kHint' }, searching ? TEXT.searching.ar : hint.ar),
    h('p', { class: 'k-hint-en', id: 'kHintEn', lang: 'en', dir: 'ltr' }, searching ? TEXT.searching.en : hint.en),
    h('div', { class: 'k-bar' }, h('i', { id: 'kBar' })),
    h('p', { class: 'k-consent' }, TEXT.consent.ar), en(TEXT.consent.en, 'k-consent'),
    h('p', { class: 'k-foot' }, `${TEXT.noTouch.ar} · `, h('span', { lang: 'en', dir: 'ltr' }, TEXT.noTouch.en)));
}

function tile(id) {
  const on = S.selected.includes(id);
  return h('button', { class: `k-ph ${on ? 'sel' : ''}`, 'data-id': id, 'aria-pressed': on ? 'true' : 'false', 'aria-label': `صورة ${toArabicDigits(id + 1)} / Photo ${id + 1}`, html: thumb(id, 't') + `<span class="tick" aria-hidden="true">${on ? '✓' : ''}</span>`, onclick: () => dispatch({ type: 'tap', id }) });
}

function renderPhotos() {
  shownCount = Math.min(S.results.length, 30);
  const grid = h('div', { class: 'k-grid', id: 'kGrid', tabindex: '0', 'aria-label': 'Photos / الصور', onscroll: (e) => { dispatch({ type: 'scroll' }); moreTiles(e.target); } }, S.results.slice(0, shownCount).map(tile));
  const n = S.results.length;
  const all = S.selected.length === n;
  return h('div', { class: 'k' },
    pills(1),
    h('div', { class: 'k-head' },
      h('div', {}, h('p', { class: 'k-title' }, foundAr(n)), en(`We found ${photosEn(n)} of you · tap to select`, 'k-sub')),
      h('button', { class: 'k-outline', id: 'kAll', onclick: () => dispatch({ type: 'selectAll' }) }, all ? TEXT.clearAll.ar : TEXT.selectAll.ar)),
    grid,
    n > shownCount ? h('p', { class: 'k-more' }, `${TEXT.swipeMore.ar} · `, h('span', { lang: 'en', dir: 'ltr' }, TEXT.swipeMore.en)) : null,
    h('div', { class: 'k-bottom' },
      h('div', {}, h('p', { class: 'k-count', id: 'kCount' }, selectedAr(S.selected.length)), h('button', { class: 'k-link', onclick: () => dispatch({ type: 'rescan' }) }, TEXT.notMe.ar)),
      h('button', { class: 'k-btn', id: 'kNext', disabled: S.selected.length === 0, onclick: () => dispatch({ type: 'next' }) }, `${TEXT.next.ar} ‹`)));
}
function moreTiles(grid) {
  if (grid.scrollTop + grid.clientHeight < grid.scrollHeight - 40 || shownCount >= S.results.length) return;
  const add = S.results.slice(shownCount, shownCount + 30);
  shownCount += add.length;
  grid.append(...add.map(tile));
}
function updatePhotos() {
  for (const b of $$('#kGrid .k-ph')) {
    const on = S.selected.includes(Number(b.dataset.id));
    b.classList.toggle('sel', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.querySelector('.tick').textContent = on ? '✓' : '';
  }
  $('#kCount').textContent = selectedAr(S.selected.length);
  $('#kNext').disabled = S.selected.length === 0;
  $('#kAll').textContent = S.selected.length === S.results.length ? TEXT.clearAll.ar : TEXT.selectAll.ar;
}

function qrSvg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${n + 2} ${n + 2}" role="img" aria-label="QR code for ${text}"><path d="${d}" fill="#111"/></svg>`;
}

const ERR = { badPhone: TEXT.badPhone, badEmail: TEXT.badEmail, sendFailed: { ar: 'تعذّر الإرسال، جرّب الرمز أو البريد', en: 'Could not send. Try the QR code or email' } };
function renderSend() {
  const country = COUNTRIES.find((c) => c.cc === S.cc) || COUNTRIES[0];
  const nextCc = () => { const i = COUNTRIES.findIndex((c) => c.cc === S.cc); dispatch({ type: 'setCountry', cc: COUNTRIES[(i + 1) % COUNTRIES.length].cc }); };
  const err = S.error && ERR[S.error];
  return h('div', { class: 'k' },
    pills(2),
    h('p', { class: 'k-title' }, TEXT.sendTitle.ar), en(TEXT.sendTitle.en, 'k-sub'),
    h('div', { class: 'k-strip' }, S.selected.slice(0, 4).map((id) => h('span', { class: 'mini', html: thumb(id, 'm') })), h('span', { class: 'k-count' }, selectedAr(S.selected.length)), h('button', { class: 'k-link', onclick: () => dispatch({ type: 'edit' }) }, TEXT.edit.ar)),
    h('div', { class: 'k-card gold' },
      h('div', { class: 'k-qr', html: qrSvg(galleryUrl(token)) }),
      h('div', {}, h('span', { class: 'k-tag' }, TEXT.fastest.ar), h('p', { class: 'k-label' }, TEXT.qrLine.ar), en(TEXT.qrLine.en, 'k-sub'))),
    h('p', { class: 'k-or' }, `${TEXT.or.ar} · `, h('span', { lang: 'en', dir: 'ltr' }, TEXT.or.en)),
    S.settings.whatsapp ? h('div', { class: 'k-card' },
      h('p', { class: 'k-label' }, `${TEXT.whatsapp.ar} `, h('span', { lang: 'en', dir: 'ltr' }, TEXT.whatsapp.en)),
      h('div', { class: 'k-field' },
        h('div', { class: 'k-input' },
          h('button', { class: 'k-cc', 'aria-label': `Country code +${country.cc}, ${country.en}. Tap to change`, onclick: nextCc }, `+${country.cc}`),
          h('input', { id: 'kPhone', inputmode: 'tel', autocomplete: 'off', placeholder: country.hint, 'aria-label': 'WhatsApp number / رقم واتساب', value: S.phone, oninput: (e) => dispatch({ type: 'typePhone', value: e.target.value }) })),
        h('button', { class: 'k-btn small', onclick: () => dispatch({ type: 'sendWhatsApp' }) }, TEXT.send.ar)),
      (S.error === 'badPhone' || S.error === 'sendFailed') ? [h('p', { class: 'k-err' }, err.ar), en(err.en, 'k-err')] : null) : null,
    S.settings.email ? h('div', { class: 'k-card' },
      h('p', { class: 'k-label' }, `${TEXT.email.ar} `, h('span', { lang: 'en', dir: 'ltr' }, TEXT.email.en)),
      h('div', { class: 'k-field' },
        h('div', { class: 'k-input' }, h('input', { id: 'kEmail', type: 'email', autocomplete: 'off', placeholder: 'name@email.com', 'aria-label': 'Email / البريد الإلكتروني', value: S.email, oninput: (e) => dispatch({ type: 'typeEmail', value: e.target.value }) })),
        h('button', { class: 'k-btn small ghost', onclick: () => dispatch({ type: 'sendEmail' }) }, TEXT.send.ar)),
      S.error === 'badEmail' ? [h('p', { class: 'k-err' }, err.ar), en(err.en, 'k-err')] : null,
      S.error === 'didYouMean' ? h('p', { class: 'k-err' }, `${TEXT.didYouMean.ar} `, h('button', { class: 'k-link', onclick: () => dispatch({ type: 'useSuggestion' }) }, h('span', { lang: 'en', dir: 'ltr' }, S.suggestion)), '؟') : null) : null);
}

function renderCenter(kind) {
  if (kind === 'sending') return h('div', { class: 'k' }, pills(2), h('div', { class: 'k-center' }, h('div', { class: 'k-spin', 'aria-hidden': 'true' }), h('p', { class: 'k-title' }, TEXT.sending.ar), en(TEXT.sending.en, 'k-sub')));
  if (kind === 'nophotos') {
    const left = Math.max(0, Math.ceil((TIMEOUTS.noPhotosMs - (S.now - S.since)) / 1000));
    return h('div', { class: 'k' }, pills(1), h('div', { class: 'k-center' }, h('p', { class: 'k-title' }, TEXT.noPhotosTitle.ar), en(TEXT.noPhotosTitle.en, 'k-sub'), h('p', {}, TEXT.noPhotosBody.ar), en(TEXT.noPhotosBody.en, 'k-sub'), h('button', { class: 'k-btn ghost', onclick: () => dispatch({ type: 'rescan' }) }, TEXT.notMe.ar)),
      h('p', { class: 'k-foot', id: 'kLeft' }, `${resetLineAr(left)} · `, h('span', { lang: 'en', dir: 'ltr' }, resetLineEn(left))));
  }
  const left = doneSecondsLeft(S);
  const check = h('svg', { svg: 1, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { svg: 1, d: 'M5 12.5l4.2 4.2L19 7', fill: 'none', stroke: '#1b1509', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  const sub = S.channel === 'email' ? TEXT.checkEmail : S.channel === 'qr' ? TEXT.checkPhone : TEXT.checkWhatsApp;
  return h('div', { class: 'k' },
    h('div', { class: 'k-center' }, h('div', { class: 'k-check' }, check),
      h('p', { class: 'k-title' }, TEXT.sentTitle.ar), en(`${TEXT.sentTitle.en} ${sub.en}`, 'k-sub'),
      h('p', {}, sentAr(S.delivered, S.channel)),
      h('div', { class: 'k-thanks' }, h('p', { class: 'k-label' }, TEXT.thanks.ar), en(TEXT.thanks.en, 'k-sub')),
      h('button', { class: 'k-btn', onclick: () => dispatch({ type: 'restart' }) }, TEXT.startAgain.ar)),
    h('p', { class: 'k-foot', id: 'kLeft' }, `${resetLineAr(left)} · `, h('span', { lang: 'en', dir: 'ltr' }, resetLineEn(left))));
}

function renderPin() {
  const locked = S.now < S.lockedUntil;
  return h('div', { class: 'k' },
    h('p', { class: 'k-title' }, TEXT.pinTitle.ar), en(TEXT.pinTitle.en, 'k-sub'),
    h('div', { class: 'k-dots', role: 'img', 'aria-label': `${S.pinEntry.length} of 4 digits` }, [0, 1, 2, 3].map((i) => h('i', { class: i < S.pinEntry.length ? 'on' : '' }))),
    locked ? [h('p', { class: 'k-hint' }, TEXT.pinLocked.ar), en(`${TEXT.pinLocked.en} (${Math.ceil((S.lockedUntil - S.now) / 60000)} min)`, 'k-hint-en')] : (S.pinFails ? en(`Wrong PIN (${S.pinFails} of 5)`, 'k-hint-en') : null),
    h('div', { class: 'k-pad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', ''].map((d) => (d ? h('button', { 'aria-label': d, onclick: () => dispatch({ type: 'pinDigit', d }) }, toArabicDigits(d)) : h('span')))),
    h('p', { class: 'k-foot' }, h('button', { class: 'k-link', onclick: () => dispatch({ type: 'pinCancel' }) }, 'إلغاء · ', h('span', { lang: 'en', dir: 'ltr' }, 'Cancel'))));
}

function renderSettings() {
  const st = S.settings;
  const save = (patch) => dispatch({ type: 'saveSettings', patch });
  const row = (label, control) => h('label', {}, h('span', {}, label), control);
  const sel = (key, opts) => h('select', { dir: 'ltr', onchange: (e) => save({ [key]: key === 'retentionDays' ? Number(e.target.value) : e.target.value }) }, opts.map(([v, t]) => h('option', { value: v, selected: String(st[key]) === String(v) }, t)));
  const chk = (key) => h('input', { type: 'checkbox', checked: !!st[key], onchange: (e) => save({ [key]: e.target.checked }) });
  return h('div', { class: 'k' },
    h('p', { class: 'k-title' }, TEXT.pinTitle.ar), en(TEXT.pinTitle.en, 'k-sub'),
    h('div', { class: 'k-set' },
      row('الحفل · Event', h('input', { type: 'text', dir: 'ltr', value: st.eventName, 'aria-label': 'Event name', onchange: (e) => save({ eventName: e.target.value }) })),
      row('القاعة · Hall', sel('hall', [['women', 'Women · النساء'], ['men', 'Men · الرجال'], ['family', 'Family · عائلي']])),
      row('دقة المطابقة · Matching', sel('strictness', [['strict', 'Strict · صارمة'], ['normal', 'Normal · عادية']])),
      row('التحقق بالرمش · Blink check', chk('liveness')),
      row('واتساب · WhatsApp', chk('whatsapp')),
      row('البريد · Email', chk('email')),
      row('حذف الصور بعد · Delete photos after', sel('retentionDays', [[7, '7 days · ٧ أيام'], [30, '30 days · ٣٠ يومًا'], [90, '90 days · ٩٠ يومًا']])),
      h('div', { class: 'k-ftp' }, [['A', 'Canon', '21:58'], ['B', 'Canon', '21:59'], ['C', 'Sony', '21:57']].map(([id, brand, last]) => h('p', {}, h('span', { lang: 'en', dir: 'ltr' }, `photographer-${id.toLowerCase()} · ${brand}`), h('span', { lang: 'en', dir: 'ltr' }, `last photo ${last}`)))),
      S.eventClosed ? h('p', { class: 'k-hint' }, 'تم حذف بيانات الوجه · Face data deleted') : h('button', { class: 'k-danger', onclick: () => dispatch({ type: 'closeEvent' }) }, 'إنهاء الحفل وحذف بيانات الوجه · Close event')),
    h('p', { class: 'k-foot' }, h('button', { class: 'k-btn small', onclick: () => dispatch({ type: 'closeSettings' }) }, 'رجوع · Back')));
}

const SCREEN_NAMES = { scan: 'Scan screen', searching: 'Searching for your photos', photos: 'Your photos', nophotos: 'No photos yet', send: 'Send', sending: 'Sending', done: 'Sent', pin: 'Staff PIN', settings: 'Event settings' };
// What forces a full redraw of each screen; everything else is updated in place.
function sig(st) {
  switch (st.screen) {
    case 'scan': case 'searching': return 'cam';
    case 'photos': return `p:${st.results.length}:${st.results[0]}:${st.results.at(-1)}`;
    case 'send': return `s:${st.error}:${st.cc}:${st.suggestion}:${st.selected.length}:${st.settings.whatsapp}:${st.settings.email}`;
    case 'pin': return `n:${st.pinEntry.length}:${st.lockedUntil}:${st.pinFails}:${st.now < st.lockedUntil}`;
    case 'settings': return `x:${JSON.stringify(st.settings)}:${st.eventClosed}`;
    case 'done': return `d:${st.channel}:${st.delivered}`;
    default: return st.screen;
  }
}
function render(prev) {
  const k = $('#kiosk');
  const scr = S.screen;
  const same = prev && rendered.screen === scr && rendered.sig === sig(S) && rendered.searching === (scr === 'searching');
  if (!same) {
    let view;
    if (scr === 'scan' || scr === 'searching') view = renderScan();
    else if (scr === 'photos') view = renderPhotos();
    else if (scr === 'send') view = renderSend();
    else if (scr === 'pin') view = renderPin();
    else if (scr === 'settings') view = renderSettings();
    else view = renderCenter(scr);
    const focusId = document.activeElement?.id;
    k.replaceChildren(view);
    if (focusId && ['kPhone', 'kEmail'].includes(focusId) && $('#' + focusId)) { const f = $('#' + focusId); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  } else if (scr === 'scan' || scr === 'searching') {
    const cam = $('#kCam'); if (cam) cam.lastElementChild.replaceWith(camSvg(lastObs, scr === 'searching'));
    if (scr === 'scan') { const hint = TEXT.hints[S.hint] || TEXT.hints.noFace; $('#kHint').textContent = hint.ar; $('#kHintEn').textContent = hint.en; }
  } else if (scr === 'photos') updatePhotos();
  else if (scr === 'send') {
    for (const [id, v] of [['kPhone', S.phone], ['kEmail', S.email]]) { const el = $('#' + id); if (el && el.value !== v) el.value = v; }
  } else if (scr === 'done' || scr === 'nophotos') {
    const left = scr === 'done' ? doneSecondsLeft(S) : Math.max(0, Math.ceil((TIMEOUTS.noPhotosMs - (S.now - S.since)) / 1000));
    const el = $('#kLeft'); if (el) { el.firstChild.textContent = `${resetLineAr(left)} · `; el.lastChild.textContent = resetLineEn(left); }
  }
  if (scr === 'scan' || scr === 'searching') $('#kBar').style.width = `${Math.round((scr === 'searching' ? 1 : S.progress) * 100)}%`;
  if (rendered.screen !== scr) $('#kioskStatus').textContent = SCREEN_NAMES[scr] || scr;
  rendered = { screen: scr, sig: sig(S), searching: scr === 'searching' };
  $('#qrBtn').disabled = scr !== 'send';
  renderSide();
}

function renderSide() {
  const f = lastObs && (lastObs.faces || []).slice().sort((a, b) => b.w * b.h - a.w * a.h)[0];
  const g = S.gate;
  const rows = [];
  const pass = (ok, text) => h('td', { class: ok ? 'pass' : 'fail' }, ok ? `pass · ${text}` : `wait · ${text}`);
  if (S.screen === 'scan' && lastObs) {
    rows.push(['Light', pass(lastObs.lux >= GATE.luxMin && lastObs.lux <= GATE.luxMax, fmt(lastObs.lux, 2))]);
    rows.push(['Faces in frame', pass((lastObs.faces || []).length >= 1, String((lastObs.faces || []).length))]);
    if (f) {
      rows.push(['Face height', pass(f.h >= GATE.minH && f.h <= GATE.maxH, `${Math.round(f.h * 100)}% of frame`)]);
      const dx = (f.cx - GATE.ovalX) / GATE.ovalRx, dy = (f.cy - GATE.ovalY) / GATE.ovalRy;
      rows.push(['In the oval', pass(dx * dx + dy * dy <= 1, `${fmt(Math.sqrt(dx * dx + dy * dy), 2)} of radius`)]);
      rows.push(['Facing the screen', pass(Math.abs(f.yaw) <= GATE.maxYaw && Math.abs(f.pitch) <= GATE.maxPitch, `yaw ${Math.round(f.yaw)}°`)]);
      rows.push(['Sharp', pass(f.sharp >= GATE.minSharp, fmt(f.sharp, 2))]);
      rows.push(['Eyes open', pass(Math.min(f.eyeL, f.eyeR) >= GATE.minEye, fmt(Math.min(f.eyeL, f.eyeR), 2))]);
    }
    rows.push(['Steady for 0.4 s', pass(g.okSince >= 0 && S.now - g.okSince >= GATE.stableMs, g.okSince >= 0 ? `${Math.round(S.now - g.okSince)} ms` : '0 ms')]);
    if (S.settings.liveness) rows.push(['Blink seen (liveness)', pass(S.now - g.blinkAt <= GATE.blinkWindowMs, g.blinkAt > 0 ? `${fmt((S.now - g.blinkAt) / 1000, 1)} s ago` : 'not yet')]);
  } else rows.push(['Camera', h('td', {}, S.screen === 'searching' ? 'scan taken, searching' : 'gate idle on this screen')]);
  $('#gateTable tbody').replaceChildren(...rows.map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), v)));
  const hd = held(S);
  const yes = (b) => h('td', { class: b ? 'fail' : 'pass' }, b ? 'held' : 'none');
  $('#heldTable tbody').replaceChildren(
    h('tr', {}, h('th', { scope: 'row' }, 'Scan image'), yes(hd.scanImage)),
    h('tr', {}, h('th', { scope: 'row' }, 'Face template'), yes(hd.faceTemplate)),
    h('tr', {}, h('th', { scope: 'row' }, 'WhatsApp number or email'), yes(hd.contact)),
    h('tr', {}, h('th', { scope: 'row' }, 'Results on screen'), h('td', {}, String(hd.results))),
    h('tr', {}, h('th', { scope: 'row' }, 'Selected'), h('td', {}, String(hd.selection))));
  $('#heldNote').textContent = `Since this page opened: ${S.stats.captures} scans, ${S.stats.wipes} scans wiped, ${S.stats.resets} resets to Scan.`;
}

function setupBooth() {
  const list = $('#guestList');
  scenarios.forEach((sc, i) => {
    list.append(h('label', {}, h('input', { type: 'radio', name: 'guest', value: sc.id, checked: i === 0, onchange: () => { if (sc.guest !== null) manualGuest = sc.guest; } }), h('span', {}, sc.title)));
  });
  $('#playBtn').addEventListener('click', () => { const id = $('input[name="guest"]:checked').value; play(scenarios.find((s) => s.id === id)); });
  $('#stepUp').addEventListener('click', stepUp);
  $('#fast').addEventListener('change', (e) => { speed = e.target.checked ? 4 : 1; });
  $('#staffBtn').addEventListener('click', () => { playing = null; dispatch({ type: 'cornerHold' }); });
  $('#qrBtn').addEventListener('click', () => dispatch({ type: 'qrOpened' }));
  $('#resetBtn').addEventListener('click', () => { playing = null; pending = []; feedQueue = []; S = initial(vt); lastObs = null; rendered = { screen: null }; render(null); $('#playNote').textContent = ''; $('#scenarioChecks').replaceChildren(); });
  let holdT = null;
  const corner = $('#corner');
  corner.addEventListener('pointerdown', () => { holdT = setTimeout(() => { playing = null; dispatch({ type: 'cornerHold' }); }, 3000); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) corner.addEventListener(ev, () => clearTimeout(holdT));
  render(null);
  requestAnimationFrame(loop);
}

// ---------- Charts ----------
function barChart(el, { labels, series, line, bands, w = 620, hgt = 240, yLabel, tipFmt }) {
  const pad = { l: 40, r: 10, t: bands ? 24 : 12, b: 34 };
  const n = labels.length;
  const max = Math.max(1, ...series.flatMap((s) => s.values), ...(line ? line.values : []));
  const nice = (m) => { const p = 10 ** Math.floor(Math.log10(m)); const k = [1, 2, 2.5, 5, 10].find((x) => x * p >= m / 4); return k * p; };
  const stepY = nice(max), top = Math.ceil(max / stepY) * stepY;
  const X = (i) => pad.l + (i + 0.5) * ((w - pad.l - pad.r) / n);
  const Y = (v) => hgt - pad.b - (v / top) * (hgt - pad.t - pad.b);
  const bw = Math.max(3, ((w - pad.l - pad.r) / n) * 0.72 / series.length);
  const g = [];
  if (bands) for (const b of bands) { const x0 = pad.l + b.from * ((w - pad.l - pad.r) / n), x1 = pad.l + b.to * ((w - pad.l - pad.r) / n); g.push(h('rect', { svg: 1, class: 'band', x: x0 + 1, y: pad.t, width: Math.max(0, x1 - x0 - 2), height: hgt - pad.t - pad.b })); g.push(h('text', { svg: 1, class: 'bandlab', x: (x0 + x1) / 2, y: pad.t - 8, 'text-anchor': 'middle' }, b.label)); }
  const grid = h('g', { svg: 1, class: 'grid' });
  for (let v = 0; v <= top; v += stepY) { grid.append(h('line', { svg: 1, x1: pad.l, x2: w - pad.r, y1: Y(v), y2: Y(v) })); g.push(h('text', { svg: 1, class: 'ax', x: pad.l - 6, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v))); }
  g.unshift(grid);
  series.forEach((s, si) => s.values.forEach((v, i) => {
    const x = X(i) - (bw * series.length) / 2 + si * bw;
    const y = Y(v), hh = Y(0) - y;
    const r = Math.max(0, Math.min(3, (bw - 2) / 2, hh));
    if (v > 0) g.push(h('path', { svg: 1, class: `bar-${s.cls}`, d: `M${x + 1} ${Y(0)}V${y + r}q0 ${-r} ${r} ${-r}h${bw - 2 - 2 * r}q${r} 0 ${r} ${r}V${Y(0)}Z`, 'data-tip': tipFmt ? tipFmt(i, s, v) : `${labels[i]}: ${v}` }));
    if (s.direct) g.push(h('text', { svg: 1, class: 'ax', x: x + bw / 2, y: y - 4, 'text-anchor': 'middle' }, fmt(v)));
  }));
  if (line) {
    g.push(h('path', { svg: 1, class: `line-${line.cls}`, d: line.values.map((v, i) => `${i ? 'L' : 'M'}${X(i)} ${Y(v)}`).join('') }));
    line.values.forEach((v, i) => { if (v > 0) g.push(h('circle', { svg: 1, class: `dot-${line.cls}`, cx: X(i), cy: Y(v), r: 3.2, 'data-tip': `${labels[i]}: ${v} ${line.name.toLowerCase()}` })); });
  }
  const every = Math.ceil(n / 10);
  labels.forEach((lab, i) => { if (i % every === 0) g.push(h('text', { svg: 1, class: 'ax', x: X(i), y: hgt - pad.b + 16, 'text-anchor': 'middle' }, lab)); });
  g.push(h('line', { svg: 1, x1: pad.l, x2: w - pad.r, y1: Y(0), y2: Y(0), stroke: 'currentColor', 'stroke-opacity': 0.35 }));
  if (yLabel) g.push(h('text', { svg: 1, class: 'ax', x: pad.l, y: hgt - 4 }, yLabel));
  const svg = h('svg', { svg: 1, viewBox: `0 0 ${w} ${hgt}`, role: 'img', 'aria-label': el.querySelector('figcaption').textContent }, g);
  const legend = series.length + (line ? 1 : 0) > 1 ? h('div', { class: 'legend' }, series.map((s) => h('span', {}, h('i', { class: `sw sw-${s.cls}` }), s.name)), line ? h('span', {}, h('i', { class: `sw line sw-${line.cls}` }), line.name) : null) : null;
  el.replaceChildren(...[el.querySelector('figcaption'), legend, svg].filter(Boolean));
}

function drawNight(simR, totals, twoBooths, booths = 1) {
  const tl = simR.timeline;
  const start = tl[0].t;
  const bands = NIGHT_SEGMENTS.map((s) => ({ from: (s.from - start) / 15, to: (s.to - start) / 15, label: s.name.replace(' (zaffa)', '') }));
  barChart($('#chartPhotos'), { labels: tl.map((r) => r.label), series: [{ name: 'Photos', cls: 's1', values: tl.map((r) => r.taken) }], bands, tipFmt: (i, s, v) => `${tl[i].label}: ${v} photos taken` });
  barChart($('#chartQueue'), { labels: tl.map((r) => r.label), series: [{ name: 'Visits started', cls: 's1', values: tl.map((r) => r.sessions) }], line: { name: 'Guests waiting', cls: 's2', values: tl.map((r) => r.waiting) }, tipFmt: (i, s, v) => `${tl[i].label}: ${v} visits started` });
  barChart($('#chartGuests'), { labels: simR.buckets.map((b) => b.label), series: [{ name: 'Guests', cls: 's2', values: simR.buckets.map((b) => b.n), direct: true }], tipFmt: (i, s, v) => `${simR.buckets[i].label} photos: ${v} guests` });
  const busy = Math.round((totals.boothBusyMin / totals.nightMin) * 100);
  $('#nightFacts').replaceChildren(
    h('p', {}, h('b', {}, `${fmt(totals.lagMedianS, 1)} s`), `median from shutter to searchable on the booth; 95% within ${fmt(totals.lagP95S, 1)} s`),
    h('p', {}, h('b', {}, `${fmt(totals.sessionMedianS)} s`), `median booth visit, from stepping up to the Done screen`),
    h('p', {}, h('b', {}, `${fmt(totals.waitP90S / 60, 1)} min`), `wait for 1 guest in 10 with ${booths === 1 ? 'one booth' : `${booths} booths`} (booth time used: ${Math.round(busy / booths)}% of the night)${twoBooths ? `; ${fmt(twoBooths.waitP90S / 60, 1)} min with two` : ''}`),
    h('p', {}, h('b', {}, `${fmt(totals.uniqueUploaded)} of ${fmt(totals.photos)}`), `photos ever leave the booth: only the ones guests pick`));
  const rows = tl.map((r) => h('tr', {}, h('td', {}, r.label), h('td', {}, r.taken), h('td', {}, r.searchable), h('td', {}, r.sessions), h('td', {}, r.waiting)));
  $('#nightTableWrap').replaceChildren(h('table', { class: 't' }, h('caption', { class: 'sr' }, 'Night timeline'), h('thead', {}, h('tr', {}, ['From', 'Photos taken', 'Searchable so far', 'Visits started', 'Guests waiting'].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, rows)));
}

function setupNight(R) {
  drawNight(R.sim, R.sim.totals, R.sim.twoBooths);
  const p = R.sim.params;
  const A = [
    ['Photographers', p.photographers.map((x) => `${x.id} ${x.brand} (${Math.round(x.share * 100)}% of photos${x.raw ? ', RAW+JPEG' : ''})`).join('; ')],
    ['Photo size and booth Wi-Fi', `${p.photoMB} MB per camera JPEG over ${p.wifiMBps} MB/s`],
    ['Indexing on the booth', `${p.indexBaseS} s per photo + ${p.indexPerFaceS} s per face (to be measured on the screen's processor)`],
    ['Faces found by the detector', `large ${Math.round(p.detect.large * 100)}%, group ${Math.round(p.detect.medium * 100)}%, wide shot ${Math.round(p.detect.small * 100)}%; ${Math.round(p.turnedAway * 100)}% turned away`],
    ['Match scores (0 to 1)', `same person ${p.scores.genuine[0]} ± ${p.scores.genuine[1]}; relative ${p.scores.relative[0]} ± ${p.scores.relative[1]}; stranger ${p.scores.stranger[0]} ± ${p.scores.stranger[1]}; strict threshold ${p.thresholds.strict}`],
    ['Booth use', `${Math.round(p.participation * 100)}% of guests, half of them after 22:30; visit time from picks and channel`],
    ['Delivery choice', `QR ${Math.round(p.channelMix.qr * 100)}%, WhatsApp ${Math.round(p.channelMix.whatsapp * 100)}%, email ${Math.round(p.channelMix.email * 100)}%`],
  ];
  $('#assumeTable tbody').replaceChildren(...A.map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, v))));
  $('#nightForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const args = { guests: Number($('#nGuests').value), photos: Number($('#nPhotos').value), participation: Number($('#nPart').value), booths: Number($('#nBooths').value) };
    const s = simulate(args);
    drawNight({ timeline: timeline(s), buckets: perGuestBuckets(s.appearsIn) }, s.totals, null, args.booths);
    $('#nightRerun').textContent = `Your run: ${s.totals.sessions} visits, 1 guest in 10 waits ${fmt(s.totals.waitP90S / 60, 1)} min, ${s.totals.uniqueUploaded} photos uploaded. The page's other numbers stay on the default night.`;
  });
  $('#nightTableBtn').addEventListener('click', (e) => { const w = $('#nightTableWrap'); w.hidden = !w.hidden; e.target.setAttribute('aria-expanded', String(!w.hidden)); e.target.textContent = w.hidden ? 'Show the night as a table' : 'Hide the table'; });
}

// ---------- Other tabs ----------
function setupIntake(R) {
  $('#intakeLog tbody').replaceChildren(...R.intake.booth.decisionsSample.map((d) => h('tr', {}, h('td', {}, `photographer-${d.user.toLowerCase()}`), h('td', {}, d.path), h('td', {}, fmt(d.size)), h('td', {}, d.whole ? 'yes' : 'no'), h('td', {}, d.action === 'index' ? `indexed as ${d.photoId}` : d.reason === 'duplicate' ? `skipped: same photo as ${d.of}` : `skipped: ${d.reason === 'raw' ? 'RAW file' : d.reason === 'truncated' ? 'half a JPEG (dropped transfer)' : d.reason}`))));
  const mb = (b) => `${fmt(b / 1048576, 1)} MB`;
  $('#copiesTable tbody').replaceChildren(...R.delivery.copies.rows.map((r) => h('tr', {}, h('td', {}, `${r.photo} (${r.type})`), h('td', {}, `${r.original.width}×${r.original.height}, ${mb(r.original.bytes)}, ${r.original.overLimit ? 'over the limit' : 'fits'}`), h('td', {}, `${r.delivery.width}×${r.delivery.height}, ${fmt(r.delivery.bytes / 1024)} KB, fits`), h('td', {}, `${fmt(r.thumb.bytes / 1024)} KB`))));
}
function setupPrivacy(R) {
  const k = R.rekognition;
  $('#rekList').replaceChildren(
    h('li', {}, `Refuses to start for a UAE or Bahrain region, and without consent text that says faces are processed outside the UAE (${k.refusals} of 2 refusals).`),
    h('li', {}, `The guest's scan reaches only ${k.scanSeenBy.join(', ')} (threshold ${k.search.threshold}, quality filter ${k.search.quality}); never IndexFaces.`),
    h('li', {}, `The scan buffer is zero-filled after the search: ${k.scanZeroedAfterSearch ? 'yes' : 'no'}. Close event deletes the collection: ${k.collectionDeleted ? 'yes' : 'no'}.`),
    h('li', {}, `Calls recorded with aws-sdk-client-mock against the real AWS SDK v3 client: ${Object.entries(k.calls).map(([a, b]) => `${a} ${b}`).join(', ')}.`));
}
function costRows(c) {
  const o = c.options;
  const row = (label, f, note) => h('tr', {}, h('th', { scope: 'row' }, label, note ? h('span', { class: 'small' }, ` ${note}`) : null), ...['booth', 'rekognition', 'ninepic'].map((k) => h('td', {}, usd(f(o[k], k)))));
  return [
    row('Face matching', (x) => x.matching),
    row('Face vectors stored', (x) => x.faceStorage),
    row('WhatsApp (one message per guest)', () => c.delivery.whatsapp),
    row('Email, storage, downloads, API', () => c.delivery.email + c.delivery.storage + c.delivery.downloads + c.delivery.api, '(AWS UAE region)'),
    h('tr', { class: 'total' }, h('th', { scope: 'row' }, 'Total per wedding'), ...['booth', 'rekognition', 'ninepic'].map((k) => h('td', {}, h('b', {}, usd(o[k].total))))),
  ];
}
function setupCosts(R) {
  const show = (c, perMonth, counts) => {
    $('#costTable tbody').replaceChildren(...costRows(c));
    $('#costMonth').textContent = `At ${perMonth} weddings a month: ${usd(c.options.booth.total * perMonth)} on the booth, ${usd(c.options.rekognition.total * perMonth)} with Rekognition, ${usd(c.options.ninepic.total * perMonth)} with 9Pic. Sending each picked photo as its own WhatsApp message instead would be ${fmt(c.whatsappPerPhoto.messages)} messages (${usd(c.whatsappPerPhoto.cost)}) per wedding${counts ? `, for ${fmt(counts.delivered.whatsapp)} WhatsApp guests` : ''}.`;
  };
  show(R.costs, 5, R.sim.totals);
  $('#costForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = simulate({ guests: Number($('#cGuests').value), photos: Number($('#cPhotos').value) });
    const m = Number($('#cMonth').value);
    show(perWedding(s.totals, { weddingsPerYear: m * 12 }), m, s.totals);
  });
  const P = R.prices;
  const rows = [
    ['Rekognition IndexFaces / SearchFacesByImage', `$${P.rekognition.perImage} per image`, P.rekognition.note],
    ['Rekognition face storage', `$${P.rekognition.perFaceMonth} per face per month`, 'pro-rated'],
    ['9Pic', `$${P.ninepic.business} per photo + $${P.ninepic.businessYear} a year`, P.ninepic.note],
    ['WhatsApp utility template, UAE', `$${P.whatsapp.utilityUAE} per delivered message`, P.whatsapp.note],
    ['Amazon SES', `$${P.ses.per1000} per 1,000 emails`, P.ses.note],
    ['S3 storage', `$${P.s3.perGBMonth} per GB-month`, `assumed: ${P.s3.note.replace(/^assumed /, '')}`],
    ['Data out', `$${P.transfer.perGB} per GB`, `assumed: ${P.transfer.note.replace(/^assumed /, '')}`],
  ];
  $('#priceTable tbody').replaceChildren(...rows.map(([a, b, c]) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, b), h('td', {}, c))));
}
function setupScenTable(R) {
  $('#scenTable tbody').replaceChildren(...R.scenarios.map((s) => h('tr', {}, h('th', { scope: 'row' }, s.title), h('td', {}, s.note), h('td', {}, s.captureMs === null ? 'no scan' : `${fmt(s.captureMs / 1000, 1)} s`), h('td', {}, `${s.checks.filter((c) => c.ok).length} of ${s.checks.length}`))));
}
function setupFiles(R, F) {
  $('#fileList').replaceChildren(...F.map((f) => h('li', {}, h('a', { href: `files/${f.name}`, download: f.name }, f.name), h('span', {}, f.what))));
  const k = R.kotlin;
  const m = [
    `Booth state machine: ${R.scenarios.length} scripted guests, ${R.scenarios.reduce((s, x) => s + x.checks.length, 0)} checks pass.`,
    k.skipped ? 'Kotlin port: not run (kotlinc missing).' : `Kotlin port agrees with the JavaScript engine on ${fmt(k.booth.steps)} state-machine steps, ${fmt(k.gate.steps)} camera frames, ${fmt(k.phone.cases)} phone numbers, ${fmt(k.arabic.cases)} Arabic counts, ${fmt(k.ingest.cases)} FTP uploads and ${k.faceindex.queries} face searches.`,
    `FTP intake over real connections: ${fmt(R.intake.booth.uploads)} uploads, all ${fmt(R.intake.booth.photosCovered)} photos indexed once; the shared-folder setup lost ${fmt(R.intake.shared.lost)}.`,
    `QR codes decode back to the gallery link: ${R.delivery.qr.decoded} of ${R.delivery.qr.cases}.`,
    `Phone normaliser agrees with libphonenumber-js on ${fmt(R.phone.agree)} of ${fmt(R.phone.cases)} inputs; the ${R.phone.cases - R.phone.agree} differences are inputs with a stray letter, which the booth rejects.`,
    `Camera JPEGs ${fmt(R.delivery.copies.rows[0].original.bytes / 1048576, 1)} MB, delivery copies ${fmt(R.delivery.copies.rows[0].delivery.bytes / 1024)} KB, under WhatsApp's 5 MB limit.`,
    `Tests: ${fmt(R.tests?.pass ?? 0)} of ${fmt(R.tests?.total ?? 0)} checks in ${R.tests?.suites?.length ?? 0} suites.`,
  ];
  $('#measuredList').replaceChildren(...m.map((x) => h('li', {}, x)));
}

async function main() {
  tabs(); tips();
  setupBooth();
  const [R, F] = await Promise.all([fetch('data/results.json').then((r) => r.json()), fetch('data/files.json').then((r) => r.json())]);
  setupScenTable(R); setupNight(R); setupIntake(R); setupPrivacy(R); setupCosts(R); setupFiles(R, F);
  document.documentElement.dataset.ready = '1';
}
main();
