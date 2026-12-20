// Zaffa booth demo: the four screens for one guest at a time, the guest's phone, and photos arriving live
// from the photographers. The booth screen is drawn from engine/booth.mjs (a pure state machine), the
// photos from engine/event.mjs, and the watermark from engine/watermark.mjs.
import { step, initial as initialAt, held, doneSecondsLeft, noPhotosSecondsLeft, DEFAULT_SETTINGS } from './engine/booth.mjs';
import { TEXT, toArabicDigits, foundAr, selectedAr, sentAr, resetLineAr, resetLineEn, photosEn, daysAr } from './engine/arabic.mjs';
import { COUNTRIES } from './engine/phone.mjs';
import { GATE } from './engine/capture.mjs';
import { approach, twoPeople } from './engine/feed.mjs';
import { sceneSvg } from './engine/scene.mjs';
import { watermarkSvg } from './engine/watermark.mjs';
import { galleryToken, galleryUrl, TEMPLATE } from './engine/delivery.mjs';
import { createEvent, tickEvent, snap, search, countFor, received, stage, isNew, photoById, closeEvent, GUESTS } from './engine/event.mjs';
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
const en = (text, cls) => h('p', { class: cls, lang: 'en', dir: 'ltr' }, text);
const enSpan = (text) => h('span', { lang: 'en', dir: 'ltr' }, text);
const now = () => performance.now();
const pad2 = (n) => String(n).padStart(2, '0');

// ---------- Clock and the live event ----------
const T0 = now();
const NIGHT0 = (22 * 60 + 41) * 60000;   // the demo opens at 22:41 on the night
const clock = (t) => { const m = Math.floor((NIGHT0 + (t - T0)) / 60000) % 1440; return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`; };
let ev = createEvent({ now: T0 });
const photo = (id) => photoById(ev, id);
const guestLabel = (id) => GUESTS[id].label;

// ---------- Booth state ----------
let S = initialAt(DEFAULT_SETTINGS, T0);
let lastObs = null;
let feedQueue = [];          // scripted camera frames for the guest stepping up
let pending = [];            // [{ at, kind }] the search finishing, the WhatsApp send finishing
let atBooth = 0;             // the guest whose face is in the frame
let guestSel = 0;            // the guest picked in "Try it"
let rendered = { screen: null };
let shownCount = 0;
let token = newToken();
let phone = { view: 'idle' };
let snapWatch = null;        // { id, guest } the photo a photographer just took

function newToken() { return galleryToken(Array.from({ length: 16 }, () => Math.floor(Math.random() * 256))); }

function dispatch(e) {
  const prev = S;
  S = step(S, { ...e, now: e.now ?? now() });
  if (e.type === 'frame') lastObs = e.obs;
  if (prev.screen !== 'searching' && S.screen === 'searching') pending.push({ at: now() + 1200, kind: 'search' });
  if (prev.screen !== 'sending' && S.screen === 'sending') pending.push({ at: now() + 1500, kind: 'deliver' });
  if (prev.screen !== 'send' && S.screen === 'send' && prev.screen !== 'sending') token = newToken();
  if (prev.screen === 'send' && S.screen === 'done' && S.channel === 'qr') toPhone('gallery', 'qr');
  if (prev.screen === 'sending' && S.screen === 'done') toPhone('chat', 'whatsapp');
  if (prev.screen !== 'scan' && S.screen === 'scan') { lastObs = null; feedQueue = []; }
  if (!prev.eventClosed && S.eventClosed) closeEvent(ev);
  if (prev.eventClosed && !S.eventClosed) { ev = createEvent({ now: now(), seed: Math.floor(Math.random() * 1e9), before: 0, history: false }); snapWatch = null; }
  render(prev);
}

function runPending(p) {
  if (p.kind === 'search') dispatch({ type: 'searchDone', photos: search(ev, atBooth, now()) });
  if (p.kind === 'deliver') dispatch({ type: 'delivered', ok: true });
}

let lastLive = 0;
function loop() {
  const t = now();
  const fired = tickEvent(ev, t);
  for (const p of pending.filter((x) => x.at <= t)) { pending = pending.filter((x) => x !== p); runPending(p); }
  while (feedQueue.length && feedQueue[0].at <= t) { const f = feedQueue.shift(); dispatch({ type: 'frame', now: f.at, obs: { ...f.obs, t: f.at } }); }
  if (t - S.now >= 250) dispatch({ type: 'tick', now: t });
  if (fired.length || t - lastLive >= 300) { lastLive = t; renderLive(t); }
  requestAnimationFrame(loop);
}

function resetBooth() {
  S = { ...initialAt(S.settings, now()), stats: S.stats, eventClosed: S.eventClosed, pinFails: S.pinFails, lockedUntil: S.lockedUntil };
  lastObs = null; feedQueue = []; pending = []; rendered = { screen: null };
  render(null);
}

function stepUp(two) {
  pending = [];
  if (S.screen !== 'scan') resetBooth();
  atBooth = guestSel;
  const seed = Math.floor(Math.random() * 1e6);
  const frames = two ? twoPeople({ seed }) : approach({ seed, blinkAfterMs: 650 + Math.random() * 700 });
  const t0 = frames[0].t, at = now();
  feedQueue = frames.map((f) => ({ at: at + (f.t - t0), obs: f }));
  const r = $('#kiosk').getBoundingClientRect();
  if (r.bottom < 80 || r.top > window.innerHeight - 80) $('#kiosk').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  note(two
    ? `${guestLabel(atBooth)} and a friend step in together. The screen asks for one person at a time, and scans ${guestLabel(atBooth)} once the friend steps away.`
    : `${guestLabel(atBooth)} steps up. The screen scans on its own, no buttons.`);
}

// ---------- Kiosk: drawing ----------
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

const square = (id, prefix) => sceneSvg(photo(id), 240, 240, { slice: true, idPrefix: prefix });
// A delivered copy: the photo with the watermark as it was set when the guest sent it.
const copySvg = (id, settings, prefix, label) => sceneSvg(photo(id), 360, 240, { idPrefix: prefix, label, overlay: watermarkSvg(360, 240, settings, `w${prefix}${id}`) });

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
    h('p', { class: 'k-foot' }, `${TEXT.noTouch.ar} · `, enSpan(TEXT.noTouch.en)));
}

function tile(id) {
  const on = S.selected.includes(id);
  const fresh = isNew(photo(id), now());
  return h('button', {
    class: `k-ph ${on ? 'sel' : ''}`, 'data-id': id, 'aria-pressed': on ? 'true' : 'false',
    'aria-label': `صورة ${toArabicDigits(id + 1)}${fresh ? ' جديدة' : ''} / Photo${fresh ? ', new' : ''}`,
    html: square(id, 't') + (fresh ? `<span class="k-new">${TEXT.newBadge.ar}</span>` : '') + `<span class="tick" aria-hidden="true">${on ? '✓' : ''}</span>`,
    onclick: () => dispatch({ type: 'tap', id }),
  });
}

function renderPhotos() {
  shownCount = Math.min(S.results.length, 30);
  const grid = h('div', { class: 'k-grid', id: 'kGrid', tabindex: '0', 'aria-label': 'الصور / Photos', onscroll: (e) => { dispatch({ type: 'scroll' }); moreTiles(e.target); } }, S.results.slice(0, shownCount).map(tile));
  const n = S.results.length;
  const all = S.selected.length === n;
  return h('div', { class: 'k' },
    pills(1),
    h('div', { class: 'k-head' },
      h('div', {}, h('p', { class: 'k-title' }, foundAr(n)), en(`We found ${photosEn(n)} of you · tap to select`, 'k-sub')),
      h('button', { class: 'k-outline', id: 'kAll', onclick: () => dispatch({ type: 'selectAll' }) }, all ? TEXT.clearAll.ar : TEXT.selectAll.ar)),
    grid,
    n > shownCount ? h('p', { class: 'k-more' }, `${TEXT.swipeMore.ar} · `, enSpan(TEXT.swipeMore.en)) : null,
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${n + 2} ${n + 2}" aria-hidden="true"><path d="${d}" fill="#111"/></svg>`;
}

const ERR = { badPhone: TEXT.badPhone, sendFailed: TEXT.sendFailed };
function country() { return COUNTRIES.find((c) => c.cc === S.cc) || COUNTRIES[0]; }
function nextCc() { const i = COUNTRIES.findIndex((c) => c.cc === S.cc); dispatch({ type: 'setCountry', cc: COUNTRIES[(i + 1) % COUNTRIES.length].cc }); }

function phoneField() {
  const c = country();
  return h('div', { class: 'k-input' },
    h('button', { class: 'k-cc', 'aria-label': `Country code +${c.cc}, ${c.en}. Tap to change`, onclick: nextCc }, `+${c.cc}`),
    h('input', {
      id: 'kPhone', inputmode: 'none', autocomplete: 'off', placeholder: c.hint, 'aria-label': 'رقم واتساب / WhatsApp number', value: S.phone,
      onfocus: () => { if (!S.pad) dispatch({ type: 'openPad' }); },
      onclick: () => { if (!S.pad) dispatch({ type: 'openPad' }); },
      oninput: (e) => dispatch({ type: 'typePhone', value: e.target.value }),
      onkeydown: (e) => { if (e.key === 'Enter') dispatch({ type: 'sendWhatsApp' }); },
    }));
}
function errLine() {
  const err = S.error && ERR[S.error];
  return err ? [h('p', { class: 'k-err', role: 'alert' }, err.ar), en(err.en, 'k-err')] : null;
}

function renderSend() {
  if (S.pad) return renderSendPad();
  const send = () => (S.phone.trim() ? dispatch({ type: 'sendWhatsApp' }) : dispatch({ type: 'openPad' }));
  return h('div', { class: 'k' },
    pills(2),
    h('p', { class: 'k-title' }, TEXT.sendTitle.ar), en(TEXT.sendTitle.en, 'k-sub'),
    h('div', { class: 'k-strip' }, S.selected.slice(0, 4).map((id) => h('span', { class: 'mini', html: square(id, 'm') })), h('span', { class: 'k-count' }, selectedAr(S.selected.length)), h('button', { class: 'k-link', onclick: () => dispatch({ type: 'edit' }) }, TEXT.edit.ar)),
    h('div', { class: 'k-card gold k-qrcard' },
      h('span', { class: 'k-tag' }, `${TEXT.fastest.ar} · `, enSpan(TEXT.fastest.en)),
      h('button', { class: 'k-qr', 'aria-label': 'QR code for your photos. Demo: tap to open it on the guest\'s phone', html: qrSvg(galleryUrl(token)), onclick: () => dispatch({ type: 'qrOpened' }) }),
      h('p', { class: 'k-label' }, TEXT.qrLine.ar), en(TEXT.qrLine.en, 'k-sub')),
    S.settings.whatsapp ? [
      h('p', { class: 'k-or' }, `${TEXT.or.ar} · `, enSpan(TEXT.or.en)),
      h('div', { class: 'k-card' },
        h('p', { class: 'k-label' }, `${TEXT.whatsapp.ar} `, enSpan(TEXT.whatsapp.en)),
        h('div', { class: 'k-field' }, phoneField(), h('button', { class: 'k-btn small', onclick: send }, TEXT.send.ar)),
        errLine()),
    ] : null);
}

function renderSendPad() {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', ''];
  return h('div', { class: 'k' },
    pills(2),
    h('p', { class: 'k-title k-sm' }, `${TEXT.whatsapp.ar}`), en(`${TEXT.whatsapp.en} · ${photosEn(S.selected.length)}`, 'k-sub'),
    h('div', { class: 'k-card k-padcard' },
      h('p', { class: 'k-label' }, `${TEXT.whatsappNumber.ar} `, enSpan(TEXT.whatsappNumber.en)),
      phoneField(),
      errLine()),
    h('div', { class: 'k-keys', role: 'group', 'aria-label': 'Number pad' }, keys.map((k) => {
      if (!k) return h('span');
      if (k === 'back') return h('button', { class: 'k-key back', 'aria-label': 'Delete / حذف', onclick: () => dispatch({ type: 'padKey', key: 'back' }) }, '⌫');
      return h('button', { class: 'k-key', onclick: () => dispatch({ type: 'padKey', key: k }) }, h('b', {}, k), h('i', { 'aria-hidden': 'true' }, toArabicDigits(k)));
    })),
    h('div', { class: 'k-padfoot' },
      h('button', { class: 'k-link', onclick: () => dispatch({ type: 'closePad' }) }, `${TEXT.back.ar} · `, enSpan(TEXT.back.en)),
      h('button', { class: 'k-btn', id: 'kSendWa', onclick: () => dispatch({ type: 'sendWhatsApp' }) }, `${TEXT.send.ar} · `, enSpan(TEXT.send.en))));
}

function renderCenter(kind) {
  if (kind === 'sending') return h('div', { class: 'k' }, pills(2), h('div', { class: 'k-center' }, h('div', { class: 'k-spin', 'aria-hidden': 'true' }), h('p', { class: 'k-title' }, TEXT.sending.ar), en(TEXT.sending.en, 'k-sub')));
  if (kind === 'nophotos') {
    const left = noPhotosSecondsLeft(S);
    return h('div', { class: 'k' }, pills(1), h('div', { class: 'k-center' }, h('p', { class: 'k-title' }, TEXT.noPhotosTitle.ar), en(TEXT.noPhotosTitle.en, 'k-sub'), h('p', { class: 'k-body' }, TEXT.noPhotosBody.ar), en(TEXT.noPhotosBody.en, 'k-sub'), h('button', { class: 'k-btn ghost', onclick: () => dispatch({ type: 'rescan' }) }, `${TEXT.scanAgain.ar} · `, enSpan(TEXT.scanAgain.en))),
      h('p', { class: 'k-foot', id: 'kLeft' }, `${resetLineAr(left)} · `, enSpan(resetLineEn(left))));
  }
  const left = doneSecondsLeft(S);
  const check = h('svg', { svg: 1, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { svg: 1, d: 'M5 12.5l4.2 4.2L19 7', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  const sub = S.channel === 'qr' ? TEXT.checkPhone : TEXT.checkWhatsApp;
  return h('div', { class: 'k' },
    h('div', { class: 'k-center' }, h('div', { class: 'k-check' }, check),
      h('p', { class: 'k-title' }, TEXT.sentTitle.ar), en(`${TEXT.sentTitle.en} ${sub.en}`, 'k-sub'),
      h('p', { class: 'k-body' }, sentAr(S.delivered, S.channel)),
      h('div', { class: 'k-thanks' }, h('p', { class: 'k-label' }, TEXT.thanks.ar), en(TEXT.thanks.en, 'k-sub')),
      h('button', { class: 'k-btn', onclick: () => dispatch({ type: 'restart' }) }, TEXT.startAgain.ar)),
    h('p', { class: 'k-foot', id: 'kLeft' }, `${resetLineAr(left)} · `, enSpan(resetLineEn(left))));
}

function renderPin() {
  const locked = S.now < S.lockedUntil;
  return h('div', { class: 'k' },
    h('p', { class: 'k-title' }, TEXT.pinTitle.ar), en(TEXT.pinTitle.en, 'k-sub'),
    h('div', { class: 'k-dots', role: 'img', 'aria-label': `${S.pinEntry.length} of 4 digits` }, [0, 1, 2, 3].map((i) => h('i', { class: i < S.pinEntry.length ? 'on' : '' }))),
    locked ? [h('p', { class: 'k-hint' }, TEXT.pinLocked.ar), en(`${TEXT.pinLocked.en} (${Math.ceil((S.lockedUntil - S.now) / 60000)} min)`, 'k-hint-en')] : (S.pinFails ? en(`Wrong PIN (${S.pinFails} of 5)`, 'k-hint-en') : en('Demo PIN: 2468', 'k-hint-en')),
    h('div', { class: 'k-pad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', ''].map((d) => (d ? h('button', { 'aria-label': d, onclick: () => dispatch({ type: 'pinDigit', d }) }, toArabicDigits(d)) : h('span')))),
    h('p', { class: 'k-foot' }, h('button', { class: 'k-link', onclick: () => dispatch({ type: 'pinCancel' }) }, 'إلغاء · ', enSpan('Cancel'))));
}

const THEME_NAMES = { navy: ['كحلي وذهبي', 'Navy & gold'], ivory: ['عاجي ووردي', 'Ivory & rose'], emerald: ['زمردي وذهبي', 'Emerald & gold'] };
const SAMPLE = () => search(ev, 0, Infinity)[0] ?? ev.photos[0]?.id ?? 0;
function previewHtml() { return ev.photos.length ? copySvg(SAMPLE(), S.settings, 'p') : ''; }
function ago(t) { const s = Math.max(0, Math.round((now() - t) / 1000)); return s < 60 ? `${s} s ago` : `${Math.floor(s / 60)} min ago`; }
function ftpLines() {
  return ev.cams.map((c) => h('p', {}, enSpan(`photographer-${c.id} · ${c.brand}`), enSpan(S.eventClosed ? 'event closed' : `last photo ${ago(c.last)}`)));
}

function renderSettings() {
  const st = S.settings;
  const save = (patch) => dispatch({ type: 'saveSettings', patch });
  const row = (label, control, cls = '') => h('label', { class: cls }, h('span', {}, label), control);
  const chk = (key) => h('input', { type: 'checkbox', checked: !!st[key], onchange: (e) => save({ [key]: e.target.checked }) });
  return h('div', { class: 'k' },
    h('p', { class: 'k-title k-sm' }, TEXT.pinTitle.ar), en(TEXT.pinTitle.en, 'k-sub'),
    h('div', { class: 'k-set' },
      row('الحفل · Event', h('input', { type: 'text', dir: 'auto', id: 'setName', value: st.eventName, maxlength: 60, 'aria-label': 'Event name', oninput: (e) => save({ eventName: e.target.value }) })),
      h('div', { class: 'k-setrow' }, h('span', {}, 'الألوان · Theme'),
        h('div', { class: 'k-swatches', role: 'radiogroup', 'aria-label': 'Theme' }, Object.entries(THEME_NAMES).map(([k, [ar, e]]) => h('button', { class: `k-swatch sw-${k}`, role: 'radio', 'aria-checked': st.theme === k ? 'true' : 'false', 'aria-label': `${ar} / ${e}`, title: e, onclick: () => save({ theme: k }) }, h('i', { 'aria-hidden': 'true' }))))),
      row('العلامة المائية · Watermark', chk('watermark')),
      st.watermark ? [
        row('النص · Text', h('input', { type: 'text', dir: 'auto', id: 'setWm', value: st.watermarkText, maxlength: 32, 'aria-label': 'Watermark text', oninput: (e) => save({ watermarkText: e.target.value }) })),
        h('div', { class: 'k-setrow' }, h('span', {}, 'الزاوية · Corner'),
          h('div', { class: 'k-seg', role: 'radiogroup', 'aria-label': 'Watermark corner' }, [['left', 'يسار · Left'], ['right', 'يمين · Right']].map(([k, t]) => h('button', { role: 'radio', 'aria-checked': st.watermarkCorner === k ? 'true' : 'false', onclick: () => save({ watermarkCorner: k }) }, t)))),
      ] : null,
      h('figure', { class: 'k-preview' }, h('div', { id: 'setPreview', html: previewHtml() }), h('figcaption', {}, st.watermark ? 'كما تصل للضيف · As the guest receives it' : 'بدون علامة مائية · No watermark')),
      row('واتساب · WhatsApp', chk('whatsapp')),
      h('div', { class: 'k-ftp', id: 'setFtp' }, ftpLines()),
      S.eventClosed
        ? [h('p', { class: 'k-hint' }, 'تم حذف بيانات الوجه · Face data deleted'), h('button', { class: 'k-outline', onclick: () => dispatch({ type: 'openEvent' }) }, 'فتح حفل جديد · Open a new event')]
        : h('button', { class: 'k-danger', onclick: () => dispatch({ type: 'closeEvent' }) }, 'إنهاء الحفل وحذف بيانات الوجه · Close event')),
    h('p', { class: 'k-foot' }, h('button', { class: 'k-btn small', onclick: () => dispatch({ type: 'closeSettings' }) }, 'رجوع · Back')));
}

const SCREEN_NAMES = { scan: 'Scan screen', searching: 'Finding your photos', photos: 'Your photos', nophotos: 'No photos yet', send: 'Send', sending: 'Sending', done: 'Sent', pin: 'Staff PIN', settings: 'Event settings' };
// What forces a full redraw of each screen; everything else is updated in place.
function sig(st) {
  switch (st.screen) {
    case 'scan': case 'searching': return 'cam';
    case 'photos': return `p:${st.results.join(',')}`;
    case 'send': return `s:${st.pad}:${st.error}:${st.cc}:${st.selected.length}:${st.settings.whatsapp}`;
    case 'pin': return `n:${st.pinEntry.length}:${st.lockedUntil}:${st.pinFails}:${st.now < st.lockedUntil}`;
    case 'settings': { const x = st.settings; return `x:${x.theme}:${x.watermark}:${x.watermarkCorner}:${x.whatsapp}:${st.eventClosed}`; }
    case 'done': return `d:${st.channel}:${st.delivered}`;
    default: return st.screen;
  }
}

function render(prev) {
  const k = $('#kiosk');
  const scr = S.screen;
  k.dataset.theme = S.settings.theme;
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
    if (focusId && ['kPhone', 'setName', 'setWm'].includes(focusId) && $('#' + focusId)) { const f = $('#' + focusId); f.focus(); if (f.setSelectionRange) f.setSelectionRange(f.value.length, f.value.length); }
  } else if (scr === 'scan' || scr === 'searching') {
    const cam = $('#kCam'); if (cam) cam.lastElementChild.replaceWith(camSvg(lastObs, scr === 'searching'));
    if (scr === 'scan') { const hint = TEXT.hints[S.hint] || TEXT.hints.noFace; $('#kHint').textContent = hint.ar; $('#kHintEn').textContent = hint.en; }
  } else if (scr === 'photos') updatePhotos();
  else if (scr === 'send') { const el = $('#kPhone'); if (el && el.value !== S.phone) el.value = S.phone; }
  else if (scr === 'settings') { const p = $('#setPreview'); if (p) p.innerHTML = previewHtml(); }
  else if (scr === 'done' || scr === 'nophotos') {
    const left = scr === 'done' ? doneSecondsLeft(S) : noPhotosSecondsLeft(S);
    const el = $('#kLeft'); if (el) { el.firstChild.textContent = `${resetLineAr(left)} · `; el.lastChild.textContent = resetLineEn(left); }
  }
  if (scr === 'scan' || scr === 'searching') $('#kBar').style.width = `${Math.round((scr === 'searching' ? 1 : S.progress) * 100)}%`;
  if (rendered.screen !== scr) { $('#kioskStatus').textContent = SCREEN_NAMES[scr] || scr; screenNote(scr, prev?.screen); }
  rendered = { screen: scr, sig: sig(S), searching: scr === 'searching' };
  renderHeld();
  phoneHint();
}

// ---------- "Try it" side card ----------
function note(text) { $('#playNote').textContent = text; }
function screenNote(scr, from) {
  if (demo) return; // a "Show me" run narrates itself
  const g = guestLabel(atBooth);
  if (scr === 'searching') note(`Scanned. The booth is searching tonight's photos for ${g}'s face.`);
  else if (scr === 'photos') note(`${g} sees only the photos they are in, newest first. Tap the ones you want, then Next (التالي).`);
  else if (scr === 'nophotos') note(`No photos of ${g} yet. Ask the photographer for one (right), wait a few seconds, then step up again.`);
  else if (scr === 'send') note('Tap the QR code on the booth (that is the guest\'s phone scanning it), or tap the WhatsApp field to type a number.');
  else if (scr === 'done') note(S.channel === 'qr' ? 'The guest\'s phone opened their photos. The booth clears itself in 10 seconds.' : 'One WhatsApp message arrived on the guest\'s phone. Tap View photos there. The booth clears itself in 10 seconds.');
  else if (scr === 'pin') note('Staff only: on the booth this opens by holding the top-left corner for 3 seconds.');
  else if (scr === 'settings') note('Change the theme or the watermark and watch the preview. Back returns to the Scan screen.');
  else if (scr === 'scan' && from && from !== 'pin' && from !== 'settings') note('Ready for the next guest. Nothing from the last visit is kept.');
}
function renderHeld() {
  const hd = held(S);
  const scan = hd.scanImage ? 'held for this search (deleted when it ends)' : 'none';
  const num = hd.contact ? 'held until the message is sent' : 'none';
  $('#heldLine').replaceChildren(h('span', { class: hd.scanImage ? 'warn' : 'ok' }, `Face scan on the booth: ${scan}`), h('span', { class: hd.contact ? 'warn' : 'ok' }, `WhatsApp number: ${num}`));
}

function setupTry() {
  const list = $('#guestList');
  GUESTS.forEach((g, i) => {
    list.append(h('label', {}, h('input', { type: 'radio', name: 'guest', value: g.id, checked: i === 0, onchange: () => { guestSel = g.id; $('#snapBtn').textContent = `Photographer takes a photo of ${g.label}`; } }),
      h('span', {}, h('b', {}, g.label), h('small', { id: `gc${g.id}` }, ''))));
  });
  $('#stepUp').addEventListener('click', () => { stopDemo(); stepUp(false); });
  $('#twoUp').addEventListener('click', () => { stopDemo(); stepUp(true); });
  $('#staffBtn').addEventListener('click', () => { stopDemo(); feedQueue = []; pending = []; dispatch({ type: 'cornerHold' }); });
  $('#showQr').addEventListener('click', () => showMe('qr'));
  $('#showWa').addEventListener('click', () => showMe('whatsapp'));
  // A real touch on the booth screen stops a demo run (the run's own taps are not real touches).
  $('#kiosk').addEventListener('pointerdown', (e) => { if (e.isTrusted) stopDemo(); });
  $('#resetBtn').addEventListener('click', () => { stopDemo(); resetAll(); });
  $('#snapBtn').addEventListener('click', () => {
    const p = snap(ev, guestSel, now());
    if (!p) return;
    snapWatch = { id: p.id, guest: guestSel };
    renderLive(now());
  });
  let holdT = null;
  const corner = $('#corner');
  corner.addEventListener('pointerdown', () => { holdT = setTimeout(() => { feedQueue = []; pending = []; dispatch({ type: 'cornerHold' }); }, 3000); });
  for (const e of ['pointerup', 'pointerleave', 'pointercancel']) corner.addEventListener(e, () => clearTimeout(holdT));
}

function resetAll() {
  ev = createEvent({ now: now() });
  S = initialAt(DEFAULT_SETTINGS, now());
  lastObs = null; feedQueue = []; pending = []; rendered = { screen: null }; snapWatch = null;
  phone = { view: 'idle' };
  note(''); $('#snapNote').textContent = '';
  render(null); renderPhone(); renderLive(now(), true);
}

// ---------- Live feed from the cameras ----------
let liveSig = '';
function renderLive(t, force) {
  for (const g of GUESTS) {
    const n = countFor(ev, g.id, t);
    const el = $(`#gc${g.id}`);
    const txt = n === 0 ? (g.late ? 'just arrived, no photos yet' : 'no photos yet') : `in ${photosEn(n)} so far`;
    if (el.textContent !== txt) el.textContent = txt;
  }
  $('#feedTotal').textContent = fmt(received(ev, t));
  const live = ev.photos.filter((p) => p.live && p.t <= t).sort((a, b) => b.t - a.t).slice(0, 4);
  const s = (ev.closed ? 'closed:' : '') + live.map((p) => `${p.id}:${stage(p, t, ev)}`).join('|');
  if (s !== liveSig || force) {
    liveSig = s;
    const rows = live.map((p) => {
      const st = stage(p, t, ev);
      const guests = p.people.filter((x) => x < GUESTS.length).map(guestLabel);
      return h('li', { class: `st-${st}` },
        h('span', { class: 'f-thumb', html: sceneSvg(p, 120, 80, { idPrefix: 'f' }) }),
        h('span', { class: 'f-text' },
          h('b', {}, p.file), h('span', {}, `photographer-${p.by} · ${p.brand}`),
          h('span', { class: 'f-st' }, st === 'dropped' ? 'not indexed: event closed' : st === 'sending' ? 'on its way from the camera…' : st === 'indexing' ? 'checking the file, finding faces…' : `searchable ${fmt((p.searchable - p.t) / 1000, 1)} s after the shutter`),
          guests.length ? h('span', { class: 'f-tag' }, `${guests.join(', ')} ${guests.length > 1 ? 'are' : 'is'} in it`) : null));
    });
    const head = ev.closed ? [h('li', { class: 'f-empty closed' }, 'Event closed: face data deleted, nothing more is indexed.')] : [];
    $('#feedList').replaceChildren(...head, ...(rows.length ? rows : ev.closed ? [] : [h('li', { class: 'f-empty' }, 'Waiting for the next photo…')]));
  }
  const snapBtn = $('#snapBtn');
  snapBtn.disabled = !!ev.closed;
  if (snapWatch) {
    const p = photo(snapWatch.id);
    const st = p ? stage(p, t) : 'searchable';
    const g = guestLabel(snapWatch.guest);
    const msg = st === 'searchable'
      ? `${p.file} of ${g} can be found now. Step up as ${g} to see it, marked جديدة (New).`
      : `${p.file} of ${g} is on its way to the booth…`;
    if ($('#snapNote').textContent !== msg) $('#snapNote').textContent = msg;
  }
  if (S.screen === 'settings') { const f = $('#setFtp'); if (f) f.replaceChildren(...ftpLines()); }
  if (phone.view === 'idle') { const c = $('#phClock'); if (c && c.textContent !== clock(t)) c.textContent = clock(t); }
}

// ---------- The guest's phone ----------
function toPhone(view, via) {
  const st = S.settings;
  phone = {
    view, via, photos: S.selected.slice(), token, at: clock(now()),
    snap: { eventName: st.eventName, eventDate: st.eventDate, theme: st.theme, watermark: st.watermark, watermarkText: st.watermarkText, watermarkCorner: st.watermarkCorner, galleryDays: st.galleryDays },
  };
  renderPhone();
}

function fill(tpl, vals) { return tpl.replace(/\{\{(\d)\}\}/g, (_, i) => vals[Number(i) - 1]); }

function renderPhone() {
  const scr = $('#phoneScreen');
  const P = phone;
  let view, status;
  if (P.view === 'idle') {
    view = h('div', { class: 'ph-lock' },
      h('p', { class: 'ph-time', id: 'phClock' }, clock(now())),
      h('p', { class: 'ph-date' }, 'Thursday 7 January'),
      h('div', { class: 'ph-hint' }, h('p', {}, 'What the guest gets appears here.'), h('p', { id: 'phHint' }, phoneHintText())));
    status = '';
  } else if (P.view === 'chat') {
    const n = P.photos.length, s = P.snap;
    const body = fill(TEMPLATE.languages.ar.body, [s.eventName, toArabicDigits(n), toArabicDigits(s.galleryDays)]);
    view = h('div', { class: 'ph-chat', dir: 'rtl', lang: 'ar' },
      h('div', { class: 'ph-chathead' }, h('span', { class: 'ph-av', 'aria-hidden': 'true' }, 'ز'), h('span', {}, h('b', { lang: 'en', dir: 'ltr' }, 'Zaffa Booth ✓'), h('small', {}, 'حساب تجاري · Business'))),
      h('div', { class: 'ph-msgs' },
        h('p', { class: 'ph-day' }, 'اليوم · Today'),
        h('div', { class: 'ph-bubble' },
          h('div', { class: 'ph-cover', html: copySvg(P.photos[0], s, 'c') }),
          h('p', { class: 'ph-body' }, body),
          h('p', { class: 'ph-meta', lang: 'en', dir: 'ltr' }, `${P.at} ✓✓`),
          h('button', { class: 'ph-action', onclick: () => { phone = { ...phone, view: 'gallery' }; renderPhone(); } }, `↗ ${TEMPLATE.languages.ar.button}`))),
      h('p', { class: 'ph-caption', lang: 'en', dir: 'ltr' }, 'One message per guest: a watermarked cover photo and a link to all their photos.'));
    status = 'A WhatsApp message arrived on the guest\'s phone';
  } else {
    const s = P.snap;
    const n = P.photos.length;
    view = h('div', { class: 'ph-web' },
      h('div', { class: 'ph-url', lang: 'en', dir: 'ltr' },
        P.via === 'whatsapp' ? h('button', { class: 'ph-back', 'aria-label': 'Back to the WhatsApp message', onclick: () => { const { open, ...rest } = phone; phone = { ...rest, view: 'chat' }; renderPhone(); } }, '‹') : null,
        h('span', { 'aria-hidden': 'true' }, '🔒 '), galleryUrl(P.token).replace('https://', '')),
      h('div', { class: 'pg', 'data-theme': s.theme, dir: 'rtl', lang: 'ar' },
        h('div', { class: 'pg-head' },
          h('p', { class: 'pg-event', dir: 'auto' }, s.eventName),
          h('p', { class: 'pg-title' }, TEXT.gallery.ar), en(`${TEXT.gallery.en} · ${photosEn(n)}`, 'pg-sub'),
          h('button', { class: 'pg-save', onclick: () => toast(`On a real phone this saves ${photosEn(n)} to the camera roll, each with the watermark.`) }, `${TEXT.saveAll.ar} · `, enSpan(TEXT.saveAll.en))),
        h('div', { class: 'pg-grid' }, P.photos.map((id, i) => h('button', { class: 'pg-ph', html: copySvg(id, s, 'g', `Photo ${i + 1} of ${n}, open`), onclick: () => { phone = { ...phone, open: id }; renderPhone(); } }))),
        h('p', { class: 'pg-foot' }, `الرابط يعمل لمدة ${daysAr(s.galleryDays)} · `, enSpan(`Link works for ${s.galleryDays} days`))),
      P.open !== undefined ? h('div', { class: 'pg-view', role: 'dialog', 'aria-label': 'Photo' },
        h('button', { class: 'pg-close', 'aria-label': 'Close', onclick: () => { const { open, ...rest } = phone; phone = rest; renderPhone(); } }, '✕'),
        h('div', { class: 'pg-big', html: copySvg(P.open, s, 'v') }),
        h('button', { class: 'pg-save', onclick: () => toast('On a real phone this saves the photo, with the watermark.') }, `${TEXT.save.ar} · `, enSpan(TEXT.save.en))) : null);
    status = P.open !== undefined ? 'Photo opened on the guest\'s phone' : `The guest's phone shows their ${photosEn(n)}`;
  }
  scr.replaceChildren(view);
  $('#phoneStatus').textContent = status;
}

let toastT = null;
function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200);
}

// ---------- "Show me": a whole visit played on the booth, one click ----------
let demo = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function stopDemo() {
  if (!demo) return;
  demo.stopped = true; demo = null;
  for (const b of ['#showQr', '#showWa']) $(b).disabled = false;
  $$('.tap-cue').forEach((el) => el.classList.remove('tap-cue'));
}
async function showMe(channel) {
  stopDemo();
  const me = demo = { stopped: false };
  for (const b of ['#showQr', '#showWa']) $(b).disabled = true;
  const alive = () => { if (me.stopped) throw new Error('stopped'); };
  const wait = async (ms) => { await sleep(ms); alive(); };
  const until = async (pred, ms = 9000) => { const t0 = now(); while (!pred()) { if (now() - t0 > ms) throw new Error('timeout'); await wait(60); } };
  const tap = async (target, hold = 340) => {
    const el = typeof target === 'string' ? $(target) : target;
    if (!el) throw new Error('missing');
    el.classList.add('tap-cue'); await wait(hold); el.classList.remove('tap-cue');
    el.click(); await wait(120);
  };
  try {
    if (!(S.screen === 'send' && S.selected.length)) {
      guestSel = 0; $('#guestList input[value="0"]').checked = true; $('#snapBtn').textContent = `Photographer takes a photo of ${GUESTS[0].label}`;
      stepUp(false);
      await until(() => S.screen === 'photos' || S.screen === 'nophotos');
      if (S.screen === 'nophotos') throw new Error('nophotos');
      note(`The booth found ${photosEn(S.results.length)} of ${GUESTS[0].label}. Picking three…`);
      await wait(900);
      for (const el of $$('#kGrid .k-ph').slice(0, 3)) { await tap(el); await wait(200); }
      note('Three photos picked. Next…');
      await tap('#kNext');
      await until(() => S.screen === 'send');
      await wait(900);
    }
    if (channel === 'qr') {
      note('The guest points their phone camera at the QR code on the booth…');
      await tap('.k-qr', 900);
      note('Their photos open on their phone, with your watermark. Tap a photo on the phone to see it large.');
    } else {
      if (!S.settings.whatsapp) throw new Error('nowa');
      note('The guest taps the WhatsApp field and types their number…');
      await tap('#kPhone');
      await until(() => S.pad);
      for (const d of '0501234567') await tap($$('.k-keys .k-key').find((k) => k.querySelector('b')?.textContent === d), 160);
      await tap('#kSendWa', 450);
      await until(() => phone.view === 'chat', 6000);
      note('One WhatsApp message arrives with a watermarked cover photo. Opening "View photos"…');
      await wait(2600);
      const a = $('.ph-action'); if (a) await tap(a, 600);
      note('The link opens all their photos, with your watermark. Tap ‹ on the phone to go back to the message.');
    }
  } catch (e) {
    if (e.message === 'nophotos') note('This event has no photos (it was closed in staff settings). Press "Reset the demo", then try again.');
    else if (e.message === 'nowa') note('WhatsApp is turned off in staff settings. Turn it on there, or use ▶ QR code.');
    else if (e.message !== 'stopped') note('The demo stopped part way. Press the button again.');
  } finally {
    if (demo === me) stopDemo();
  }
}

// What the phone tells someone trying it by hand.
function phoneHintText() {
  switch (S.screen) {
    case 'searching': return 'The booth is finding this guest\'s photos…';
    case 'photos': return 'On the booth: tap a few photos, then التالي (Next).';
    case 'send': return 'On the booth: tap the QR code to scan it with this phone, or type a WhatsApp number.';
    case 'sending': return 'Sending to WhatsApp…';
    default: return 'Press ▶ QR code or ▶ WhatsApp below and watch the booth do it.';
  }
}
function phoneHint() { const el = $('#phHint'); if (el) { const t = phoneHintText(); if (el.textContent !== t) el.textContent = t; } }

// ---------- Start ----------
setupTry();
render(null);
renderPhone();
renderLive(now(), true);
requestAnimationFrame(loop);
document.documentElement.dataset.ready = '1';
