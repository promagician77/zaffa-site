// Scripted camera feeds: what the face detector would report, frame by frame, for a guest stepping up
// to the booth. Used by the scenario scripts, the tests, the Kotlin parity vectors and the page's
// "camera" drawing. 15 frames a second, the rate ML Kit sustains on mid-range Android hardware.
import { rng } from './rng.mjs';

export const FPS = 15;
const dt = 1000 / FPS;

const face = (o) => ({ cx: 0.5, cy: 0.42, w: 0.26, h: 0.34, yaw: 0, pitch: 0, eyeL: 0.93, eyeR: 0.91, sharp: 0.8, ...o });

// A guest walks in from the side, settles in the oval, blinks naturally after `blinkAfterMs`.
export function approach({ t0 = 0, seed = 1, ms = 3200, blinkAfterMs = 900, lux = 0.6, extra = null } = {}) {
  const r = rng(seed);
  const frames = [];
  for (let t = 0; t <= ms; t += dt) {
    const k = Math.min(1, t / 1100);                         // walking in for 1.1 s
    const ease = 1 - (1 - k) * (1 - k);
    const jitter = () => (r.next() - 0.5) * 0.004;
    let f = null;
    if (t > 150) {
      f = face({
        cx: 0.78 - 0.28 * ease + jitter(), cy: 0.47 - 0.05 * ease + jitter(),
        h: 0.12 + 0.22 * ease, w: 0.09 + 0.17 * ease,
        yaw: 28 * (1 - ease) + (r.next() - 0.5) * 2, pitch: (r.next() - 0.5) * 3,
        sharp: k < 1 ? 0.35 + 0.4 * ease : 0.82,
      });
      const sinceBlink = t - blinkAfterMs;
      if (blinkAfterMs >= 0 && sinceBlink >= 0 && sinceBlink < 180) { f.eyeL = 0.08; f.eyeR = 0.1; }
    }
    const faces = f ? [f] : [];
    if (extra) faces.push(...extra(t));
    frames.push({ t: Math.round(t0 + t), lux, faces });
  }
  return frames;
}

// Two guests share the frame until the second one steps out at `leaveMs`.
export function twoPeople({ t0 = 0, seed = 2, leaveMs = 1800, ms = 3400 } = {}) {
  return approach({ t0, seed, ms, blinkAfterMs: 2300, extra: (t) => (t < leaveMs ? [face({ cx: 0.24, cy: 0.44, w: 0.22, h: 0.3, eyeL: 0.9, eyeR: 0.9 })] : []) });
}

// A phone held up showing someone's photo: perfectly still, eyes always open, never blinks.
export function phonePhoto({ t0 = 0, ms = 21000 } = {}) {
  const frames = [];
  for (let t = 0; t <= ms; t += dt) frames.push({ t: Math.round(t0 + t), lux: 0.62, faces: [face({ cx: 0.5, cy: 0.43, w: 0.2, h: 0.27, sharp: 0.9 })] });
  return frames;
}

// A dim corner of the hall: too dark until the guest steps into the booth's light frame.
export function darkThenLight({ t0 = 0, seed = 3, darkMs = 1500, ms = 3600 } = {}) {
  return approach({ t0, seed, ms, blinkAfterMs: 2400 }).map((f) => ({ ...f, lux: f.t - t0 < darkMs ? 0.14 : 0.58 }));
}

// Random frames for fuzzing the gate (Kotlin parity, property tests).
export function randomFrames(seed, n = 60) {
  const r = rng(seed);
  const frames = [];
  let t = r.int(0, 5000);
  let cx = 0.3 + r.next() * 0.4, cy = 0.3 + r.next() * 0.3, h = 0.1 + r.next() * 0.5;
  for (let i = 0; i < n; i++) {
    t += r.chance(0.1) ? r.int(100, 900) : Math.round(dt);
    cx += (r.next() - 0.5) * 0.03; cy += (r.next() - 0.5) * 0.03; h = Math.max(0.05, Math.min(0.8, h + (r.next() - 0.5) * 0.04));
    const faces = [];
    if (!r.chance(0.08)) faces.push(face({ cx, cy, h, w: h * 0.78, yaw: (r.next() - 0.5) * 50, pitch: (r.next() - 0.5) * 40, eyeL: r.chance(0.1) ? r.next() * 0.3 : 0.5 + r.next() * 0.5, eyeR: r.chance(0.1) ? r.next() * 0.3 : 0.5 + r.next() * 0.5, sharp: 0.3 + r.next() * 0.7 }));
    if (r.chance(0.15)) faces.push(face({ cx: r.next(), cy: r.next(), h: r.next() * 0.4, w: r.next() * 0.3 }));
    frames.push({ t, lux: r.chance(0.08) ? r.next() * 0.3 : 0.3 + r.next() * 0.65, faces });
  }
  return frames;
}
