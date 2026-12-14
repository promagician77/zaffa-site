// The booth as one state machine: Scan -> (searching) -> Your photos -> Send -> Done -> Scan.
// Every way back to Scan goes through wipe(): selection, contact details and results are cleared, and the
// scan (image and face template) is held only between capture and the end of the search.
// Pure function step(state, event) so the same transitions run in the browser, in Node tests and in Kotlin.
import { gateInit, gateStep, GATE } from './capture.mjs';
import { normalizePhone } from './phone.mjs';
import { checkEmail } from './email.mjs';

export const TIMEOUTS = Object.freeze({ photosIdleMs: 45000, sendIdleMs: 60000, noPhotosMs: 12000, doneMs: 10000, searchMs: 20000, sendingMs: 30000, pinIdleMs: 30000, settingsIdleMs: 120000 });

export function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
export const pinHash = (pin) => fnv1a(`zaffa-pin:${pin}`);

export const DEFAULT_SETTINGS = Object.freeze({
  eventName: 'Hamad & Latifa', eventDate: '2026-12-18', hall: 'women', strictness: 'strict',
  whatsapp: true, email: true, liveness: true, retentionDays: 30, pinHash: pinHash('2468'),
});

export function initial(settings = DEFAULT_SETTINGS, now = 0) {
  return {
    screen: 'scan', now, since: now, lastTouch: now,
    gate: gateInit(), hint: 'noFace', progress: 0,
    scanHeld: false, templateHeld: false, contactHeld: false,
    results: [], selected: [],
    cc: '971', phone: '', email: '', error: null, suggestion: null,
    channel: null, delivered: 0,
    pinEntry: '', pinFails: 0, lockedUntil: 0,
    settings: { ...settings },
    eventClosed: false,
    stats: { sessions: 0, captures: 0, wipes: 0, resets: 0, timeouts: 0, rescans: 0, sentQr: 0, sentWhatsApp: 0, sentEmail: 0, pinLockouts: 0 },
  };
}

const go = (s, screen) => ({ ...s, screen, since: s.now, lastTouch: s.now });
const bump = (s, key, by = 1) => ({ ...s, stats: { ...s.stats, [key]: s.stats[key] + by } });

export function wipe(s, reason) {
  let n = {
    ...s, screen: 'scan', since: s.now, lastTouch: s.now, gate: gateInit(), hint: 'noFace', progress: 0,
    scanHeld: false, templateHeld: false, contactHeld: false, results: [], selected: [],
    cc: '971', phone: '', email: '', error: null, suggestion: null, channel: null, delivered: 0, pinEntry: '',
  };
  n = bump(n, 'resets');
  if (reason === 'timeout') n = bump(n, 'timeouts');
  if (reason === 'rescan') n = bump(n, 'rescans');
  return n;
}

export function step(s0, ev) {
  let s = ev.now !== undefined ? { ...s0, now: Math.max(s0.now, ev.now) } : s0;
  const T = TIMEOUTS;
  switch (ev.type) {
    case 'frame': {
      if (s.screen !== 'scan') return s;
      const cfg = { ...GATE, liveness: !!s.settings.liveness };
      const r = gateStep(s.gate, ev.obs, cfg);
      s = { ...s, gate: r.g, hint: r.hint, progress: r.progress };
      if (r.capture) {
        s = go({ ...s, scanHeld: true, templateHeld: true }, 'searching');
        s = bump(bump(s, 'captures'), 'sessions');
      }
      return s;
    }
    case 'searchDone': {
      if (s.screen !== 'searching') return s;
      s = bump({ ...s, scanHeld: false, templateHeld: false, results: ev.photos.slice(), selected: [] }, 'wipes');
      return go(s, ev.photos.length ? 'photos' : 'nophotos');
    }
    case 'searchFailed': {
      if (s.screen !== 'searching') return s;
      return wipe(bump({ ...s, scanHeld: false, templateHeld: false }, 'wipes'), 'error');
    }
    case 'tap': {
      if (s.screen !== 'photos' || !s.results.includes(ev.id)) return s;
      const on = s.selected.includes(ev.id);
      const sel = on ? s.selected.filter((x) => x !== ev.id) : s.results.filter((x) => x === ev.id || s.selected.includes(x));
      return { ...s, selected: sel, lastTouch: s.now };
    }
    case 'selectAll': {
      if (s.screen !== 'photos') return s;
      const all = s.selected.length === s.results.length;
      return { ...s, selected: all ? [] : s.results.slice(), lastTouch: s.now };
    }
    case 'scroll':
      if (s.screen === 'photos' || s.screen === 'send') return { ...s, lastTouch: s.now };
      return s;
    case 'next':
      if (s.screen !== 'photos' || s.selected.length === 0) return s;
      return go({ ...s, error: null }, 'send');
    case 'rescan':
      if (s.screen !== 'photos' && s.screen !== 'nophotos') return s;
      return wipe(s, 'rescan');
    case 'edit':
      if (s.screen !== 'send') return s;
      return go({ ...s, error: null, suggestion: null }, 'photos');
    case 'setCountry':
      if (s.screen !== 'send') return s;
      return { ...s, cc: ev.cc, error: null, lastTouch: s.now };
    case 'typePhone':
      if (s.screen !== 'send') return s;
      return { ...s, phone: String(ev.value), error: null, lastTouch: s.now };
    case 'typeEmail':
      if (s.screen !== 'send') return s;
      return { ...s, email: String(ev.value), error: null, suggestion: null, lastTouch: s.now };
    case 'sendWhatsApp': {
      if (s.screen !== 'send' || !s.settings.whatsapp) return s;
      const p = normalizePhone(s.phone, s.cc);
      if (!p.ok) return { ...s, error: 'badPhone', lastTouch: s.now };
      return go({ ...s, channel: 'whatsapp', contactHeld: true, error: null }, 'sending');
    }
    case 'sendEmail': {
      if (s.screen !== 'send' || !s.settings.email) return s;
      const e = checkEmail(s.email);
      if (!e.ok) return { ...s, error: 'badEmail', lastTouch: s.now };
      if (e.suggestion && !ev.asTyped) return { ...s, error: 'didYouMean', suggestion: e.suggestion, lastTouch: s.now };
      return go({ ...s, channel: 'email', contactHeld: true, error: null, suggestion: null }, 'sending');
    }
    case 'useSuggestion':
      if (s.screen !== 'send' || !s.suggestion) return s;
      return { ...s, email: s.suggestion, suggestion: null, error: null, lastTouch: s.now };
    case 'qrOpened':
      if (s.screen !== 'send') return s;
      return bump(go({ ...s, channel: 'qr', delivered: s.selected.length }, 'done'), 'sentQr');
    case 'delivered': {
      if (s.screen !== 'sending') return s;
      if (!ev.ok) return go({ ...s, contactHeld: false, error: 'sendFailed' }, 'send');
      const key = s.channel === 'email' ? 'sentEmail' : 'sentWhatsApp';
      return bump(go({ ...s, contactHeld: false, phone: '', email: '', delivered: s.selected.length }, 'done'), key);
    }
    case 'restart':
      if (s.screen !== 'done') return s;
      return wipe(s, 'restart');
    case 'cornerHold':
      if (s.screen === 'searching' || s.screen === 'sending' || s.screen === 'pin' || s.screen === 'settings') return s;
      return go({ ...wipe(s, 'staff'), pinEntry: '' }, 'pin');
    case 'pinDigit': {
      if (s.screen !== 'pin') return s;
      if (s.now < s.lockedUntil) return { ...s, lastTouch: s.now };
      const entry = (s.pinEntry + String(ev.d)).slice(0, 4);
      if (entry.length < 4) return { ...s, pinEntry: entry, lastTouch: s.now };
      if (pinHash(entry) === s.settings.pinHash) return go({ ...s, pinEntry: '', pinFails: 0 }, 'settings');
      const fails = s.pinFails + 1;
      if (fails >= 5) return bump({ ...s, pinEntry: '', pinFails: 0, lockedUntil: s.now + 300000, lastTouch: s.now }, 'pinLockouts');
      return { ...s, pinEntry: '', pinFails: fails, lastTouch: s.now };
    }
    case 'pinCancel':
      if (s.screen !== 'pin') return s;
      return go({ ...s, pinEntry: '' }, 'scan');
    case 'saveSettings':
      if (s.screen !== 'settings') return s;
      return { ...s, settings: { ...s.settings, ...ev.patch }, lastTouch: s.now };
    case 'closeSettings':
      if (s.screen !== 'settings') return s;
      return go(s, 'scan');
    case 'closeEvent':
      if (s.screen !== 'settings') return s;
      return { ...s, eventClosed: true, lastTouch: s.now };
    case 'tick': {
      const idle = s.now - s.lastTouch, inScreen = s.now - s.since;
      if (s.screen === 'photos' && idle >= T.photosIdleMs) return wipe(s, 'timeout');
      if (s.screen === 'send' && idle >= T.sendIdleMs) return wipe(s, 'timeout');
      if (s.screen === 'nophotos' && inScreen >= T.noPhotosMs) return wipe(s, 'timeout');
      if (s.screen === 'done' && inScreen >= T.doneMs) return wipe(s, 'timeout');
      if (s.screen === 'searching' && inScreen >= T.searchMs) return wipe(bump({ ...s, scanHeld: false, templateHeld: false }, 'wipes'), 'timeout');
      if (s.screen === 'sending' && inScreen >= T.sendingMs) return go({ ...s, contactHeld: false, error: 'sendFailed' }, 'send');
      if (s.screen === 'pin' && idle >= T.pinIdleMs) return go({ ...s, pinEntry: '' }, 'scan');
      if (s.screen === 'settings' && idle >= T.settingsIdleMs) return go(s, 'scan');
      return s;
    }
    default:
      return s;
  }
}

// What personal data the booth holds right now (shown live on the demo page, asserted in tests).
export function held(s) {
  return {
    scanImage: s.scanHeld, faceTemplate: s.templateHeld, contact: s.contactHeld || s.phone !== '' || s.email !== '',
    selection: s.selected.length, results: s.results.length,
  };
}

// Seconds left on the Done screen, for "Resets in N seconds".
export const doneSecondsLeft = (s) => Math.max(0, Math.ceil((TIMEOUTS.doneMs - (s.now - s.since)) / 1000));
