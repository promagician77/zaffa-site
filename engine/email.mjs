// Email typed on a big touchscreen: check the shape, and catch the usual domain slips
// ("gmial.com") with a one-tap "did you mean" instead of a failed send.
export const COMMON_DOMAINS = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'live.com', 'me.com', 'msn.com', 'mail.com', 'aol.com', 'eim.ae', 'emirates.net.ae', 'proton.me', 'protonmail.com'];

export function dlDistance(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => { const row = new Array(n + 1).fill(0); row[0] = i; return row; });
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}

export function checkEmail(input) {
  const s = String(input ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (s === '') return { ok: false, reason: 'empty' };
  const m = /^([a-z0-9._%+'-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})$/.exec(s);
  if (!m || m[1].startsWith('.') || m[1].endsWith('.') || m[1].includes('..')) return { ok: false, reason: 'shape' };
  const domain = m[2];
  if (!COMMON_DOMAINS.includes(domain)) {
    let best = null, bestD = 3;
    for (const c of COMMON_DOMAINS) { const dd = dlDistance(domain, c); if (dd < bestD) { bestD = dd; best = c; } }
    if (best && bestD <= 2) return { ok: true, email: s, suggestion: `${m[1]}@${best}` };
  }
  return { ok: true, email: s };
}
