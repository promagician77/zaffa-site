// On-booth face index: one 128-number vector per detected face (on the booth: SFace embeddings from
// OpenCV's FaceRecognizerSF, Apache-2.0), kept in one flat array in app-private storage.
// search() compares the guest's scan vector with every face and returns photo ids, best first.
// clear() overwrites the array with zeros when the event is closed.
export const DIM = 128;

export class FaceIndex {
  constructor(capacity = 1024) { this.vec = new Float32Array(capacity * DIM); this.photo = new Int32Array(capacity); this.n = 0; }
  add(photoId, v) {
    if (v.length !== DIM) throw new Error('vector size');
    if (this.n === this.photo.length) {
      const cap = this.photo.length * 2;
      const nv = new Float32Array(cap * DIM); nv.set(this.vec); this.vec.fill(0); this.vec = nv;
      const np = new Int32Array(cap); np.set(this.photo); this.photo = np;
    }
    let norm = 0; for (let i = 0; i < DIM; i++) norm += v[i] * v[i];
    norm = Math.sqrt(norm) || 1;
    const o = this.n * DIM;
    for (let i = 0; i < DIM; i++) this.vec[o + i] = v[i] / norm;
    this.photo[this.n] = photoId;
    return this.n++;
  }
  // Returns [{ photoId, score }] for photos with at least one face >= threshold, highest score first.
  search(q, threshold) {
    let norm = 0; for (let i = 0; i < DIM; i++) norm += q[i] * q[i];
    norm = Math.sqrt(norm) || 1;
    const best = new Map();
    for (let f = 0; f < this.n; f++) {
      const o = f * DIM;
      let dot = 0;
      for (let i = 0; i < DIM; i++) dot += this.vec[o + i] * q[i];
      dot /= norm;
      if (dot >= threshold) { const p = this.photo[f]; const prev = best.get(p); if (prev === undefined || dot > prev) best.set(p, dot); }
    }
    return [...best.entries()].map(([photoId, score]) => ({ photoId, score })).sort((a, b) => b.score - a.score || a.photoId - b.photoId);
  }
  clear() { this.vec.fill(0); this.photo.fill(0); this.n = 0; }
  get faces() { return this.n; }
  nonZero() { let k = 0; for (let i = 0; i < this.vec.length; i++) if (this.vec[i] !== 0) k++; return k; }
}
