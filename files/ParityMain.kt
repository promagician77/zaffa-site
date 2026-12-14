package booth.test

import booth.core.*
import java.io.File

// Reads the test vectors written by tools/kotlin_parity.mjs, runs them through the Kotlin booth core and
// writes the results as JSON for the JavaScript side to compare line by line.
object MiniJson {
    fun parse(s: String): Any? { val p = P(s); p.ws(); val v = p.value(); return v }
    private class P(val s: String) {
        var i = 0
        fun ws() { while (i < s.length && s[i].isWhitespace()) i++ }
        fun value(): Any? {
            ws()
            return when (s[i]) {
                '{' -> obj(); '[' -> arr(); '"' -> str()
                't' -> { i += 4; true }; 'f' -> { i += 5; false }; 'n' -> { i += 4; null }
                else -> num()
            }
        }
        fun obj(): Map<String, Any?> {
            val m = LinkedHashMap<String, Any?>(); i++; ws()
            if (s[i] == '}') { i++; return m }
            while (true) { ws(); val k = str(); ws(); i++; m[k] = value(); ws(); if (s[i] == ',') { i++; continue }; i++; return m }
        }
        fun arr(): List<Any?> {
            val a = ArrayList<Any?>(); i++; ws()
            if (s[i] == ']') { i++; return a }
            while (true) { a.add(value()); ws(); if (s[i] == ',') { i++; continue }; i++; return a }
        }
        fun str(): String {
            val sb = StringBuilder(); i++
            while (s[i] != '"') {
                if (s[i] == '\\') {
                    i++
                    when (s[i]) {
                        'n' -> sb.append('\n'); 't' -> sb.append('\t'); 'r' -> sb.append('\r'); 'b' -> sb.append('\b'); 'f' -> sb.append('\u000c')
                        'u' -> { sb.append(s.substring(i + 1, i + 5).toInt(16).toChar()); i += 4 }
                        else -> sb.append(s[i])
                    }
                    i++
                } else sb.append(s[i++])
            }
            i++
            return sb.toString()
        }
        fun num(): Double { val st = i; while (i < s.length && (s[i].isDigit() || s[i] in "+-.eE")) i++; return s.substring(st, i).toDouble() }
    }
    fun q(s: String?): String {
        if (s == null) return "null"
        val sb = StringBuilder("\"")
        for (c in s) when {
            c == '"' -> sb.append("\\\""); c == '\\' -> sb.append("\\\\"); c == '\n' -> sb.append("\\n"); c == '\t' -> sb.append("\\t"); c == '\r' -> sb.append("\\r")
            c.code < 0x20 -> sb.append(String.format("\\u%04x", c.code))
            else -> sb.append(c)
        }
        return sb.append('"').toString()
    }
}

@Suppress("UNCHECKED_CAST")
fun main(args: Array<String>) {
    val v = MiniJson.parse(File(args[0]).readText()) as Map<String, Any?>
    val out = StringBuilder("{\n")
    fun d(x: Any?) = (x as Number).toDouble()
    fun frame(o: Map<String, Any?>) = Frame(d(o["t"]), d(o["lux"]), (o["faces"] as List<Map<String, Any?>>).map { f ->
        Face(d(f["cx"]), d(f["cy"]), d(f["w"]), d(f["h"]), d(f["yaw"]), d(f["pitch"]), d(f["eyeL"]), d(f["eyeR"]), d(f["sharp"])) })

    // Arabic strings for every count.
    out.append("\"arabic\": [")
    (v["arabic"] as List<Any?>).forEachIndexed { k, x ->
        val n = d(x).toInt()
        if (k > 0) out.append(",")
        out.append("[" + listOf(ArabicText.photosAr(n), ArabicText.photosAr(n, true), ArabicText.selectedAr(n), ArabicText.foundAr(n), ArabicText.sentAr(n, "whatsapp"), ArabicText.secondsAr(n), ArabicText.toArabicDigits(n)).joinToString(",") { MiniJson.q(it) } + "]")
    }
    out.append("],\n\"phone\": [")
    (v["phone"] as List<Map<String, Any?>>).forEachIndexed { k, x ->
        val r = Phone.normalize(x["input"] as String, x["cc"] as String)
        if (k > 0) out.append(",")
        out.append("[${r.ok},${MiniJson.q(r.reason)},${MiniJson.q(r.e164)}]")
    }
    out.append("],\n\"email\": [")
    (v["email"] as List<Any?>).forEachIndexed { k, x ->
        val r = Email.check(x as String)
        if (k > 0) out.append(",")
        out.append("[${r.ok},${MiniJson.q(r.reason)},${MiniJson.q(r.email)},${MiniJson.q(r.suggestion)}]")
    }
    out.append("],\n\"gate\": [")
    (v["gate"] as List<Map<String, Any?>>).forEachIndexed { k, seq ->
        var g = GateState()
        val cfg = GateConfig(liveness = seq["liveness"] as Boolean)
        val lines = (seq["frames"] as List<Map<String, Any?>>).map { fo ->
            val r = CaptureGate.step(g, frame(fo), cfg); g = r.g
            "${r.hint}|${Math.round(r.progress * 10000)}|${r.capture}"
        }
        if (k > 0) out.append(",")
        out.append("[" + lines.joinToString(",") { MiniJson.q(it) } + "]")
    }
    out.append("],\n\"booth\": [")
    (v["booth"] as List<List<Map<String, Any?>>>).forEachIndexed { k, events ->
        var s = BoothMachine.initial()
        val lines = events.map { e ->
            val ev = Event(
                type = e["type"] as String, now = (e["now"] as Number?)?.toDouble(), obs = (e["obs"] as Map<String, Any?>?)?.let { frame(it) },
                photos = (e["photos"] as List<Any?>?)?.map { d(it).toInt() }, id = (e["id"] as Number?)?.toInt(), cc = e["cc"] as String?,
                value = e["value"] as String?, asTyped = (e["asTyped"] as Boolean?) ?: false, ok = (e["ok"] as Boolean?) ?: true,
                d = e["d"]?.let { if (it is Number) it.toInt().toString() else it as String }, patch = (e["patch"] as Map<String, Any?>?)?.mapValues { (kk, vv) -> if (kk == "retentionDays") (vv as Number).toInt() else vv },
            )
            s = BoothMachine.step(s, ev)
            summary(s)
        }
        if (k > 0) out.append(",")
        out.append("[" + lines.joinToString(",") { MiniJson.q(it) } + "]")
    }
    out.append("],\n\"ingest\": [")
    run {
        val ing = Ingest()
        val lines = (v["ingest"] as List<Map<String, Any?>>).map { e ->
            val dd = ing.decide(Upload(e["user"] as String, e["path"] as String, d(e["size"]).toLong(), e["storOk"] as Boolean, e["whole"] as Boolean, e["sha256"] as String))
            "${dd.action}|${dd.reason}|${dd.photoId ?: ""}|${dd.of ?: ""}"
        }
        out.append(lines.joinToString(",") { MiniJson.q(it) })
    }
    out.append("],\n\"faceindex\": [")
    (v["faceindex"] as List<Map<String, Any?>>).forEachIndexed { k, t ->
        val idx = FaceIndex(4)
        for (a in t["adds"] as List<Map<String, Any?>>) idx.add(d(a["photo"]).toInt(), (a["v"] as List<Any?>).map { d(it) }.toDoubleArray())
        val res = (t["queries"] as List<Map<String, Any?>>).map { qq ->
            idx.search((qq["q"] as List<Any?>).map { d(it) }.toDoubleArray(), d(qq["thr"])).joinToString(";") { "${it.photoId}:${it.score}" }
        }
        val before = idx.nonZero(); idx.clear(); val after = idx.nonZero()
        if (k > 0) out.append(",")
        out.append("{\"results\":[" + res.joinToString(",") { MiniJson.q(it) } + "],\"nonZeroBefore\":$before,\"nonZeroAfter\":$after}")
    }
    out.append("]\n}\n")
    File(args[1]).writeText(out.toString())
}

fun summary(s: BoothState): String {
    val st = s.stats
    return listOf(
        s.screen, s.hint, Math.round(s.progress * 10000), s.scanHeld, s.templateHeld, s.contactHeld, s.results.size, s.selected.joinToString("."),
        s.cc, s.phone, s.email, s.error ?: "", s.suggestion ?: "", s.channel ?: "", s.delivered, s.pinEntry.length, s.pinFails, s.lockedUntil.toLong(),
        s.eventClosed, s.settings.liveness, s.settings.whatsapp, s.settings.email,
        st.sessions, st.captures, st.wipes, st.resets, st.timeouts, st.rescans, st.sentQr, st.sentWhatsApp, st.sentEmail, st.pinLockouts,
    ).joinToString("|")
}
