package booth.core

// Email typed on the touchscreen: shape check and "did you mean" for common domain slips. Mirrors engine/email.mjs.
data class EmailResult(val ok: Boolean, val reason: String? = null, val email: String? = null, val suggestion: String? = null)

object Email {
    val COMMON_DOMAINS = listOf("gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "icloud.com", "live.com", "me.com", "msn.com", "mail.com", "aol.com", "eim.ae", "emirates.net.ae", "proton.me", "protonmail.com")
    private val SHAPE = Regex("^([a-z0-9._%+'-]+)@([a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,})$")
    private const val SPACES = "\t\n\u000b\u000c\r                  　﻿"

    fun dlDistance(a: String, b: String): Int {
        val m = a.length; val n = b.length
        val d = Array(m + 1) { IntArray(n + 1) }
        for (i in 0..m) d[i][0] = i
        for (j in 0..n) d[0][j] = j
        for (i in 1..m) for (j in 1..n) {
            val cost = if (a[i - 1] == b[j - 1]) 0 else 1
            d[i][j] = minOf(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) d[i][j] = minOf(d[i][j], d[i - 2][j - 2] + 1)
        }
        return d[m][n]
    }

    fun check(input: String): EmailResult {
        val s = input.lowercase().filter { it !in SPACES }
        if (s.isEmpty()) return EmailResult(false, "empty")
        val m = SHAPE.matchEntire(s)
        val local = m?.groupValues?.get(1)
        if (m == null || local!!.startsWith(".") || local.endsWith(".") || local.contains("..")) return EmailResult(false, "shape")
        val domain = m.groupValues[2]
        if (domain !in COMMON_DOMAINS) {
            var best: String? = null; var bestD = 3
            for (c in COMMON_DOMAINS) { val dd = dlDistance(domain, c); if (dd < bestD) { bestD = dd; best = c } }
            if (best != null && bestD <= 2) return EmailResult(true, null, s, "$local@$best")
        }
        return EmailResult(true, null, s)
    }
}
