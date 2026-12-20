// The watermark on every copy a guest takes home. On the booth it is drawn with Android's Canvas onto the
// 2048-pixel delivery JPEG at send time, with the same layout as here; the photographer's original stays
// clean. Sizes are shares of the photo height so the mark looks the same on a phone and a print.
// Text is laid out left-to-right on purpose: inside an Arabic (right-to-left) page the anchor would flip.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function eventLine(settings) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(settings.eventDate || '');
  const date = d ? `${d[3]}.${d[2]}.${d[1]}` : '';
  return [settings.eventName, date].filter(Boolean).join(' · ');
}

// Layout in image units (w x h). corner: 'right' or 'left' (bottom corner).
export function watermarkLayout(w, h, corner = 'right') {
  const m = h * 0.055;                 // margin from the edges
  const brand = h * 0.058;             // brand text size
  const line = h * 0.04;               // event line size
  const mark = brand * 1.5;            // arch mark height
  const right = corner !== 'left';
  const markX = right ? w - m - mark * 0.72 : m;
  const textX = right ? markX - mark * 0.28 : m + mark * 0.72 + mark * 0.28;
  return { m, brand, line, mark, right, markX, markY: h - m - mark, textX, brandY: h - m - line * 1.35, lineY: h - m, shade: h * 0.34 };
}

// SVG fragment to put on top of a photo of size w x h. id must be unique on the page.
export function watermarkSvg(w, h, settings, id = 'wm') {
  if (!settings.watermark) return '';
  const L = watermarkLayout(w, h, settings.watermarkCorner);
  const anchor = L.right ? 'end' : 'start';
  const text = esc(settings.watermarkText || '');
  const sub = esc(eventLine(settings));
  const mw = L.mark * 0.72, mh = L.mark;
  // The arch from the booth, as a small mark: an outline arch with a dot.
  const arch = `M${(L.markX).toFixed(1)} ${(L.markY + mh).toFixed(1)}V${(L.markY + mh * 0.45).toFixed(1)}A${(mw / 2).toFixed(1)} ${(mh * 0.45).toFixed(1)} 0 0 1 ${(L.markX + mw).toFixed(1)} ${(L.markY + mh * 0.45).toFixed(1)}V${(L.markY + mh).toFixed(1)}Z`;
  return `<g class="wm" direction="ltr" aria-hidden="true">`
    + `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/></linearGradient></defs>`
    + `<rect x="0" y="${(h - L.shade).toFixed(1)}" width="${w}" height="${L.shade.toFixed(1)}" fill="url(#${id})"/>`
    + `<path d="${arch}" fill="none" stroke="#f3d79a" stroke-width="${(L.mark * 0.09).toFixed(2)}" opacity="0.95"/>`
    + `<circle cx="${(L.markX + mw / 2).toFixed(1)}" cy="${(L.markY + mh * 0.62).toFixed(1)}" r="${(mw * 0.13).toFixed(2)}" fill="#f3d79a"/>`
    + (text ? `<text x="${L.textX.toFixed(1)}" y="${L.brandY.toFixed(1)}" direction="ltr" text-anchor="${anchor}" font-family="Almarai, Tajawal, sans-serif" font-weight="800" font-size="${L.brand.toFixed(1)}" letter-spacing="${(L.brand * 0.12).toFixed(2)}" fill="#fff" opacity="0.94">${text}</text>` : '')
    + (sub ? `<text x="${L.textX.toFixed(1)}" y="${L.lineY.toFixed(1)}" direction="ltr" text-anchor="${anchor}" font-family="Almarai, Tajawal, sans-serif" font-weight="400" font-size="${L.line.toFixed(1)}" fill="#fff" opacity="0.85">${sub}</text>` : '')
    + `</g>`;
}
