package booth.core

// Photo intake rules for the booth's own FTP server (on Android: an Ftplet on Apache MINA FtpServer calls
// decide() from onUploadEnd with the file's bytes checked by jpegWhole() and hashed with SHA-256).
// Mirrors engine/ingest.mjs.
data class Upload(val user: String, val path: String, val size: Long, val storOk: Boolean, val whole: Boolean, val sha256: String)
data class Decision(val action: String, val reason: String, val photoId: String? = null, val of: String? = null)

class Ingest {
    val hashes = HashMap<String, String>()
    private val perUser = HashMap<String, Int>()
    val counts = linkedMapOf("index" to 0, "raw" to 0, "sidecar" to 0, "not-jpeg" to 0, "upload-failed" to 0, "truncated" to 0, "duplicate" to 0)

    companion object {
        val RAW_EXT = listOf(".cr2", ".cr3", ".arw", ".nef", ".nrw", ".raf", ".dng", ".orf", ".rw2")
        val SIDE_EXT = listOf(".xmp", ".thm", ".mp4", ".mov", ".wav")
        fun extOf(path: String): String { val m = Regex("\\.[^./\\\\]+$").find(path); return m?.value?.lowercase() ?: "" }

        fun jpegWhole(b: ByteArray): Boolean {
            val n = b.size
            if (n < 1024 || b[0] != 0xff.toByte() || b[1] != 0xd8.toByte()) return false
            var end = n
            while (end > 2 && b[end - 1] == 0.toByte()) end--
            if (!(b[end - 2] == 0xff.toByte() && b[end - 1] == 0xd9.toByte())) return false
            val lim = minOf(n - 1, 1 shl 16)
            for (i in 2 until lim) if (b[i] == 0xff.toByte() && b[i + 1] == 0xda.toByte()) return true
            return false
        }
    }

    fun decide(e: Upload): Decision {
        val ext = extOf(e.path)
        val reason = when {
            ext in RAW_EXT -> "raw"
            ext in SIDE_EXT -> "sidecar"
            ext != ".jpg" && ext != ".jpeg" -> "not-jpeg"
            !e.storOk -> "upload-failed"
            !e.whole -> "truncated"
            hashes.containsKey(e.sha256) -> "duplicate"
            else -> "index"
        }
        counts[reason] = counts[reason]!! + 1
        if (reason != "index") return Decision("skip", reason, null, if (reason == "duplicate") hashes[e.sha256] else null)
        val n = (perUser[e.user] ?: 0) + 1
        perUser[e.user] = n
        val photoId = "${e.user}-${n.toString().padStart(4, '0')}"
        hashes[e.sha256] = photoId
        return Decision("index", reason, photoId)
    }
}
