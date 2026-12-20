// Engine tests: node tests/run.mjs (no dependencies). Writes a summary to tests/results.json.
import { writeFileSync } from 'node:fs';
import { step, initial, held, DEFAULT_SETTINGS, cleanSettings, TIMEOUTS } from '../engine/booth.mjs';
import { photosAr, selectedAr, daysAr, foundAr, sentAr, TEXT } from '../engine/arabic.mjs';
import { normalizePhone } from '../engine/phone.mjs';
import { approach, twoPeople, phonePhoto, randomFrames } from '../engine/feed.mjs';
import { createEvent, tickEvent, snap, search, received, stage, TIMING, GUESTS, closeEvent } from '../engine/event.mjs';
import { watermarkSvg, watermarkLayout } from '../engine/watermark.mjs';
import { galleryToken, whatsappTemplate, checkPayload } from '../engine/delivery.mjs';
import { rng } from '../engine/rng.mjs';

const suites = [];
let cur = null;
function suite(name, fn) { cur = { name, pass: 0, total: 0, fails: [] }; fn(); suites.push(cur); }
function ok(cond, msg) { cur.total++; if (cond) cur.pass++; else if (cur.fails.length < 10) cur.fails.push(msg); }

const run = (events, s = initial()) => { const trace = []; for (const e of events) { s = step(s, e); trace.push(s); } return { s, trace }; };
const frames = (list, t0 = 0) => list.map((obs) => ({ type: 'frame', now: t0 + obs.t, obs: { ...obs, t: t0 + obs.t } }));
const last = (evs) => evs.reduce((m, e) => Math.max(m, e.now ?? 0), 0);
function toPhotos(photos = [3, 5, 8, 13]) {
  const ev = frames(approach({ seed: 7 }));
  ev.push({ type: 'searchDone', now: last(ev) + 1200, photos });
  return ev;
}

suite('arabic', () => {
  for (let n = 0; n <= 2000; n++) {
    const s = photosAr(n);
    const m = n % 100;
    if (n === 0) ok(s === 'لا صور', `0 -> ${s}`);
    else if (n === 1) ok(s === 'صورة واحدة', `1 -> ${s}`);
    else if (n === 2) ok(s === 'صورتان', `2 -> ${s}`);
    else if (m >= 3 && m <= 10) ok(s.endsWith(' صور'), `${n} -> ${s}`);
    else ok(s.endsWith(' صورة'), `${n} -> ${s}`);
  }
  ok(selectedAr(2) === 'صورتان مختارتان', 'dual adjective');
  ok(foundAr(12) === 'وجدنا ١٢ صورة لك', 'found 12, as in the design');
  ok(daysAr(30) === '٣٠ يومًا' && daysAr(7) === '٧ أيام', 'days');
  ok(sentAr(3, 'qr').endsWith('على جوالك') && sentAr(3, 'whatsapp').endsWith('على واتساب'), 'sent lines');
  ok(!JSON.stringify(TEXT).toLowerCase().includes('email') && !JSON.stringify(TEXT).includes('البريد'), 'no email text left');
});

suite('phone', () => {
  const cases = [
    ['٠٥٠ ١٢٣ ٤٥٦٧', '971', '+971501234567'], ['0501234567', '971', '+971501234567'], ['501234567', '971', '+971501234567'],
    ['+971 55 765 4321', '971', '+971557654321'], ['00971557654321', '971', '+971557654321'], ['055 123 4567', '966', '+966551234567'],
    ['9123 4567', '968', '+96891234567'],
  ];
  for (const [input, cc, want] of cases) { const r = normalizePhone(input, cc); ok(r.ok && r.e164 === want, `${input} (+${cc}) -> ${JSON.stringify(r)}`); }
  for (const bad of ['', '12345', '0401234567', 'abc', '+1 202 555 0100']) ok(!normalizePhone(bad, '971').ok, `rejects ${bad}`);
});

suite('booth flows', () => {
  ok(!('email' in DEFAULT_SETTINGS) && !('email' in initial()), 'no email in settings or state');
  // WhatsApp with the number pad.
  {
    const ev = toPhotos();
    let t = last(ev);
    ev.push({ type: 'tap', now: t += 800, id: 3 }, { type: 'tap', now: t += 600, id: 8 }, { type: 'tap', now: t += 600, id: 5 });
    ev.push({ type: 'next', now: t += 700 }, { type: 'openPad', now: t += 900 });
    for (const k of '0501234567') ev.push({ type: 'padKey', now: t += 250, key: k });
    ev.push({ type: 'sendWhatsApp', now: t += 600 }, { type: 'delivered', now: t += 1500, ok: true });
    for (let k = 0; k <= 10; k++) ev.push({ type: 'tick', now: t + 1000 * (k + 1) });
    const { s, trace } = run(ev);
    ok(trace.some((x) => x.screen === 'searching'), 'captured with no button');
    ok(trace.filter((x) => x.scanHeld).every((x) => x.screen === 'searching'), 'scan held only while searching');
    ok(trace.find((x) => x.screen === 'photos').scanHeld === false, 'scan gone when the search ended');
    const sel = trace.find((x) => x.screen === 'send').selected;
    ok(JSON.stringify(sel) === '[3,5,8]', `selection kept in photo order: ${sel}`);
    ok(trace.some((x) => x.screen === 'sending' && x.contactHeld && !x.pad), 'number held only while sending');
    ok(s.stats.sentWhatsApp === 1 && s.screen === 'scan', 'one WhatsApp send, then back to Scan');
    const h = held(s);
    ok(!h.scanImage && !h.faceTemplate && !h.contact && h.selection === 0 && h.results === 0, 'nothing held after reset');
  }
  // QR.
  {
    const ev = toPhotos([1, 2]);
    let t = last(ev);
    ev.push({ type: 'selectAll', now: t += 900 }, { type: 'next', now: t += 600 }, { type: 'qrOpened', now: t += 4000 }, { type: 'restart', now: t += 2000 });
    const { s, trace } = run(ev);
    ok(trace.some((x) => x.screen === 'done' && x.channel === 'qr' && x.delivered === 2), 'QR delivers both photos');
    ok(s.stats.sentQr === 1 && s.screen === 'scan' && s.selected.length === 0, 'Start again wipes');
  }
  // Wrong number, then a failed send.
  {
    const ev = toPhotos();
    let t = last(ev);
    ev.push({ type: 'selectAll', now: t += 900 }, { type: 'next', now: t += 600 }, { type: 'openPad', now: t += 500 });
    for (const k of '12345') ev.push({ type: 'padKey', now: t += 200, key: k });
    ev.push({ type: 'sendWhatsApp', now: t += 400 });
    let r = run(ev);
    ok(r.s.screen === 'send' && r.s.error === 'badPhone' && r.s.pad, 'bad number stays on the pad with an error');
    const ev2 = [...ev, { type: 'padKey', now: t += 200, key: 'back' }];
    for (let k = 0; k < 6; k++) ev2.push({ type: 'padKey', now: t += 200, key: 'back' });
    for (const k of '557654321') ev2.push({ type: 'padKey', now: t += 200, key: k });
    ev2.push({ type: 'sendWhatsApp', now: t += 400 }, { type: 'delivered', now: t += 3000, ok: false });
    r = run(ev2);
    ok(r.trace.some((x) => x.screen === 'sending'), 'fixed number is sent');
    ok(r.s.screen === 'send' && r.s.error === 'sendFailed' && !r.s.contactHeld, 'failed send returns to Send, number released');
    const r3 = run([...ev2, { type: 'qrOpened', now: t += 2000 }]);
    ok(r3.s.screen === 'done' && r3.s.channel === 'qr', 'QR still works after a failed send');
  }
  // Email events from the old design do nothing.
  {
    const ev = toPhotos();
    let t = last(ev);
    ev.push({ type: 'selectAll', now: t += 900 }, { type: 'next', now: t += 600 });
    const before = run(ev).s;
    const after = step(step(before, { type: 'typeEmail', value: 'a@b.com', now: t + 100 }), { type: 'sendEmail', now: t + 200 });
    ok(after.screen === 'send' && !('email' in after) && after.channel === null, 'email events ignored');
  }
  // Two people: no scan until one steps away. Phone photo: never scanned.
  {
    const { s, trace } = run(frames(twoPeople({})));
    const both = trace.filter((x) => x.hint === 'oneAtATime');
    ok(both.length > 0 && both.every((x) => x.screen === 'scan' && !x.scanHeld), 'no scan while two faces are in frame');
    ok(s.screen === 'searching', 'scans once the second person leaves');
    ok(run(frames(phonePhoto({}))).s.stats.captures === 0, 'a held-up phone photo is never scanned');
  }
  // No photos yet, idle on photos, idle on send.
  {
    const ev = frames(approach({ seed: 3 }));
    ev.push({ type: 'searchDone', now: last(ev) + 1000, photos: [] });
    const t = last(ev);
    for (let k = 1; k <= 13; k++) ev.push({ type: 'tick', now: t + k * 1000 });
    const { s, trace } = run(ev);
    ok(trace.some((x) => x.screen === 'nophotos') && s.screen === 'scan' && s.stats.timeouts === 1, 'no-photos screen resets after 12 s');
    const ev2 = toPhotos(); const t2 = last(ev2);
    ev2.push({ type: 'tap', now: t2 + 500, id: 5 }, { type: 'tick', now: t2 + 500 + TIMEOUTS.photosIdleMs });
    const r2 = run(ev2);
    ok(r2.s.screen === 'scan' && r2.s.selected.length === 0, 'walk away on Your photos: cleared after 45 s');
    const ev3 = toPhotos(); const t3 = last(ev3);
    ev3.push({ type: 'tap', now: t3 + 500, id: 5 }, { type: 'next', now: t3 + 900 }, { type: 'openPad', now: t3 + 1200 }, { type: 'padKey', now: t3 + 1400, key: '0' }, { type: 'tick', now: t3 + 1400 + TIMEOUTS.sendIdleMs });
    const r3 = run(ev3);
    ok(r3.s.screen === 'scan' && r3.s.phone === '' && !r3.s.pad, 'walk away on Send: number and pad cleared after 60 s');
  }
  // Staff: lockout, settings, close event.
  {
    const ev = [{ type: 'cornerHold', now: 1000 }];
    let t = 1500;
    for (let k = 0; k < 5; k++) for (const d of '1111') ev.push({ type: 'pinDigit', now: t += 250, d });
    for (const d of '2468') ev.push({ type: 'pinDigit', now: t += 250, d });
    let r = run(ev);
    ok(r.s.stats.pinLockouts === 1 && r.s.screen === 'pin', 'locked after 5 wrong PINs, right PIN ignored while locked');
    t += 301000;
    for (const d of '2468') ev.push({ type: 'pinDigit', now: t += 250, d });
    ev.push({ type: 'saveSettings', now: t += 500, patch: { theme: 'ivory', watermarkText: '  NOOR   EVENTS ', watermarkCorner: 'left', whatsapp: false, email: true, theme2: 'x' } });
    ev.push({ type: 'saveSettings', now: t += 500, patch: { theme: 'hotpink', eventName: 'x'.repeat(200) } });
    ev.push({ type: 'closeEvent', now: t += 500 }, { type: 'closeSettings', now: t += 500 });
    r = run(ev);
    const st = r.s.settings;
    ok(st.theme === 'ivory' && st.watermarkText === 'NOOR EVENTS' && st.watermarkCorner === 'left' && st.whatsapp === false, 'settings saved and cleaned');
    ok(!('email' in st) && !('theme2' in st) && st.eventName.length === 60, 'unknown keys and bad values dropped');
    ok(r.s.eventClosed && r.s.screen === 'scan', 'event closed');
    const after = run([...frames(approach({ seed: 9 }), t + 1000), { type: 'searchDone', now: t + 9000, photos: [1, 2, 3] }], r.s).s;
    ok(after.screen === 'nophotos' && after.results.length === 0, 'after Close event a scan finds nothing');
    const wa = run([...frames(approach({ seed: 9 }), t + 20000), { type: 'searchDone', now: t + 29000, photos: [] }, { type: 'openPad', now: t + 29500 }], { ...r.s, eventClosed: false }).s;
    ok(!wa.pad, 'WhatsApp off: no number pad');
  }
  // Random event streams: the invariants hold whatever guests and staff do.
  {
    const types = ['tap', 'selectAll', 'next', 'rescan', 'edit', 'openPad', 'closePad', 'padKey', 'sendWhatsApp', 'qrOpened', 'delivered', 'restart', 'cornerHold', 'pinDigit', 'pinCancel', 'closeSettings', 'tick', 'searchDone', 'searchFailed', 'scroll'];
    let bad = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const r = rng(seed);
      let s = initial();
      let t = 0;
      const fr = randomFrames(seed, 40);
      let fi = 0;
      for (let i = 0; i < 160; i++) {
        t += r.int(50, 4000);
        let e;
        if (r.chance(0.35) && fi < fr.length) e = { type: 'frame', obs: { ...fr[fi++], t }, now: t };
        else {
          const type = r.pick(types);
          e = { type, now: t, id: r.int(0, 20), key: r.pick(['0', '5', 'back', 'x']), d: r.pick(['2', '4', '6', '8']), ok: r.chance(0.7), photos: r.chance(0.2) ? [] : [1, 4, 7, 9] };
        }
        s = step(s, e);
        const viol = (s.scanHeld !== (s.screen === 'searching')) || (s.templateHeld !== s.scanHeld)
          || (s.screen === 'scan' && (s.results.length || s.selected.length || s.phone || s.pad || s.contactHeld))
          || (s.pad && s.screen !== 'send') || (s.contactHeld && s.screen !== 'sending')
          || s.selected.some((x) => !s.results.includes(x));
        if (viol) bad++;
        cur.total++; if (!viol) cur.pass++;
      }
    }
    ok(bad === 0, `${bad} invariant violations in 160,000 random steps`);
  }
});

suite('live event', () => {
  const ev = createEvent({ now: 0 });
  ok(search(ev, 0, 0).length === 12 && search(ev, 1, 0).length === 5 && search(ev, 2, 0).length === 0, 'start: 12, 5 and 0 photos');
  const fired = tickEvent(ev, 10 * 60000);
  ok(fired.length > 60, `cameras keep shooting (${fired.length} photos in 10 minutes)`);
  for (const g of GUESTS) for (const at of [0, 60000, 300000, 600000]) {
    const ids = search(ev, g.id, at);
    const P = (id) => ev.photos.find((x) => x.id === id);
    ok(ids.every((id) => { const p = P(id); return p.people.includes(g.id) && p.searchable <= at; }), `${g.label}: only photos they are in, only once searchable`);
    ok(ids.every((id, i) => i === 0 || P(ids[i - 1]).t >= P(id).t), `${g.label}: newest first`);
    const truth = ev.photos.filter((x) => x.people.includes(g.id) && x.searchable <= at).length;
    ok(ids.length === truth, `${g.label}: none missed`);
  }
  ok(fired.every((p) => p.searchable - p.t <= TIMING.transferMs[1] + TIMING.indexMs[1] && p.searchable > p.onBooth && p.onBooth > p.t), 'every photo searchable within 4.1 s of the shutter');
  ok(fired.every((p) => !p.people.includes(2)), 'Guest 3 gets photos only when a photographer takes one');
  const t = 10 * 60000;
  const p = snap(ev, 2, t);
  ok(stage(p, t) === 'sending' && search(ev, 2, t).length === 0, 'just taken: not yet searchable');
  ok(search(ev, 2, p.searchable).length === 1, 'searchable a few seconds later');
  ok(received(ev, t + 60000) === 1846 + ev.photos.filter((x) => x.live && x.onBooth <= t + 60000).length, 'counter');
  closeEvent(ev);
  ok(search(ev, 0, Infinity).length === 0 && tickEvent(ev, t + 3600000).length === 0 && snap(ev, 0, t) === null, 'closed: nothing found, nothing indexed');
  const fresh = createEvent({ now: 0, history: false, before: 0 });
  ok(GUESTS.every((g) => search(fresh, g.id, 0).length === 0), 'a new event starts empty');
});

suite('watermark', () => {
  const s = { ...DEFAULT_SETTINGS };
  const svg = watermarkSvg(360, 240, s, 'a');
  ok(svg.includes('ZAFFA BOOTH') && svg.includes('Hamad &amp; Latifa · 07.01.2027'), 'brand and event line');
  ok(svg.includes('direction="ltr"'), 'laid out left-to-right inside Arabic pages');
  ok(watermarkSvg(360, 240, { ...s, watermark: false }) === '', 'off means no mark');
  const evil = watermarkSvg(360, 240, { ...s, watermarkText: '<script>x</script>', eventName: '"><img>' }, 'b');
  ok(!evil.includes('<script>') && !evil.includes('<img>') && evil.includes('&lt;script&gt;'), 'text is escaped');
  for (const corner of ['left', 'right']) for (const [w, h] of [[360, 240], [2048, 1365], [240, 360]]) {
    const L = watermarkLayout(w, h, corner);
    ok(L.markX >= 0 && L.markX + L.mark * 0.72 <= w && L.markY >= 0 && L.lineY <= h, `${corner} ${w}x${h} inside the photo`);
    ok(corner === 'right' ? L.markX > w / 2 : L.markX < w / 2, `${corner} ${w}x${h} on the right side`);
  }
  ok(cleanSettings({ watermarkText: 'A'.repeat(80) }).watermarkText.length === 32, 'watermark text capped at 32');
});

suite('delivery', () => {
  const token = galleryToken(Array.from({ length: 16 }, (_, i) => (i * 37 + 11) % 256));
  ok(token.length === 26 && /^[a-z2-9]+$/.test(token), 'gallery token');
  const p = whatsappTemplate({ e164: '+971501234567', token, coverMediaId: '123', eventName: 'Hamad & Latifa', count: 3 });
  ok(checkPayload(p).length === 0, 'WhatsApp payload passes');
  ok(checkPayload({ ...p, type: 'image' }).length > 0 && checkPayload({ ...p, to: '+971' }).length > 0, 'bad payloads caught');
});

const total = suites.reduce((a, s) => a + s.total, 0), pass = suites.reduce((a, s) => a + s.pass, 0);
for (const s of suites) { console.log(`${s.pass === s.total ? 'ok  ' : 'FAIL'} ${s.name}: ${s.pass}/${s.total}`); for (const f of s.fails) console.log('     ', f); }
console.log(`${pass} of ${total} checks pass`);
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({ pass, total, suites: suites.map(({ name, pass, total }) => ({ name, pass, total })) }, null, 1));
process.exit(pass === total ? 0 : 1);
