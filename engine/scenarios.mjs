// Scripted guests for the booth: the same event lists drive the page's "Play this guest", the Node tests
// and the Kotlin parity run. Each scenario says what must be true at the end.
import { approach, twoPeople, phonePhoto, darkThenLight } from './feed.mjs';
import { matchAt } from './wedding.mjs';

const VISIT = 23 * 60 + 10; // the booth demo runs at 23:10, after the cake

const frames = (list) => list.map((obs) => ({ type: 'frame', now: obs.t, obs }));
const ticks = (from, to, step = 1000) => { const out = []; for (let t = from; t <= to; t += step) out.push({ type: 'tick', now: t }); return out; };
const lastNow = (evs) => evs.reduce((m, e) => Math.max(m, e.now ?? 0), 0);

// Pick guests from the simulated night by how many photos the booth would show them at 23:10.
export function pickGuests(sim) {
  const shown = (g) => { const r = matchAt(sim, g.id, VISIT); return r.found.length + r.wrong.length; };
  const fam = sim.guests.filter((g) => g.role === 'family');
  const cousin = fam.find((g) => { const n = shown(g); return n >= 12 && n <= 16; }) || fam[0];
  const close = sim.guests.filter((g) => g.role === 'close family').map((g) => ({ g, n: shown(g) })).sort((a, b) => b.n - a.n)[0].g;
  const friend = sim.guests.filter((g) => g.role === 'friends').find((g) => shown(g) >= 5 && shown(g) <= 9) || sim.guests[40];
  return { cousin, close, friend };
}

export function resultsFor(sim, guest) {
  const r = matchAt(sim, guest.id, VISIT);
  return [...r.found, ...r.wrong].sort((a, b) => a - b);
}

export function buildScenarios(sim) {
  const { cousin, close, friend } = pickGuests(sim);
  const S = [];
  const after = (evs, ms) => lastNow(evs) + ms;

  // 1. A cousin finds 14 photos, picks 3, sends to WhatsApp typing Arabic digits.
  {
    const photos = resultsFor(sim, cousin);
    const ev = frames(approach({ seed: 11 }));
    ev.push({ type: 'searchDone', now: after(ev, 1300), photos });
    let t = after(ev, 2500);
    for (const id of photos.slice(0, 3)) { ev.push({ type: 'tap', now: t, id }); t += 900; }
    ev.push({ type: 'next', now: t + 600 });
    ev.push({ type: 'typePhone', now: t + 4000, value: '٠٥٠ ١٢٣ ٤٥٦٧' });
    ev.push({ type: 'sendWhatsApp', now: t + 5200 });
    ev.push({ type: 'delivered', now: t + 6400, ok: true });
    ev.push(...ticks(t + 7400, t + 6400 + 10000));
    S.push({ id: 'cousin', title: `Cousin, ${photos.length} photos`, note: 'Picks three, types the number in Arabic digits, gets one WhatsApp message with a link.', guest: cousin.id, photos, events: ev,
      expect: (s, tr) => [
        ['captured without a button', tr.some((x) => x.screen === 'searching')],
        ['scan wiped when the search ended', tr.find((x) => x.screen === 'photos')?.scanHeld === false],
        ['Arabic digits accepted', tr.some((x) => x.screen === 'sending')],
        ['one WhatsApp delivery', s.stats.sentWhatsApp === 1],
        ['back to Scan after 10 s', s.screen === 'scan'],
        ['nothing held after reset', !s.scanHeld && !s.templateHeld && !s.contactHeld && s.selected.length === 0 && s.phone === ''],
      ] });
  }
  // 2. Close family with hundreds of photos: Select all, phone camera on the QR.
  {
    const photos = resultsFor(sim, close);
    const ev = frames(approach({ seed: 12, blinkAfterMs: 1200 }));
    ev.push({ type: 'searchDone', now: after(ev, 1600), photos });
    ev.push({ type: 'scroll', now: after(ev, 3000) });
    ev.push({ type: 'selectAll', now: after(ev, 2500) });
    ev.push({ type: 'next', now: after(ev, 1200) });
    ev.push({ type: 'qrOpened', now: after(ev, 6000) });
    ev.push({ type: 'restart', now: after(ev, 2500) });
    S.push({ id: 'close', title: `Close family, ${photos.length} photos`, note: 'Selects all; one QR link carries every photo, however many.', guest: close.id, photos, events: ev,
      expect: (s, tr) => [
        ['hundreds of results', photos.length >= 100],
        ['select all picked every photo', tr.some((x) => x.screen === 'photos' && x.selected.length === photos.length)],
        ['QR delivery counted', s.stats.sentQr === 1],
        ['Start again wipes', s.screen === 'scan' && s.selected.length === 0],
      ] });
  }
  // 3. Arrived late, not photographed yet.
  {
    const ev = frames(approach({ seed: 13 }));
    ev.push({ type: 'searchDone', now: after(ev, 1200), photos: [] });
    ev.push(...ticks(after(ev, 1000), after(ev, 12500)));
    S.push({ id: 'late', title: 'Arrived late, no photos yet', note: 'Told to try again after the next dance; the screen resets itself.', guest: null, photos: [], events: ev,
      expect: (s, tr) => [['no-photos screen shown', tr.some((x) => x.screen === 'nophotos')], ['reset after 12 s', s.screen === 'scan' && s.stats.timeouts === 1]] });
  }
  // 4. Two people step in together.
  {
    const ev = frames(twoPeople({}));
    S.push({ id: 'two', title: 'Two guests step in together', note: 'No scan while two faces fill the frame; the scan happens once one steps away.', guest: null, photos: [], events: ev,
      expect: (s, tr) => [['asked for one at a time', tr.some((x) => x.hint === 'oneAtATime')], ['no scan while both were in frame', tr.filter((x) => x.hint === 'oneAtATime').every((x) => x.screen === 'scan')], ['scanned after one left', s.screen === 'searching']] });
  }
  // 5. Someone holds up a phone with a guest's photo.
  {
    const ev = frames(phonePhoto({}));
    S.push({ id: 'phone', title: 'A phone held up with someone’s photo', note: 'Steady, eyes open, never blinks: no scan, so nobody else’s photos are shown.', guest: null, photos: [], events: ev,
      expect: (s, tr) => [['never scanned', s.stats.captures === 0], ['asked to blink', tr.some((x) => x.hint === 'blink')]] });
  }
  // 6. Walks away on Your photos.
  {
    const photos = resultsFor(sim, friend);
    const ev = frames(approach({ seed: 14 }));
    ev.push({ type: 'searchDone', now: after(ev, 1100), photos });
    ev.push({ type: 'tap', now: after(ev, 2000), id: photos[0] });
    ev.push({ type: 'tap', now: after(ev, 1200), id: photos[1] });
    ev.push(...ticks(after(ev, 1000), after(ev, 46000)));
    S.push({ id: 'walkaway', title: 'Walks away on Your photos', note: 'After 45 s without a touch the selection is cleared and the booth is ready for the next guest.', guest: friend.id, photos, events: ev,
      expect: (s) => [['reset by the idle timer', s.screen === 'scan' && s.stats.timeouts === 1], ['selection cleared', s.selected.length === 0 && s.results.length === 0]] });
  }
  // 7. Saudi cousin with a +966 number.
  {
    const photos = resultsFor(sim, friend).slice(0, 6);
    const ev = frames(approach({ seed: 15 }));
    ev.push({ type: 'searchDone', now: after(ev, 1200), photos });
    ev.push({ type: 'selectAll', now: after(ev, 2500) });
    ev.push({ type: 'next', now: after(ev, 1000) });
    ev.push({ type: 'setCountry', now: after(ev, 1500), cc: '966' });
    ev.push({ type: 'typePhone', now: after(ev, 3500), value: '055 123 4567' });
    ev.push({ type: 'sendWhatsApp', now: after(ev, 900) });
    ev.push({ type: 'delivered', now: after(ev, 1300), ok: true });
    S.push({ id: 'gulf', title: 'Saudi cousin, +966 number', note: 'Taps the +971 prefix to switch country; the local 05 form is accepted.', guest: friend.id, photos, events: ev,
      expect: (s, tr) => [['country switched', tr.some((x) => x.cc === '966')], ['sent', s.stats.sentWhatsApp === 1 && s.screen === 'done']] });
  }
  // 8. Email with a slip in the domain.
  {
    const photos = resultsFor(sim, friend).slice(0, 4);
    const ev = frames(approach({ seed: 16 }));
    ev.push({ type: 'searchDone', now: after(ev, 1200), photos });
    ev.push({ type: 'tap', now: after(ev, 2000), id: photos[0] });
    ev.push({ type: 'next', now: after(ev, 900) });
    ev.push({ type: 'typeEmail', now: after(ev, 6000), value: 'noura.k@gmial.com' });
    ev.push({ type: 'sendEmail', now: after(ev, 800) });
    ev.push({ type: 'useSuggestion', now: after(ev, 1500) });
    ev.push({ type: 'sendEmail', now: after(ev, 700) });
    ev.push({ type: 'delivered', now: after(ev, 1500), ok: true });
    S.push({ id: 'email', title: 'Email with a typo', note: '"gmial.com" gets a one-tap "Did you mean gmail.com?" instead of a lost email.', guest: friend.id, photos, events: ev,
      expect: (s, tr) => [['suggestion offered', tr.some((x) => x.error === 'didYouMean')], ['sent to the corrected address', s.stats.sentEmail === 1]] });
  }
  // 9. Wrong photos: rescan.
  {
    const photos = resultsFor(sim, friend).slice(0, 5);
    const ev = frames(approach({ seed: 17 }));
    ev.push({ type: 'searchDone', now: after(ev, 1100), photos });
    ev.push({ type: 'rescan', now: after(ev, 4000) });
    S.push({ id: 'notme', title: 'Not my photos', note: '"Not me? Scan again" clears the results and starts a fresh scan.', guest: friend.id, photos, events: ev,
      expect: (s) => [['back on Scan', s.screen === 'scan'], ['results wiped', s.results.length === 0], ['counted as a rescan', s.stats.rescans === 1]] });
  }
  // 10. Dim corner of the hall.
  {
    const ev = frames(darkThenLight({}));
    S.push({ id: 'dark', title: 'Dim corner of the hall', note: 'Asked to step into the light; scans once the face is lit by the booth frame.', guest: null, photos: [], events: ev,
      expect: (s, tr) => [['told it was too dark', tr.some((x) => x.hint === 'dark')], ['scanned once lit', s.screen === 'searching']] });
  }
  // 11. Staff: PIN lockout, then settings and closing the event.
  {
    const ev = [{ type: 'cornerHold', now: 1000 }];
    let t = 1500;
    for (let k = 0; k < 5; k++) for (const d of '1111') { ev.push({ type: 'pinDigit', now: t, d }); t += 250; }
    for (const d of '2468') { ev.push({ type: 'pinDigit', now: t, d }); t += 250; }
    t += 301000;
    for (const d of '2468') { ev.push({ type: 'pinDigit', now: t, d }); t += 250; }
    ev.push({ type: 'saveSettings', now: t + 2000, patch: { liveness: true, whatsapp: true, retentionDays: 30 } });
    ev.push({ type: 'closeEvent', now: t + 5000 });
    ev.push({ type: 'closeSettings', now: t + 6000 });
    S.push({ id: 'staff', title: 'Staff: PIN and closing the event', note: 'Five wrong PINs lock the pad for 5 minutes; the right PIN opens event settings.', guest: null, photos: [], events: ev,
      expect: (s, tr) => [['locked after 5 wrong PINs', s.stats.pinLockouts === 1], ['right PIN ignored while locked', tr.filter((x) => x.screen === 'settings').length > 0 && tr.findIndex((x) => x.screen === 'settings') > 24], ['event closed', s.eventClosed]] });
  }
  // 12. WhatsApp delivery fails, guest uses the QR instead.
  {
    const photos = resultsFor(sim, friend).slice(0, 3);
    const ev = frames(approach({ seed: 18 }));
    ev.push({ type: 'searchDone', now: after(ev, 1200), photos });
    ev.push({ type: 'selectAll', now: after(ev, 1800) });
    ev.push({ type: 'next', now: after(ev, 900) });
    ev.push({ type: 'typePhone', now: after(ev, 4000), value: '+971 55 765 4321' });
    ev.push({ type: 'sendWhatsApp', now: after(ev, 800) });
    ev.push({ type: 'delivered', now: after(ev, 4000), ok: false });
    ev.push({ type: 'qrOpened', now: after(ev, 5000) });
    S.push({ id: 'fallback', title: 'WhatsApp fails, QR instead', note: 'A failed send returns to Send with the error shown; the QR still works.', guest: friend.id, photos, events: ev,
      expect: (s, tr) => [['error shown', tr.some((x) => x.error === 'sendFailed')], ['number forgotten after the failure', tr.filter((x) => x.error === 'sendFailed').every((x) => !x.contactHeld)], ['delivered by QR', s.stats.sentQr === 1]] });
  }
  return S;
}

export function runScenario(step, initial, sc) {
  let s = initial();
  const trace = [];
  for (const e of sc.events) { s = step(s, e); trace.push(s); }
  const checks = sc.expect(s, trace).map(([name, ok]) => ({ name, ok: !!ok }));
  return { final: s, trace, checks };
}
