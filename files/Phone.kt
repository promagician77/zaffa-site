package booth.core

// WhatsApp numbers typed on the booth (Arabic or Latin digits, spaces, 0 / 00 / + prefixes).
// Mobile patterns from Google's libphonenumber metadata (Apache-2.0). Mirrors engine/phone.mjs.
data class Country(val cc: String, val iso: String, val trunk0: Boolean, val mobile: String, val len: Int) {
    val re = Regex("^(?:$mobile)$")
}

data class PhoneResult(val ok: Boolean, val reason: String? = null, val cc: String? = null, val national: String? = null, val e164: String? = null)

object Phone {
    val COUNTRIES = listOf(
        Country("971", "AE", true, "5[02-68]\\d{7}", 9),
        Country("966", "SA", true, "579[0-8]\\d{5}|5(?:[013-689]\\d|7[0-8])\\d{6}", 9),
        Country("968", "OM", false, "(?:1505|90[1-9]\\d)\\d{4}|(?:7[124-9]|9[1-9])\\d{6}", 8),
        Country("965", "KW", false, "(?:41\\d\\d|5(?:(?:[05]\\d|1[0-7]|6[56])\\d|2(?:22|5[25])|7(?:55|77)|88[58]|999)|6(?:(?:0[034679]|5[015-9]|6\\d)\\d|1(?:00|11|6[16])|2[26]2|3[36]3|4[46]4|7(?:0[013-9]|[67]\\d)|8[68]8|9(?:[069]\\d|3[039]))|9(?:(?:[04679]\\d|8[057-9])\\d|1(?:00|1[01]|99)|2(?:00|2\\d)|3(?:00|3[03])|5(?:00|5\\d)))\\d{4}", 8),
        Country("973", "BH", false, "(?:3(?:[0-79]\\d|8[0-57-9])\\d|6(?:3(?:00|33|6[16])|441|6(?:3[03-9]|[69]\\d|7[0-689])))\\d{4}", 8),
        Country("974", "QA", false, "[35-7]\\d{7}", 8),
    )
    private val BY_CC = COUNTRIES.associateBy { it.cc }

    // The same characters JavaScript's \s matches, plus marks and separators guests type.
    private const val SPACES = "\t\n\u000b\u000c\r                  　﻿"
    private const val SEPARATORS = "‎‏-()./"
    fun stripSeparators(s: String): String = s.filter { it !in SPACES && it !in SEPARATORS }
    private fun allDigits(s: String) = s.isNotEmpty() && s.all { it in '0'..'9' }

    fun normalize(input: String, selectedCc: String = "971"): PhoneResult {
        var s = stripSeparators(ArabicText.toLatinDigits(input))
        if (s.isEmpty()) return PhoneResult(false, "empty")
        if (s.startsWith("00")) s = "+" + s.substring(2)
        var cc = selectedCc
        var national: String
        if (s.startsWith("+")) {
            val digits = s.substring(1)
            if (!allDigits(digits)) return PhoneResult(false, "not-digits")
            val found = BY_CC.keys.firstOrNull { digits.startsWith(it) } ?: return PhoneResult(false, "unsupported-country")
            cc = found
            national = digits.substring(found.length)
        } else {
            if (!allDigits(s)) return PhoneResult(false, "not-digits")
            national = s
            val c = BY_CC[cc]!!
            if (c.trunk0 && national.startsWith("0")) national = national.substring(1)
            else if (national.startsWith(cc) && national.length == cc.length + c.len) national = national.substring(cc.length)
        }
        val c = BY_CC[cc] ?: return PhoneResult(false, "unsupported-country")
        if (c.trunk0 && national.startsWith("0") && national.length == c.len + 1) national = national.substring(1)
        if (national.length != c.len) return PhoneResult(false, if (national.length < c.len) "too-short" else "too-long", cc)
        if (!c.re.matches(national)) return PhoneResult(false, "not-mobile", cc)
        return PhoneResult(true, null, cc, national, "+$cc$national")
    }
}
