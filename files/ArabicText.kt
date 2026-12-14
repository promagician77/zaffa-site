package booth.core

// Arabic-first text: Eastern Arabic digits and Arabic counting grammar (CLDR plural categories).
// Same rules as engine/arabic.mjs; tools/kotlin_parity.mjs checks both give identical strings.
object ArabicText {
    private const val AR_DIGITS = "٠١٢٣٤٥٦٧٨٩"

    fun toArabicDigits(v: Any): String {
        val sb = StringBuilder()
        for (ch in v.toString()) sb.append(if (ch in '0'..'9') AR_DIGITS[ch - '0'] else ch)
        return sb.toString()
    }

    fun toLatinDigits(s: String): String {
        val sb = StringBuilder()
        for (ch in s) {
            val c = ch.code
            when {
                c in 0x660..0x669 -> sb.append(('0'.code + c - 0x660).toChar())
                c in 0x6f0..0x6f9 -> sb.append(('0'.code + c - 0x6f0).toChar())
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun arPlural(n: Int): String {
        if (n == 0) return "zero"
        if (n == 1) return "one"
        if (n == 2) return "two"
        val m = n % 100
        if (m in 3..10) return "few"
        if (m in 11..99) return "many"
        return "other"
    }

    fun photosAr(n: Int, accusative: Boolean = false): String = when (arPlural(n)) {
        "zero" -> "لا صور"
        "one" -> "صورة واحدة"
        "two" -> if (accusative) "صورتين" else "صورتان"
        "few" -> "${toArabicDigits(n)} صور"
        else -> "${toArabicDigits(n)} صورة"
    }

    fun selectedAr(n: Int): String = when (n) {
        0 -> "لم تختر أي صورة"
        2 -> "صورتان مختارتان"
        else -> "${photosAr(n)} مختارة"
    }

    fun foundAr(n: Int): String = if (n == 0) "لم نجد صورًا لك بعد" else "وجدنا ${photosAr(n, true)} لك"

    fun sentAr(n: Int, channel: String): String {
        val where = when (channel) { "email" -> "على بريدك"; "qr" -> "على جوالك"; else -> "على واتساب" }
        return "وصلتك ${photosAr(n)} $where"
    }

    fun secondsAr(n: Int): String = when (arPlural(n)) {
        "zero" -> "لحظات"
        "one" -> "ثانية واحدة"
        "two" -> "ثانيتين"
        "few" -> "${toArabicDigits(n)} ثوانٍ"
        else -> "${toArabicDigits(n)} ثانية"
    }

    fun resetLineAr(n: Int): String = "تعود الشاشة للبداية خلال ${secondsAr(n)}"
}
