// The booth as one state machine: Scan -> (searching) -> Your photos -> Send -> Done -> Scan.
// One guest at a time: the scan is taken only when a single face fills the oval (capture.mjs), and the
// search is for that face alone. Every way back to Scan goes through wipe(): results, selection and the
// WhatsApp number are cleared, and the scan (image and face template) is held only between capture and
// the end of the search. Delivery is by QR code or WhatsApp; there is no email.
// Pure function step(state, event), so the same transitions run in the browser and in Node tests.
import { gateInit, gateStep, GATE } from './capture.mjs';
import { normalizePhone } from './phone.mjs';

export const TIMEOUTS = Object.freeze({ photosIdleMs: 45000, sendIdleMs: 60000, noPhotosMs: 12000, doneMs: 10000, searchMs: 20000, sendingMs: 30000, pinIdleMs: 30000, settingsIdleMs: 120000 });

export function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
export const pinHash = (pin) => fnv1a(`zaffa-pin:${pin}`);

export const THEMES = Object.freeze(['navy', 'ivory', 'emerald']);
export const CORNERS = Object.freeze(['right', 'left']);
export const MAX_PHONE_DIGITS = 15;

// What staff set per event in the PIN-protected settings.
export const DEFAULT_SETTINGS = Object.freeze({
  eventName: 'Hamad & Latifa', eventDate: '2027-01-07', theme: 'navy',
  watermark: true, watermarkText: 'ZAFFA BOOTH', watermarkCorner: 'right',
  whatsapp: true, liveness: true, galleryDays: 30, pinHash: pinHash('2468'),
});

// Everything that belongs to one guest's visit. wipe() puts all of it back.
const CLEAN = Object.freeze({
  hint: 'noFace', progress: 0,
  scanHeld: false, templateHeld: false, contactHeld: false,
  results: [], selected: [],
  cc: '971', phone: '', pad: false, error: null,
  channel: null, delivered: 0, pinEntry: '',
});

export function initial(settings = DEFAULT_SETTINGS, now = 0) {
  return {
    ...CLEAN, gate: gateInit(), screen: 'scan', now, since: now, lastTouch: now,
    pinFails: 0, lockedUntil: 0,
    settings: { ...settings },
    eventClosed: false,
    stats: { sessions: 0, captures: 0, wipes: 0, resets: 0, timeouts: 0, rescans: 0, sentQr: 0, sentWhatsApp: 0, pinLockouts: 0 },
  };
}

const go = (s, screen) => ({ ...s, screen, since: s.now, lastTouch: s.now });
const bump = (s, key, by = 1) => ({ ...s, stats: { ...s.stats, [key]: s.stats[key] + by } });
const touch = (s, patch = {}) => ({ ...s, ...patch, lastTouch: s.now });

export function wipe(s, reason) {
  let n = { ...s, ...CLEAN, gate: gateInit(), screen: 'scan', since: s.now, lastTouch: s.now };
  n = bump(n, 'resets');
  if (reason === 'timeout') n = bump(n, 'timeouts');
  if (reason === 'rescan') n = bump(n, 'rescans');
  return n;
}

// Settings arrive from a form: keep only known keys with sane values.
export function cleanSettings(patch) {
  const out = {};
  if (typeof patch.eventName === 'string') out.eventName = patch.eventName.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (typeof patch.watermarkText === 'string') out.watermarkText = patch.watermarkText.replace(/\s+/g, ' ').trim().slice(0, 32);
  if (THEMES.includes(patch.theme)) out.theme = patch.theme;
  if (CORNERS.includes(patch.watermarkCorner)) out.watermarkCorner = patch.watermarkCorner;
  for (const k of ['watermark', 'whatsapp', 'liveness']) if (typeof patch[k] === 'boolean') out[k] = patch[k];
  return out;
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
      const photos = s.eventClosed ? [] : ev.photos.slice();
      s = bump({ ...s, scanHeld: false, templateHeld: false, results: photos, selected: [] }, 'wipes');
      return go(s, photos.length ? 'photos' : 'nophotos');
    }
    case 'searchFailed': {
      if (s.screen !== 'searching') return s;
      return wipe(bump({ ...s, scanHeld: false, templateHeld: false }, 'wipes'), 'error');
    }
    case 'tap': {
      if (s.screen !== 'photos' || !s.results.includes(ev.id)) return s;
      const on = s.selected.includes(ev.id);
      const sel = on ? s.selected.filter((x) => x !== ev.id) : s.results.filter((x) => x === ev.id || s.selected.includes(x));
      return touch(s, { selected: sel });
    }
    case 'selectAll': {
      if (s.screen !== 'photos') return s;
      const all = s.selected.length === s.results.length;
      return touch(s, { selected: all ? [] : s.results.slice() });
    }
    case 'scroll':
      if (s.screen === 'photos' || s.screen === 'send') return touch(s);
      return s;
    case 'next':
      if (s.screen !== 'photos' || s.selected.length === 0) return s;
      return go({ ...s, error: null, pad: false }, 'send');
    case 'rescan':
      if (s.screen !== 'photos' && s.screen !== 'nophotos') return s;
      return wipe(s, 'rescan');
    case 'edit':
      if (s.screen !== 'send') return s;
      return go({ ...s, error: null, pad: false }, 'photos');
    case 'setCountry':
      if (s.screen !== 'send') return s;
      return touch(s, { cc: ev.cc, error: null });
    case 'openPad':
      if (s.screen !== 'send' || !s.settings.whatsapp) return s;
      return touch(s, { pad: true });
    case 'closePad':
      if (s.screen !== 'send') return s;
      return touch(s, { pad: false, error: null });
    case 'padKey': {
      if (s.screen !== 'send' || !s.pad) return s;
      if (ev.key === 'back') return touch(s, { phone: s.phone.slice(0, -1), error: null });
      if (!/^[0-9]$/.test(String(ev.key))) return s;
      if (s.phone.replace(/\D/g, '').length >= MAX_PHONE_DIGITS) return touch(s);
      return touch(s, { phone: s.phone + ev.key, error: null });
    }
    case 'typePhone':
      if (s.screen !== 'send') return s;
      return touch(s, { phone: String(ev.value).slice(0, 24), error: null });
    case 'sendWhatsApp': {
      if (s.screen !== 'send' || !s.settings.whatsapp) return s;
      const p = normalizePhone(s.phone, s.cc);
      if (!p.ok) return touch(s, { error: 'badPhone' });
      return go({ ...s, channel: 'whatsapp', contactHeld: true, error: null, pad: false }, 'sending');
    }
    case 'qrOpened':
      if (s.screen !== 'send') return s;
      return bump(go({ ...s, channel: 'qr', delivered: s.selected.length, phone: '', pad: false, error: null }, 'done'), 'sentQr');
    case 'delivered': {
      if (s.screen !== 'sending') return s;
      if (!ev.ok) return go({ ...s, contactHeld: false, error: 'sendFailed' }, 'send');
      return bump(go({ ...s, contactHeld: false, phone: '', delivered: s.selected.length }, 'done'), 'sentWhatsApp');
    }
    case 'restart':
      if (s.screen !== 'done') return s;
      return wipe(s, 'restart');
    case 'cornerHold':
      if (s.screen === 'searching' || s.screen === 'sending' || s.screen === 'pin' || s.screen === 'settings') return s;
      return go({ ...wipe(s, 'staff'), pinEntry: '' }, 'pin');
    case 'pinDigit': {
      if (s.screen !== 'pin') return s;
      if (s.now < s.lockedUntil) return touch(s);
      const entry = (s.pinEntry + String(ev.d)).slice(0, 4);
      if (entry.length < 4) return touch(s, { pinEntry: entry });
      if (pinHash(entry) === s.settings.pinHash) return go({ ...s, pinEntry: '', pinFails: 0 }, 'settings');
      const fails = s.pinFails + 1;
      if (fails >= 5) return bump(touch(s, { pinEntry: '', pinFails: 0, lockedUntil: s.now + 300000 }), 'pinLockouts');
      return touch(s, { pinEntry: '', pinFails: fails });
    }
    case 'pinCancel':
      if (s.screen !== 'pin') return s;
      return go({ ...s, pinEntry: '' }, 'scan');
    case 'saveSettings':
      if (s.screen !== 'settings') return s;
      return touch(s, { settings: { ...s.settings, ...cleanSettings(ev.patch || {}) } });
    case 'closeSettings':
      if (s.screen !== 'settings') return s;
      return go(s, 'scan');
    case 'closeEvent':
      if (s.screen !== 'settings') return s;
      return touch(s, { eventClosed: true });
    case 'openEvent':
      if (s.screen !== 'settings') return s;
      return touch(s, { eventClosed: false });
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
    scanImage: s.scanHeld, faceTemplate: s.templateHeld, contact: s.contactHeld || s.phone !== '',
    selection: s.selected.length, results: s.results.length,
  };
}

// Seconds left on the Done and No-photos screens, for "Resets in N seconds".
export const doneSecondsLeft = (s) => Math.max(0, Math.ceil((TIMEOUTS.doneMs - (s.now - s.since)) / 1000));
export const noPhotosSecondsLeft = (s) => Math.max(0, Math.ceil((TIMEOUTS.noPhotosMs - (s.now - s.since)) / 1000));
