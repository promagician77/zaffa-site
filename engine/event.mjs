// The live event: the photographers' cameras upload all night, and each photo becomes searchable on the
// booth a few seconds after the shutter (camera Wi-Fi transfer, file checks, face indexing). A search
// returns the photos the guest in front of the screen is in, newest first, as they stand at that moment.
// In this demo the people in each photo are known, so the search is exact; on the booth the same list
// comes from the on-device face index (faceindex.mjs). All times are milliseconds on the page's clock.
import { rng } from './rng.mjs';

export const PHOTOGRAPHERS = Object.freeze([
  { id: 'a', brand: 'Canon', prefix: 'IMG_', digits: 4, first: 4312 },
  { id: 'b', brand: 'Canon', prefix: 'IMG_', digits: 4, first: 4388 },
  { id: 'c', brand: 'Sony', prefix: 'DSC', digits: 5, first: 1207 },
]);

// Three guests for the demo. No roles or family groups: each is simply a person who may step up.
export const GUESTS = Object.freeze([
  { id: 0, label: 'Guest 1', start: 12, recent: 2 },
  { id: 1, label: 'Guest 2', start: 5, recent: 0 },
  { id: 2, label: 'Guest 3', start: 0, recent: 0, late: true },
]);

export const TIMING = Object.freeze({
  transferMs: [1300, 2600],   // camera to booth over the booth's Wi-Fi (FTP), one JPEG
  indexMs: [600, 1500],       // whole-file check + face detection + face vectors on the booth
  gapMs: [3500, 8000],        // time between photos arriving from the three cameras (the busy part of a night)
  withGuest: 0.15,            // share of live photos that include Guest 1 or Guest 2
  newForMs: 5 * 60000,        // a photo is marked "New" on the booth for 5 minutes
});

const PEOPLE_BY_TYPE = { portrait: [0, 1], candid: [1, 3], group: [3, 7] };

export function createEvent({ seed = 20270107, now = 0, before = 1846, history = true } = {}) {
  const ev = {
    r: rng(seed), now, startedAt: now, before, photos: [], nextId: 0, other: 1000,
    cams: PHOTOGRAPHERS.map((p) => ({ ...p, next: p.first, last: now })),
    nextArrival: now + 2500,
  };
  const r = ev.r;
  // Photos taken earlier tonight. Guest 1 also has a couple from the last few minutes.
  if (history) for (const g of GUESTS) {
    for (let i = 0; i < g.start; i++) {
      const ago = i < g.recent ? (50 + i * 95) * 1000 : r.int(8, 170) * 60000 + r.int(0, 59999);
      const p = makePhoto(ev, now - ago, [g.id]);
      p.live = false;
    }
  }
  for (const c of ev.cams) c.last = now - r.int(2000, 25000);
  ev.photos.sort((a, b) => a.t - b.t || a.id - b.id);
  return ev;
}

function makePhoto(ev, t, guests, type) {
  const r = ev.r;
  const cam = r.pick(ev.cams);
  const kind = type || r.weighted(['portrait', 'candid', 'group'], [0.35, 0.4, 0.25]);
  const [lo, hi] = PEOPLE_BY_TYPE[kind];
  const people = [...guests];
  for (let k = r.int(lo, hi); k > 0; k--) people.push(ev.other++);
  const file = `${cam.prefix}${String(cam.next++).padStart(cam.digits, '0')}.JPG`;
  const onBooth = t + r.int(...TIMING.transferMs);
  const searchable = onBooth + r.int(...TIMING.indexMs);
  const photo = { id: ev.nextId++, t, by: cam.id, brand: cam.brand, file, type: kind, people, onBooth, searchable, live: true };
  ev.photos.push(photo);
  return photo;
}

// Advance the event to `now`: the cameras keep shooting. Returns the photos whose shutter fired.
export function tickEvent(ev, now) {
  const fired = [];
  if (ev.closed) { ev.now = Math.max(ev.now, now); return fired; }
  while (ev.nextArrival <= now) {
    const t = ev.nextArrival;
    const r = ev.r;
    const guests = r.chance(TIMING.withGuest) ? [r.chance(0.6) ? 0 : 1] : [];
    fired.push(makePhoto(ev, t, guests));
    ev.nextArrival = t + r.int(...TIMING.gapMs);
  }
  ev.now = Math.max(ev.now, now);
  for (const p of fired) { const c = ev.cams.find((x) => x.id === p.by); c.last = Math.max(c.last, p.onBooth); }
  return fired;
}

// A photographer takes a photo with this guest in it, now.
export function snap(ev, guestId, now) {
  if (ev.closed) return null;
  const p = makePhoto(ev, now, [guestId], ev.r.chance(0.5) ? 'portrait' : 'candid');
  const c = ev.cams.find((x) => x.id === p.by); c.last = Math.max(c.last, p.onBooth);
  return p;
}

export const photoById = (ev, id) => ev.photos.find((p) => p.id === id);

// The booth's search for the face in front of the screen: photos this guest is in that are searchable now.
export function search(ev, guestId, now) {
  if (ev.closed) return [];
  return ev.photos
    .filter((p) => p.searchable <= now && p.people.includes(guestId))
    .sort((a, b) => b.t - a.t || b.id - a.id)
    .map((p) => p.id);
}
export const countFor = (ev, guestId, now) => search(ev, guestId, now).length;

// Photos received tonight (earlier ones + those that reached the booth since the page opened).
export const received = (ev, now) => ev.before + ev.photos.filter((p) => p.live && p.onBooth <= now).length;

// Where a photo is on its way from the camera to the search.
export function stage(p, now, ev = null) {
  if (ev?.closed && p.searchable > ev.closedAt) return 'dropped';
  if (now < p.onBooth) return 'sending';
  if (now < p.searchable) return 'indexing';
  return 'searchable';
}

export const isNew = (p, now) => now - p.t <= TIMING.newForMs;

// "Close event": the face data goes; nothing more is indexed for this event.
export function closeEvent(ev) { ev.closed = true; ev.closedAt = ev.now; }
