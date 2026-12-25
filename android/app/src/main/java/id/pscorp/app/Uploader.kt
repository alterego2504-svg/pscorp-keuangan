package id.pscorp.app

import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * Unggah ke sesi resumable Google Drive, dipakai oleh Bridge (aplikasi terbuka) dan OutboxWorker (latar belakang).
 * Bisa melanjutkan dari byte terakhir bila sinyal sempat putus.
 */
object Uploader {

    /** Tanya posisi sesi: Pair(offset berikutnya, fileId bila sudah selesai). */
    fun status(session: String, total: Long): Pair<Long, String?> {
        val c = URL(session).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "PUT"; c.doOutput = true; c.connectTimeout = 30000; c.readTimeout = 60000
            c.setRequestProperty("Content-Range", "bytes */$total")
            c.setFixedLengthStreamingMode(0)
            c.outputStream.close()
            val code = c.responseCode
            if (code == 200 || code == 201) {
                val body = c.inputStream.bufferedReader().readText()
                return Pair(total, JSONObject(body).getString("id"))
            }
            if (code == 308) {
                val range = c.getHeaderField("Range") ?: return Pair(0L, null)
                val end = range.substringAfterLast('-').trim().toLongOrNull() ?: -1L
                return Pair(end + 1, null)
            }
            throw Exception("HTTP $code")
        } finally { c.disconnect() }
    }

    private fun skipFully(input: InputStream, n: Long) {
        var left = n
        val buf = ByteArray(65536)
        while (left > 0) {
            val s = input.skip(left)
            if (s > 0) { left -= s; continue }
            val r = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
            if (r < 0) throw Exception("File lebih pendek dari yang diharapkan")
            left -= r
        }
    }

    /** Kirim file; mengembalikan fileId Google Drive. */
    fun send(open: () -> InputStream, session: String, total: Long, chunk: Int, mime: String, resume: Boolean, progress: (Double) -> Unit): String {
        var offset = 0L
        if (resume) {
            val (next, fileId) = status(session, total)
            if (fileId != null) { progress(1.0); return fileId }
            offset = next
        }
        open().use { input ->
            skipFully(input, offset)
            val buf = ByteArray(chunk)
            while (offset < total) {
                var n = 0
                while (n < chunk) { val r = input.read(buf, n, chunk - n); if (r < 0) break; n += r }
                if (n == 0) break
                val end = offset + n - 1
                var attempt = 0
                while (true) {
                    val c = URL(session).openConnection() as HttpURLConnection
                    try {
                        c.requestMethod = "PUT"; c.doOutput = true; c.connectTimeout = 30000; c.readTimeout = 120000
                        c.setRequestProperty("Content-Type", mime)
                        c.setRequestProperty("Content-Range", "bytes $offset-$end/$total")
                        c.setFixedLengthStreamingMode(n)
                        c.outputStream.use { it.write(buf, 0, n) }
                        val code = c.responseCode
                        if (code == 200 || code == 201) {
                            val body = c.inputStream.bufferedReader().readText()
                            progress(1.0)
                            return JSONObject(body).getString("id")
                        }
                        if (code == 308) break
                        throw Exception("HTTP $code")
                    } catch (e: Exception) {
                        if (++attempt >= 4) throw e
                        Thread.sleep(1500L * attempt)
                    } finally { c.disconnect() }
                }
                offset = end + 1
                progress(offset.toDouble() / total)
            }
        }
        throw Exception("Unggah tidak selesai")
    }
}
