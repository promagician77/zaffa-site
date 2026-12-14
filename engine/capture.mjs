// Auto-capture gate for the Scan screen: no buttons. Each camera frame arrives as the face detector's
// readings (on the booth: ML Kit face detection on the CameraX preview), and the gate decides whether
// to wait, show a hint, or take the scan. The scan is taken only after the face has been good for
// `stableMs`, and, when liveness is on, after a natural blink (a held-up phone photo never blinks).
export const GATE = Object.freeze({
  minH: 0.2, maxH: 0.62,                 // face height as a share of the frame height
  ovalX: 0.5, ovalY: 0.42, ovalRx: 0.16, ovalRy: 0.14,
  maxYaw: 18, maxPitch: 18,              // degrees
  minEye: 0.55, closedEye: 0.25,         // eye-open probability
  minSharp: 0.45,                        // 0..1 sharpness score of the face crop
  luxMin: 0.25, luxMax: 0.92,            // mean brightness of the face crop, 0..1
  secondRatio: 0.55,                     // a second face this big means two people in frame
  maxMove: 0.025,                        // centre movement between frames, share of the frame
  stableMs: 400,
  liveness: true, blinkWindowMs: 4000, blinkMaxMs: 600, blinkPromptAfterMs: 1500,
});

export const gateInit = () => ({ okSince: -1, lastCx: null, lastCy: null, closedAt: -1e9, blinkAt: -1e9, waitingSince: -1, captured: false });

const area = (f) => f.w * f.h;
// Plain products and sqrt (not ** or Math.hypot) so Kotlin computes bit-identical results.
function ovalOut(f, cfg) { const dx = (f.cx - cfg.ovalX) / cfg.ovalRx, dy = (f.cy - cfg.ovalY) / cfg.ovalRy; return dx * dx + dy * dy > 1; }
function moved(f, g) { const dx = f.cx - g.lastCx, dy = f.cy - g.lastCy; return Math.sqrt(dx * dx + dy * dy); }

export function gateStep(g0, obs, cfg = GATE) {
  const g = { ...g0 };
  const t = obs.t;
  const faces = (obs.faces || []).slice().sort((a, b) => area(b) - area(a));
  const main = faces[0] || null;
  let hint = null;

  if (main) {
    const eyes = Math.min(main.eyeL, main.eyeR);
    if (eyes < cfg.closedEye) g.closedAt = t;
    else if (eyes >= cfg.minEye && t - g.closedAt <= cfg.blinkMaxMs && g.closedAt > g.blinkAt) g.blinkAt = t;
  }

  if (obs.lux < cfg.luxMin) hint = 'dark';
  else if (obs.lux > cfg.luxMax) hint = 'bright';
  else if (!main) hint = 'noFace';
  else if (faces.length > 1 && area(faces[1]) >= cfg.secondRatio * area(main)) hint = 'oneAtATime';
  else if (main.h < cfg.minH) hint = 'closer';
  else if (main.h > cfg.maxH) hint = 'back';
  else if (ovalOut(main, cfg)) hint = 'center';
  else if (Math.abs(main.yaw) > cfg.maxYaw || Math.abs(main.pitch) > cfg.maxPitch) hint = 'turn';
  else if (main.sharp < cfg.minSharp) hint = 'still';
  else if (g.lastCx !== null && moved(main, g) > cfg.maxMove) hint = 'still';
  else if (Math.min(main.eyeL, main.eyeR) < cfg.minEye) hint = 'eyes';

  g.lastCx = main ? main.cx : null;
  g.lastCy = main ? main.cy : null;

  let capture = false;
  let progress = 0;
  if (hint !== null) {
    g.okSince = -1;
    g.waitingSince = -1;
  } else {
    if (g.okSince < 0) g.okSince = t;
    progress = Math.min(1, (t - g.okSince) / cfg.stableMs);
    const steady = t - g.okSince >= cfg.stableMs;
    const blinked = !cfg.liveness || t - g.blinkAt <= cfg.blinkWindowMs;
    if (steady && blinked && !g.captured) { capture = true; g.captured = true; hint = 'captured'; }
    else if (steady && !blinked) {
      if (g.waitingSince < 0) g.waitingSince = t;
      hint = t - g.waitingSince >= cfg.blinkPromptAfterMs ? 'blink' : 'hold';
    } else hint = 'hold';
  }
  return { g, hint, progress, capture };
}
