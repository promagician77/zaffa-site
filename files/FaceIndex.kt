package booth.core

import kotlin.math.sqrt

// On-booth face index: one 128-number SFace embedding per detected face, in one flat FloatArray.
// On Android the vectors come from OpenCV FaceDetectorYN (YuNet, MIT) + FaceRecognizerSF (SFace, Apache-2.0).
// clear() zero-fills the array when the event is closed. Mirrors engine/faceindex.mjs.
data class Hit(val photoId: Int, val score: Double)

class FaceIndex(capacity: Int = 1024) {
    companion object { const val DIM = 128 }
    private var vec = FloatArray(capacity * DIM)
    private var photo = IntArray(capacity)
    var n = 0; private set

    fun add(photoId: Int, v: DoubleArray): Int {
        require(v.size == DIM) { "vector size" }
        if (n == photo.size) {
            val cap = photo.size * 2
            val nv = FloatArray(cap * DIM); System.arraycopy(vec, 0, nv, 0, vec.size); vec.fill(0f); vec = nv
            photo = photo.copyOf(cap)
        }
        var norm = 0.0
        for (i in 0 until DIM) norm += v[i] * v[i]
        norm = sqrt(norm).let { if (it == 0.0) 1.0 else it }
        val o = n * DIM
        for (i in 0 until DIM) vec[o + i] = (v[i] / norm).toFloat()
        photo[n] = photoId
        return n++
    }

    fun search(q: DoubleArray, threshold: Double): List<Hit> {
        var norm = 0.0
        for (i in 0 until DIM) norm += q[i] * q[i]
        norm = sqrt(norm).let { if (it == 0.0) 1.0 else it }
        val best = HashMap<Int, Double>()
        for (f in 0 until n) {
            val o = f * DIM
            var dot = 0.0
            for (i in 0 until DIM) dot += vec[o + i].toDouble() * q[i]
            dot /= norm
            if (dot >= threshold) { val p = photo[f]; val prev = best[p]; if (prev == null || dot > prev) best[p] = dot }
        }
        return best.entries.map { Hit(it.key, it.value) }.sortedWith(compareByDescending<Hit> { it.score }.thenBy { it.photoId })
    }

    fun clear() { vec.fill(0f); photo.fill(0); n = 0 }
    fun nonZero(): Int = vec.count { it != 0f }
}
