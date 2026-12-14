package booth.core

import kotlin.math.max

// The booth's screens as one pure state machine (Scan -> searching -> Your photos -> Send -> Done -> Scan).
// The Android layer feeds it camera frames, search results, taps, delivery callbacks and a 1-second tick,
// and draws whatever screen it says. Every way back to Scan goes through wipe(). Mirrors engine/booth.mjs.
object Timeouts { const val PHOTOS_IDLE = 45000.0; const val SEND_IDLE = 60000.0; const val NO_PHOTOS = 12000.0; const val DONE = 10000.0; const val SEARCH = 20000.0; const val SENDING = 30000.0; const val PIN_IDLE = 30000.0; const val SETTINGS_IDLE = 120000.0 }

fun fnv1a(s: String): Long {
    var h = 0x811c9dc5.toInt()
    for (ch in s) { h = h xor ch.code; h *= 0x01000193 }
    return h.toLong() and 0xffffffffL
}
fun pinHash(pin: String): Long = fnv1a("zaffa-pin:$pin")

data class Settings(
    val eventName: String = "Hamad & Latifa", val eventDate: String = "2026-12-18", val hall: String = "women", val strictness: String = "strict",
    val whatsapp: Boolean = true, val email: Boolean = true, val liveness: Boolean = true, val retentionDays: Int = 30, val pinHash: Long = pinHash("2468"),
)

data class Stats(val sessions: Int = 0, val captures: Int = 0, val wipes: Int = 0, val resets: Int = 0, val timeouts: Int = 0, val rescans: Int = 0, val sentQr: Int = 0, val sentWhatsApp: Int = 0, val sentEmail: Int = 0, val pinLockouts: Int = 0)

data class BoothState(
    val screen: String = "scan", val now: Double = 0.0, val since: Double = 0.0, val lastTouch: Double = 0.0,
    val gate: GateState = GateState(), val hint: String = "noFace", val progress: Double = 0.0,
    val scanHeld: Boolean = false, val templateHeld: Boolean = false, val contactHeld: Boolean = false,
    val results: List<Int> = emptyList(), val selected: List<Int> = emptyList(),
    val cc: String = "971", val phone: String = "", val email: String = "", val error: String? = null, val suggestion: String? = null,
    val channel: String? = null, val delivered: Int = 0,
    val pinEntry: String = "", val pinFails: Int = 0, val lockedUntil: Double = 0.0,
    val settings: Settings = Settings(), val eventClosed: Boolean = false, val stats: Stats = Stats(),
)

data class Event(
    val type: String, val now: Double? = null, val obs: Frame? = null, val photos: List<Int>? = null, val id: Int? = null,
    val cc: String? = null, val value: String? = null, val asTyped: Boolean = false, val ok: Boolean = true, val d: String? = null,
    val patch: Map<String, Any?>? = null,
)

object BoothMachine {
    fun initial(settings: Settings = Settings(), now: Double = 0.0) = BoothState(now = now, since = now, lastTouch = now, settings = settings)

    private fun BoothState.go(screen: String) = copy(screen = screen, since = now, lastTouch = now)

    fun wipe(s: BoothState, reason: String): BoothState {
        var st = s.stats.copy(resets = s.stats.resets + 1)
        if (reason == "timeout") st = st.copy(timeouts = st.timeouts + 1)
        if (reason == "rescan") st = st.copy(rescans = st.rescans + 1)
        return s.copy(
            screen = "scan", since = s.now, lastTouch = s.now, gate = GateState(), hint = "noFace", progress = 0.0,
            scanHeld = false, templateHeld = false, contactHeld = false, results = emptyList(), selected = emptyList(),
            cc = "971", phone = "", email = "", error = null, suggestion = null, channel = null, delivered = 0, pinEntry = "", stats = st,
        )
    }

    fun step(s0: BoothState, ev: Event): BoothState {
        var s = if (ev.now != null) s0.copy(now = max(s0.now, ev.now)) else s0
        when (ev.type) {
            "frame" -> {
                if (s.screen != "scan") return s
                val r = CaptureGate.step(s.gate, ev.obs!!, GateConfig(liveness = s.settings.liveness))
                s = s.copy(gate = r.g, hint = r.hint, progress = r.progress)
                if (r.capture) {
                    s = s.copy(scanHeld = true, templateHeld = true).go("searching")
                    s = s.copy(stats = s.stats.copy(captures = s.stats.captures + 1, sessions = s.stats.sessions + 1))
                }
                return s
            }
            "searchDone" -> {
                if (s.screen != "searching") return s
                val p = ev.photos!!
                s = s.copy(scanHeld = false, templateHeld = false, results = p.toList(), selected = emptyList(), stats = s.stats.copy(wipes = s.stats.wipes + 1))
                return s.go(if (p.isNotEmpty()) "photos" else "nophotos")
            }
            "searchFailed" -> {
                if (s.screen != "searching") return s
                return wipe(s.copy(scanHeld = false, templateHeld = false, stats = s.stats.copy(wipes = s.stats.wipes + 1)), "error")
            }
            "tap" -> {
                val id = ev.id!!
                if (s.screen != "photos" || id !in s.results) return s
                val sel = if (id in s.selected) s.selected.filter { it != id } else s.results.filter { it == id || it in s.selected }
                return s.copy(selected = sel, lastTouch = s.now)
            }
            "selectAll" -> {
                if (s.screen != "photos") return s
                val all = s.selected.size == s.results.size
                return s.copy(selected = if (all) emptyList() else s.results.toList(), lastTouch = s.now)
            }
            "scroll" -> return if (s.screen == "photos" || s.screen == "send") s.copy(lastTouch = s.now) else s
            "next" -> return if (s.screen != "photos" || s.selected.isEmpty()) s else s.copy(error = null).go("send")
            "rescan" -> return if (s.screen != "photos" && s.screen != "nophotos") s else wipe(s, "rescan")
            "edit" -> return if (s.screen != "send") s else s.copy(error = null, suggestion = null).go("photos")
            "setCountry" -> return if (s.screen != "send") s else s.copy(cc = ev.cc!!, error = null, lastTouch = s.now)
            "typePhone" -> return if (s.screen != "send") s else s.copy(phone = ev.value ?: "", error = null, lastTouch = s.now)
            "typeEmail" -> return if (s.screen != "send") s else s.copy(email = ev.value ?: "", error = null, suggestion = null, lastTouch = s.now)
            "sendWhatsApp" -> {
                if (s.screen != "send" || !s.settings.whatsapp) return s
                val p = Phone.normalize(s.phone, s.cc)
                if (!p.ok) return s.copy(error = "badPhone", lastTouch = s.now)
                return s.copy(channel = "whatsapp", contactHeld = true, error = null).go("sending")
            }
            "sendEmail" -> {
                if (s.screen != "send" || !s.settings.email) return s
                val e = Email.check(s.email)
                if (!e.ok) return s.copy(error = "badEmail", lastTouch = s.now)
                if (e.suggestion != null && !ev.asTyped) return s.copy(error = "didYouMean", suggestion = e.suggestion, lastTouch = s.now)
                return s.copy(channel = "email", contactHeld = true, error = null, suggestion = null).go("sending")
            }
            "useSuggestion" -> return if (s.screen != "send" || s.suggestion == null) s else s.copy(email = s.suggestion, suggestion = null, error = null, lastTouch = s.now)
            "qrOpened" -> {
                if (s.screen != "send") return s
                val n = s.copy(channel = "qr", delivered = s.selected.size).go("done")
                return n.copy(stats = n.stats.copy(sentQr = n.stats.sentQr + 1))
            }
            "delivered" -> {
                if (s.screen != "sending") return s
                if (!ev.ok) return s.copy(contactHeld = false, error = "sendFailed").go("send")
                val n = s.copy(contactHeld = false, phone = "", email = "", delivered = s.selected.size).go("done")
                return if (s.channel == "email") n.copy(stats = n.stats.copy(sentEmail = n.stats.sentEmail + 1)) else n.copy(stats = n.stats.copy(sentWhatsApp = n.stats.sentWhatsApp + 1))
            }
            "restart" -> return if (s.screen != "done") s else wipe(s, "restart")
            "cornerHold" -> {
                if (s.screen == "searching" || s.screen == "sending" || s.screen == "pin" || s.screen == "settings") return s
                return wipe(s, "staff").copy(pinEntry = "").go("pin")
            }
            "pinDigit" -> {
                if (s.screen != "pin") return s
                if (s.now < s.lockedUntil) return s.copy(lastTouch = s.now)
                val entry = (s.pinEntry + ev.d!!).take(4)
                if (entry.length < 4) return s.copy(pinEntry = entry, lastTouch = s.now)
                if (pinHash(entry) == s.settings.pinHash) return s.copy(pinEntry = "", pinFails = 0).go("settings")
                val fails = s.pinFails + 1
                if (fails >= 5) return s.copy(pinEntry = "", pinFails = 0, lockedUntil = s.now + 300000, lastTouch = s.now, stats = s.stats.copy(pinLockouts = s.stats.pinLockouts + 1))
                return s.copy(pinEntry = "", pinFails = fails, lastTouch = s.now)
            }
            "pinCancel" -> return if (s.screen != "pin") s else s.copy(pinEntry = "").go("scan")
            "saveSettings" -> {
                if (s.screen != "settings") return s
                var st = s.settings
                for ((k, v) in ev.patch ?: emptyMap()) st = when (k) {
                    "liveness" -> st.copy(liveness = v as Boolean)
                    "whatsapp" -> st.copy(whatsapp = v as Boolean)
                    "email" -> st.copy(email = v as Boolean)
                    "strictness" -> st.copy(strictness = v as String)
                    "hall" -> st.copy(hall = v as String)
                    "retentionDays" -> st.copy(retentionDays = (v as Number).toInt())
                    "eventName" -> st.copy(eventName = v as String)
                    else -> st
                }
                return s.copy(settings = st, lastTouch = s.now)
            }
            "closeSettings" -> return if (s.screen != "settings") s else s.go("scan")
            "closeEvent" -> return if (s.screen != "settings") s else s.copy(eventClosed = true, lastTouch = s.now)
            "tick" -> {
                val idle = s.now - s.lastTouch; val inScreen = s.now - s.since
                if (s.screen == "photos" && idle >= Timeouts.PHOTOS_IDLE) return wipe(s, "timeout")
                if (s.screen == "send" && idle >= Timeouts.SEND_IDLE) return wipe(s, "timeout")
                if (s.screen == "nophotos" && inScreen >= Timeouts.NO_PHOTOS) return wipe(s, "timeout")
                if (s.screen == "done" && inScreen >= Timeouts.DONE) return wipe(s, "timeout")
                if (s.screen == "searching" && inScreen >= Timeouts.SEARCH) return wipe(s.copy(scanHeld = false, templateHeld = false, stats = s.stats.copy(wipes = s.stats.wipes + 1)), "timeout")
                if (s.screen == "sending" && inScreen >= Timeouts.SENDING) return s.copy(contactHeld = false, error = "sendFailed").go("send")
                if (s.screen == "pin" && idle >= Timeouts.PIN_IDLE) return s.copy(pinEntry = "").go("scan")
                if (s.screen == "settings" && idle >= Timeouts.SETTINGS_IDLE) return s.go("scan")
                return s
            }
            else -> return s
        }
    }
}
