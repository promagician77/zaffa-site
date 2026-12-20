// Synthetic "event photos": hall light, bokeh and silhouettes, drawn the same way for the booth's
// thumbnails and the copies on the guest's phone. No real faces anywhere.
import { rng } from './rng.mjs';

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LIGHTS = [
  ['#2b2016', '#7d5a2e', '#e9c77d'], // warm gold hall
  ['#2a1820', '#6d3a4b', '#f0a7b8'], // rose uplights
  ['#132a31', '#2f6670', '#9fe0e0'], // teal stage
  ['#1f1a2e', '#4d3f7a', '#c9b8ff'], // violet dance floor
  ['#26221b', '#6b6150', '#f3e5c0'], // soft white
];
const CLOTH = ['#14141a', '#1d1b24', '#efe9dd', '#e7dcc8', '#7a2e3a', '#2f4a5c', '#5a3d6b', '#b48a4a', '#3d5a45', '#d9c2c8'];

export function sceneSvg(photo, w = 360, h = 240, opts = {}) {
  const r = rng(0x5eed ^ (photo.id * 2654435761));
  const [bg0, bg1, glow] = LIGHTS[photo.id % LIGHTS.length];
  const n = photo.people ? photo.people.length : 3;
  const parts = [];
  const gid = `${opts.idPrefix || 'g'}${photo.id}`;
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"${opts.slice ? ' preserveAspectRatio="xMidYMid slice"' : ''}${opts.label ? ` role="img" aria-label="${esc(opts.label)}"` : ' aria-hidden="true"'}>`);
  parts.push(`<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg0}"/><stop offset="1" stop-color="${bg1}"/></linearGradient></defs>`);
  parts.push(`<rect width="${w}" height="${h}" fill="url(#${gid})"/>`);
  for (let i = 0; i < 9; i++) {
    const cx = r.next() * w, cy = r.next() * h * 0.45, rad = (0.02 + r.next() * 0.05) * w;
    parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rad.toFixed(1)}" fill="${glow}" opacity="${(0.08 + r.next() * 0.18).toFixed(2)}"/>`);
  }
  parts.push(`<rect y="${(h * 0.78).toFixed(1)}" width="${w}" height="${(h * 0.22).toFixed(1)}" fill="#000" opacity="0.18"/>`);
  // Rows of people, back rows smaller.
  const type = photo.type || 'candid';
  const rows = type === 'wide' ? 3 : type === 'group' && n > 6 ? 2 : 1;
  const scaleBy = { portrait: 0.34, candid: 0.24, group: 0.17, wide: 0.085 }[type] || 0.2;
  let placed = 0;
  for (let row = rows - 1; row >= 0; row--) {
    const inRow = row === 0 ? n - placed - Math.floor((n - placed) * 0) : Math.ceil(n / rows);
    const count = Math.max(1, Math.min(inRow, n - placed));
    const s = h * scaleBy * (1 - row * 0.16);
    const baseY = h * (0.98 - row * 0.2);
    const span = Math.min(w * 0.92, count * s * 0.95);
    for (let k = 0; k < count; k++) {
      const x = w / 2 - span / 2 + (count === 1 ? span / 2 : (k * span) / (count - 1)) + (r.next() - 0.5) * s * 0.2;
      const cloth = CLOTH[(photo.id * 7 + placed * 3 + k) % CLOTH.length];
      const headR = s * 0.2;
      const headY = baseY - s * 1.05 + (r.next() - 0.5) * s * 0.08;
      parts.push(`<path d="M${(x - s * 0.42).toFixed(1)} ${baseY.toFixed(1)} Q${(x - s * 0.4).toFixed(1)} ${(baseY - s * 0.62).toFixed(1)} ${x.toFixed(1)} ${(baseY - s * 0.66).toFixed(1)} Q${(x + s * 0.4).toFixed(1)} ${(baseY - s * 0.62).toFixed(1)} ${(x + s * 0.42).toFixed(1)} ${baseY.toFixed(1)} Z" fill="${cloth}" opacity="0.92"/>`);
      parts.push(`<circle cx="${x.toFixed(1)}" cy="${headY.toFixed(1)}" r="${headR.toFixed(1)}" fill="#c9a98c" opacity="0.55"/>`);
      parts.push(`<path d="M${(x - headR * 1.25).toFixed(1)} ${(headY + headR * 0.9).toFixed(1)} Q${x.toFixed(1)} ${(headY - headR * 1.9).toFixed(1)} ${(x + headR * 1.25).toFixed(1)} ${(headY + headR * 0.9).toFixed(1)}" fill="${cloth}" opacity="${cloth === '#efe9dd' || cloth === '#e7dcc8' ? 0.85 : 0.7}"/>`);
    }
    placed += count;
    if (placed >= n) break;
  }
  if (opts.overlay) parts.push(opts.overlay); // e.g. the watermark on delivered copies
  parts.push('</svg>');
  return parts.join('');
}
