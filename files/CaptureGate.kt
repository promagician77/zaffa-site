package booth.core

import kotlin.math.abs
import kotlin.math.min
import kotlin.math.sqrt

// Auto-capture gate for the Scan screen. On the booth, Face comes from ML Kit face detection on each
// CameraX analysis frame (bounding box normalised to the frame, Euler angles, eye-open probabilities)
// plus a sharpness and brightness score of the face crop. Mirrors engine/capture.mjs.
data class Face(val cx: Double, val cy: Double, val w: Double, val h: Double, val yaw: Double, val pitch: Double, val eyeL: Double, val eyeR: Double, val sharp: Double) {
    val area get() = w * h
}
data class Frame(val t: Double, val lux: Double, val faces: List<Face>)

data class GateConfig(
    val minH: Double = 0.2, val maxH: Double = 0.62,
    val ovalX: Double = 0.5, val ovalY: Double = 0.42, val ovalRx: Double = 0.16, val ovalRy: Double = 0.14,
    val maxYaw: Double = 18.0, val maxPitch: Double = 18.0,
    val minEye: Double = 0.55, val closedEye: Double = 0.25, val minSharp: Double = 0.45,
    val luxMin: Double = 0.25, val luxMax: Double = 0.92, val secondRatio: Double = 0.55, val maxMove: Double = 0.025,
    val stableMs: Double = 400.0, val liveness: Boolean = true, val blinkWindowMs: Double = 4000.0, val blinkMaxMs: Double = 600.0, val blinkPromptAfterMs: Double = 1500.0,
)

data class GateState(val okSince: Double = -1.0, val lastCx: Double? = null, val lastCy: Double? = null, val closedAt: Double = -1e9, val blinkAt: Double = -1e9, val waitingSince: Double = -1.0, val captured: Boolean = false)

data class GateResult(val g: GateState, val hint: String, val progress: Double, val capture: Boolean)

object CaptureGate {
    fun step(g0: GateState, obs: Frame, cfg: GateConfig = GateConfig()): GateResult {
        var g = g0
        val t = obs.t
        val faces = obs.faces.sortedByDescending { it.area }
        val main = faces.firstOrNull()
        if (main != null) {
            val eyes = min(main.eyeL, main.eyeR)
            if (eyes < cfg.closedEye) g = g.copy(closedAt = t)
            else if (eyes >= cfg.minEye && t - g.closedAt <= cfg.blinkMaxMs && g.closedAt > g.blinkAt) g = g.copy(blinkAt = t)
        }
        var hint: String? = when {
            obs.lux < cfg.luxMin -> "dark"
            obs.lux > cfg.luxMax -> "bright"
            main == null -> "noFace"
            faces.size > 1 && faces[1].area >= cfg.secondRatio * main.area -> "oneAtATime"
            main.h < cfg.minH -> "closer"
            main.h > cfg.maxH -> "back"
            ovalOut(main, cfg) -> "center"
            abs(main.yaw) > cfg.maxYaw || abs(main.pitch) > cfg.maxPitch -> "turn"
            main.sharp < cfg.minSharp -> "still"
            g.lastCx != null && moved(main, g) > cfg.maxMove -> "still"
            min(main.eyeL, main.eyeR) < cfg.minEye -> "eyes"
            else -> null
        }
        g = g.copy(lastCx = main?.cx, lastCy = main?.cy)
        var capture = false
        var progress = 0.0
        if (hint != null) {
            g = g.copy(okSince = -1.0, waitingSince = -1.0)
        } else {
            if (g.okSince < 0) g = g.copy(okSince = t)
            progress = min(1.0, (t - g.okSince) / cfg.stableMs)
            val steady = t - g.okSince >= cfg.stableMs
            val blinked = !cfg.liveness || t - g.blinkAt <= cfg.blinkWindowMs
            if (steady && blinked && !g.captured) { capture = true; g = g.copy(captured = true); hint = "captured" }
            else if (steady && !blinked) {
                if (g.waitingSince < 0) g = g.copy(waitingSince = t)
                hint = if (t - g.waitingSince >= cfg.blinkPromptAfterMs) "blink" else "hold"
            } else hint = "hold"
        }
        return GateResult(g, hint!!, progress, capture)
    }

    private fun ovalOut(f: Face, c: GateConfig): Boolean { val dx = (f.cx - c.ovalX) / c.ovalRx; val dy = (f.cy - c.ovalY) / c.ovalRy; return dx * dx + dy * dy > 1 }
    private fun moved(f: Face, g: GateState): Double { val dx = f.cx - g.lastCx!!; val dy = f.cy - g.lastCy!!; return sqrt(dx * dx + dy * dy) }
}
