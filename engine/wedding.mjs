// A seeded wedding night: who is in which photo, when each photo becomes searchable on the booth,
// when guests come to the booth, what they find, pick and send. Every behaviour below is an ASSUMPTION
// (listed on the page and in README), there to size queues, uploads and running costs before a real wedding.
import { rng } from './rng.mjs';

export const DEFAULTS = Object.freeze({
  seed: 20261218, guests: 300, photos: 3000, booths: 1, participation: 0.6,
  start: 19.5 * 60, end: 24.5 * 60,                       // minutes after midnight of the wedding day
  channelMix: { qr: 0.45, whatsapp: 0.4, email: 0.15 },
  photographers: [
    { id: 'A', brand: 'Canon', share: 0.47, firstNo: 4120, overwrite: false, raw: false },
    { id: 'B', brand: 'Canon', share: 0.36, firstNo: 4188, overwrite: true, raw: false },
    { id: 'C', brand: 'Sony', share: 0.17, firstNo: 1, overwrite: true, raw: true },
  ],
  photoMB: 10, wifiMBps: 4, indexBaseS: 0.4, indexPerFaceS: 0.12,   // transfer and on-booth indexing time
  deliveryMB: 1.2,                                                   // size of one delivery copy
  detect: { large: 0.98, medium: 0.93, small: 0.62 }, turnedAway: 0.12,
  scores: { genuine: [0.7, 0.08], genuineSmall: [0.58, 0.1], stranger: [0.15, 0.07], relative: [0.3, 0.07] },
  thresholds: { strict: 0.48, normal: 0.42 }, strictness: 'strict',
});

// Rates of photos per minute across the night (arrivals, entrance, dinner, cake and dances, farewell).
const SEGMENTS = [
  { from: 19.5 * 60, to: 20.5 * 60, rate: 0.6, name: 'Arrivals' },
  { from: 20.5 * 60, to: 21.25 * 60, rate: 2.0, name: 'Entrance (zaffa)' },
  { from: 21.25 * 60, to: 22.5 * 60, rate: 0.5, name: 'Dinner' },
  { from: 22.5 * 60, to: 23.5 * 60, rate: 1.6, name: 'Cake and dances' },
  { from: 23.5 * 60, to: 24.5 * 60, rate: 0.8, name: 'Farewell' },
];
export const NIGHT_SEGMENTS = SEGMENTS;

// Deterministic per-pair draws so a face's score against a guest never depends on evaluation order.
function hash32(a, b, c) {
  let h = (a * 0x9e3779b1) ^ Math.imul(b + 0x7f4a7c15, 0x85ebca6b) ^ Math.imul(c + 0x165667b1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function pairNormal(seed, face, guest, [mu, sd]) {
  const u = Math.max(hash32(seed, face, guest * 2 + 1), 1e-12), v = hash32(seed ^ 0x5bd1e995, face, guest * 2 + 2);
  return Math.min(1, Math.max(0, mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)));
}

// Photos a search for `guestId` returns at minute `at`: right (the guest is in it) and wrong (only someone else
// scored above the threshold), under the assumed score model.
export function matchAt(sim, guestId, at, thr = sim.params.thresholds[sim.params.strictness]) {
  const { params: p, photos, guests } = sim;
  const g = guests[guestId];
  const found = [], wrong = [];
  for (const ph of photos) {
    if (ph.searchable > at) break;
    let hit = false, miss = false;
    for (const f of ph.faces) {
      if (!f.detected) continue;
      let s;
      if (f.guest === g.id) s = pairNormal(p.seed, f.idx, g.id, f.size === 'small' ? p.scores.genuineSmall : p.scores.genuine);
      else s = pairNormal(p.seed, f.idx, g.id, guests[f.guest].cluster === g.cluster ? p.scores.relative : p.scores.stranger);
      if (s >= thr) { if (f.guest === g.id) hit = true; else miss = true; }
    }
    if (hit) found.push(ph.id); else if (miss) wrong.push(ph.id);
  }
  return { found, wrong };
}

export const hhmm = (m) => { const mm = Math.round(m) % 1440; return `${String(Math.floor(mm / 60)).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`; };

export function buildGuests(p, r) {
  const guests = [];
  let id = 0;
  guests.push({ id: id++, role: 'couple', cluster: 0, w: 40 }, { id: id++, role: 'couple', cluster: 0, w: 40 });
  for (let i = 0; i < 20; i++) guests.push({ id: id++, role: 'close family', cluster: 1 + (i % 2), w: 5 });
  let cluster = 3;
  while (id < p.guests) {
    const size = r.int(2, 8);
    const friends = cluster % 3 === 0;
    for (let k = 0; k < size && id < p.guests; k++) guests.push({ id: id++, role: friends ? 'friends' : 'family', cluster, w: friends ? 0.5 : 1 });
    cluster++;
  }
  // Some guests are photographed far more than others (dance floor, bride's friends); a few sit where no camera goes.
  for (const g of guests) if (g.role !== 'couple') g.w *= r.chance(0.06) ? 0.02 : Math.exp(r.normal(0, 1));
  return guests;
}

function samplePhotoTimes(p, r) {
  const total = SEGMENTS.reduce((s, g) => s + g.rate * (g.to - g.from), 0);
  const times = [];
  for (const g of SEGMENTS) {
    const n = Math.round((p.photos * g.rate * (g.to - g.from)) / total);
    for (let i = 0; i < n; i++) times.push(g.from + r.next() * (g.to - g.from));
  }
  while (times.length < p.photos) times.push(p.start + r.next() * (p.end - p.start));
  times.length = p.photos;
  return times.sort((a, b) => a - b);
}

export function simulate(params = {}) {
  const p = { ...DEFAULTS, ...params, channelMix: { ...DEFAULTS.channelMix, ...(params.channelMix || {}) } };
  const r = rng(p.seed);
  const guests = buildGuests(p, r);
  const byCluster = new Map();
  for (const g of guests) { if (!byCluster.has(g.cluster)) byCluster.set(g.cluster, []); byCluster.get(g.cluster).push(g.id); }
  const weights = guests.map((g) => g.w);
  const ids = guests.map((g) => g.id);
  const pickDistinct = (n, pool = ids, w = weights) => {
    const out = new Set(); let guard = 0;
    while (out.size < Math.min(n, pool.length) && guard++ < 500) out.add(r.weighted(pool, w));
    return [...out];
  };

  // Photos: type, people, face sizes, photographer.
  const times = samplePhotoTimes(p, r);
  const phCount = Object.fromEntries(p.photographers.map((x) => [x.id, x.firstNo]));
  const photos = [];
  let faceIdx = 0;
  for (let i = 0; i < times.length; i++) {
    const ph = r.weighted(p.photographers, p.photographers.map((x) => x.share));
    const type = r.weighted(['portrait', 'group', 'candid', 'wide'], [0.28, 0.27, 0.33, 0.12]);
    let people, size;
    if (type === 'portrait') { people = [r.chance(0.5) ? 0 : 1, ...(r.chance(0.6) ? [r.chance(0.5) ? 1 : 0] : [])]; people = [...new Set([...people, ...pickDistinct(r.int(0, 2))])]; size = 'large'; }
    else if (type === 'group') { const cl = r.pick([...byCluster.keys()].filter((c) => c > 0)); const mem = r.shuffle(byCluster.get(cl)).slice(0, r.int(3, 8)); people = [...new Set([...mem, ...(r.chance(0.4) ? [0, 1] : [])])]; size = 'medium'; }
    else if (type === 'candid') { people = pickDistinct(r.int(1, 4)); size = r.chance(0.5) ? 'large' : 'medium'; }
    else { people = pickDistinct(r.int(8, 20)); size = 'small'; }
    const faces = people.map((g) => {
      const detected = !r.chance(p.turnedAway) && r.chance(p.detect[size]);
      return { idx: faceIdx++, guest: g, size, detected };
    });
    const no = phCount[ph.id]++;
    photos.push({ id: i, t: times[i], by: ph.id, file: ph.brand === 'Sony' ? `DSC${String(no).padStart(5, '0')}.JPG` : `IMG_${String(no).padStart(4, '0')}.JPG`, type, faces, people });
  }

  // When each photo becomes searchable: camera Wi-Fi transfer (sequential per camera), then one indexing worker on the booth.
  const camFree = {};
  let workerFree = 0;
  for (const ph of photos) {
    const tx = p.photoMB / p.wifiMBps / 60;
    const arrive = Math.max(ph.t, camFree[ph.by] ?? 0) + tx;
    camFree[ph.by] = arrive;
    const work = (p.indexBaseS + p.indexPerFaceS * ph.faces.filter((f) => f.detected).length) / 60;
    const done = Math.max(arrive, workerFree) + work;
    workerFree = done;
    ph.arrive = arrive; ph.searchable = done;
  }
  const lags = photos.map((ph) => (ph.searchable - ph.t) * 60).sort((a, b) => a - b);

  // Guests' photo lists (ground truth) for the booth.
  const appearsIn = guests.map(() => []);
  for (const ph of photos) for (const f of ph.faces) appearsIn[f.guest].push(ph.id);

  // Booth visits: a share of guests come once, after their first photo; a few rescan.
  const thr = p.thresholds[p.strictness];
  const visitors = r.shuffle(ids).slice(0, Math.round(p.guests * p.participation)).sort((a, b) => a - b);
  const arrivals = [];
  for (const g of visitors) {
    const first = appearsIn[g].length ? photos[appearsIn[g][0]].t : p.start + 30;
    const earliest = Math.min(p.end - 10, Math.max(first + 20, p.start + 45));
    const late = r.chance(0.5);
    const at = late ? Math.max(earliest, 22.5 * 60) + r.next() * (p.end - 5 - Math.max(earliest, 22.5 * 60)) : earliest + r.next() * (p.end - 5 - earliest);
    arrivals.push({ guest: g, at: Math.min(at, p.end - 2) });
  }
  arrivals.sort((a, b) => a.at - b.at || a.guest - b.guest);

  const boothFree = new Array(p.booths).fill(p.start);
  const sessions = [];
  for (const a of arrivals) {
    let b = 0; for (let i = 1; i < p.booths; i++) if (boothFree[i] < boothFree[b]) b = i;
    const startAt = Math.max(a.at, boothFree[b]);
    const g = guests[a.guest];
    const searchAt = startAt + r.int(3, 8) / 60;
    // What the matcher returns at search time under the assumed score model.
    const { found, wrong } = matchAt({ params: p, photos, guests }, g.id, searchAt, thr);
    const shown = found.length + wrong.length;
    const truth = appearsIn[g.id].filter((id) => photos[id].searchable <= searchAt).length;
    // Picks and channel.
    let picked = 0;
    if (shown > 0) {
      if (shown <= 8) picked = r.chance(0.7) ? shown : r.int(1, shown);
      else if (shown > 60) picked = r.chance(0.25) ? shown : Math.min(shown, 8 + r.int(0, 20));
      else picked = Math.max(1, Math.round(shown * (0.3 + 0.5 * r.next())));
    }
    const rescan = (shown > 0 && wrong.length > 0 && r.chance(0.35)) || r.chance(0.04);
    const channel = picked === 0 ? null : r.weighted(['qr', 'whatsapp', 'email'], [p.channelMix.qr, p.channelMix.whatsapp, p.channelMix.email]);
    const browseS = shown === 0 ? 6 : 8 + 1.2 * Math.min(shown, 20);
    const sendS = channel === 'qr' ? 12 : channel === 'whatsapp' ? 25 : channel === 'email' ? 30 : 0;
    const durS = (searchAt - startAt) * 60 + 1.5 + browseS + sendS + (channel ? 4 : 0) + (rescan ? 9 : 0);
    const end = startAt + durS / 60;
    boothFree[b] = end;
    const pickedIds = [...found, ...wrong].sort((x, y) => x - y).slice(0, picked);
    sessions.push({ guest: g.id, role: g.role, arrive: a.at, start: startAt, end, wait: (startAt - a.at) * 60, durS, searches: rescan ? 2 : 1, truth, found: found.length, wrong: wrong.length, picked, pickedIds, channel, booth: b });
  }

  // Totals for costs and the page.
  const uploaded = new Set();
  for (const s of sessions) for (const id of s.pickedIds) uploaded.add(id);
  const sum = (f) => sessions.reduce((t, s) => t + f(s), 0);
  const waits = sessions.map((s) => s.wait).sort((a, b) => a - b);
  const q = (arr, x) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(x * arr.length))] : 0);
  const facesDetected = photos.reduce((t, ph) => t + ph.faces.filter((f) => f.detected).length, 0);
  const totals = {
    guests: p.guests, photos: photos.length, facesInPhotos: photos.reduce((t, ph) => t + ph.faces.length, 0), facesDetected,
    sessions: sessions.length, searches: sum((s) => s.searches),
    withPhotos: sessions.filter((s) => s.found + s.wrong > 0).length,
    delivered: { qr: sessions.filter((s) => s.channel === 'qr').length, whatsapp: sessions.filter((s) => s.channel === 'whatsapp').length, email: sessions.filter((s) => s.channel === 'email').length },
    photosPicked: sum((s) => s.picked), uniqueUploaded: uploaded.size, uploadGB: (uploaded.size * p.deliveryMB) / 1024,
    shownRight: sum((s) => s.found), shownWrong: sum((s) => s.wrong), truthAtSearch: sum((s) => s.truth),
    boothBusyMin: sum((s) => s.durS) / 60, nightMin: p.end - p.start,
    waitMedianS: q(waits, 0.5), waitP90S: q(waits, 0.9), waitMaxS: waits[waits.length - 1] || 0,
    lagMedianS: q(lags, 0.5), lagP95S: q(lags, 0.95), lagMaxS: lags[lags.length - 1] || 0,
    sessionMedianS: q(sessions.map((s) => s.durS).sort((a, b) => a - b), 0.5),
    maxPhotosOneGuest: Math.max(...appearsIn.map((x) => x.length)),
    medianPhotosPerGuest: q(appearsIn.map((x) => x.length).sort((a, b) => a - b), 0.5),
    guestsInNoPhoto: appearsIn.filter((x) => x.length === 0).length,
  };
  return { params: p, guests, photos, sessions, appearsIn, totals };
}

// Photos per guest, bucketed for the chart.
export function perGuestBuckets(appearsIn) {
  const edges = [[0, 0, '0'], [1, 5, '1-5'], [6, 15, '6-15'], [16, 40, '16-40'], [41, 100, '41-100'], [101, 1e9, '100+']];
  return edges.map(([lo, hi, label]) => ({ label, n: appearsIn.filter((x) => x.length >= lo && x.length <= hi).length }));
}

// Photos taken and photos searchable per 15 minutes, for the night chart.
export function timeline(sim, stepMin = 15) {
  const { start, end } = sim.params;
  const rows = [];
  for (let t = start; t < end; t += stepMin) {
    rows.push({
      t, label: hhmm(t),
      taken: sim.photos.filter((ph) => ph.t >= t && ph.t < t + stepMin).length,
      searchable: sim.photos.filter((ph) => ph.searchable < t + stepMin).length,
      sessions: sim.sessions.filter((s) => s.start >= t && s.start < t + stepMin).length,
      waiting: sim.sessions.filter((s) => s.arrive < t + stepMin && s.start >= t + stepMin).length,
    });
  }
  return rows;
}
