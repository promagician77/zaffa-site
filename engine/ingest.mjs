// Photo intake on the booth's own FTP server. Cameras join the booth router's Wi-Fi and upload live.
// Each photographer has their own login and folder, so two bodies that both number files IMG_0042.JPG
// never collide. A file is indexed only when the upload finished, the JPEG is whole (starts FFD8, ends FFD9)
// and its content has not been seen before (Canon resends after a dropped transfer as IMG_0042_a1.JPG).
export const RAW_EXT = ['.cr2', '.cr3', '.arw', '.nef', '.nrw', '.raf', '.dng', '.orf', '.rw2'];
export const SIDE_EXT = ['.xmp', '.thm', '.mp4', '.mov', '.wav'];

export const extOf = (path) => { const m = /\.[^./\\]+$/.exec(path); return m ? m[0].toLowerCase() : ''; };

// Byte-level check that works the same on Android and in Node: SOI at the start, EOI at the end
// (trailing zero padding tolerated), at least one SOS segment.
export function jpegWhole(bytes) {
  const n = bytes.length;
  if (n < 1024 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let end = n;
  while (end > 2 && bytes[end - 1] === 0x00) end--;
  if (!(bytes[end - 2] === 0xff && bytes[end - 1] === 0xd9)) return false;
  for (let i = 2; i < Math.min(n - 1, 1 << 16); i++) if (bytes[i] === 0xff && bytes[i + 1] === 0xda) return true;
  return false;
}

export const ingestInit = () => ({ hashes: {}, perUser: {}, accepted: 0, counts: { index: 0, raw: 0, sidecar: 0, 'not-jpeg': 0, 'upload-failed': 0, truncated: 0, duplicate: 0 } });

// e: { user, path, size, storOk, whole, sha256 }
export function decide(st0, e) {
  const st = { ...st0, hashes: st0.hashes, perUser: { ...st0.perUser }, counts: { ...st0.counts } };
  const ext = extOf(e.path);
  let reason;
  if (RAW_EXT.includes(ext)) reason = 'raw';
  else if (SIDE_EXT.includes(ext)) reason = 'sidecar';
  else if (ext !== '.jpg' && ext !== '.jpeg') reason = 'not-jpeg';
  else if (!e.storOk) reason = 'upload-failed';
  else if (!e.whole) reason = 'truncated';
  else if (st.hashes[e.sha256]) reason = 'duplicate';
  else reason = 'index';
  st.counts[reason]++;
  if (reason !== 'index') return { st, decision: { action: 'skip', reason, of: reason === 'duplicate' ? st.hashes[e.sha256] : null } };
  const n = (st.perUser[e.user] || 0) + 1;
  st.perUser[e.user] = n;
  const photoId = `${e.user}-${String(n).padStart(4, '0')}`;
  st.hashes[e.sha256] = photoId; // shared table: decisions are applied in upload order
  st.accepted++;
  return { st, decision: { action: 'index', reason, photoId } };
}

// The common first setup: one shared login and folder, and a watcher that indexes every .jpg it finds.
// files: [{ path, whole, sha256 }] = the shared folder at the end of the night.
export function naiveIndex(files) {
  const jpgs = files.filter((f) => ['.jpg', '.jpeg'].includes(extOf(f.path)));
  const seen = new Map();
  let truncated = 0, duplicates = 0;
  for (const f of jpgs) {
    if (!f.whole) { truncated++; continue; }
    if (seen.has(f.sha256)) duplicates++; else seen.set(f.sha256, f.path);
  }
  return { indexed: jpgs.length, truncated, duplicates, distinctWhole: seen.size };
}
