package id.pscorp.app

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Pembaruan UI otomatis (OTA) dari GitHub Pages.
 * Saat dibuka, aplikasi membandingkan version.json bawaan/terpasang dengan yang ada di PAGES_URL,
 * mengunduh semua file ke folder sementara, lalu menukarnya. onNew dipanggil bila UI baru sudah terpasang
 * (MainActivity lalu memuat ulang tampilan tanpa keluar aplikasi).
 */
object Ota {
    fun root(ctx: Context) = File(ctx.filesDir, "ota").apply { mkdirs() }
    private fun live(ctx: Context) = File(root(ctx), "www")

    private fun bundledVersion(ctx: Context): Long = try {
        JSONObject(ctx.assets.open("www/version.json").bufferedReader().readText()).optLong("version")
    } catch (e: Exception) { 0L }

    private fun otaVersion(ctx: Context): Long = try {
        JSONObject(File(live(ctx), "version.json").readText()).optLong("version")
    } catch (e: Exception) { 0L }

    fun currentVersion(ctx: Context): Long = maxOf(bundledVersion(ctx), otaVersion(ctx))

    fun entryUrl(ctx: Context): String =
        if (otaVersion(ctx) > bundledVersion(ctx) && File(live(ctx), "index.html").exists())
            "https://appassets.androidplatform.net/ota/www/index.html"
        else "https://appassets.androidplatform.net/assets/www/index.html"

    private fun get(url: String): ByteArray {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15000; c.readTimeout = 30000; c.useCaches = false
        try {
            if (c.responseCode != 200) throw Exception("HTTP ${c.responseCode} $url")
            return c.inputStream.readBytes()
        } finally { c.disconnect() }
    }

    private val busy = java.util.concurrent.atomic.AtomicBoolean(false)

    fun checkInBackground(ctx: Context, onNew: (() -> Unit)? = null) {
        val base = BuildConfig.PAGES_URL.trimEnd('/')
        if (base.isEmpty() || !busy.compareAndSet(false, true)) return
        thread(isDaemon = true) {
            try {
                val remote = JSONObject(String(get("$base/version.json?t=${System.currentTimeMillis()}")))
                val ver = remote.optLong("version")
                if (ver <= currentVersion(ctx)) return@thread
                val tmp = File(root(ctx), "tmp").apply { deleteRecursively(); mkdirs() }
                val files = remote.getJSONArray("files")
                for (i in 0 until files.length()) {
                    val rel = files.getString(i)
                    if (rel.contains("..")) continue
                    val f = File(tmp, rel); f.parentFile?.mkdirs()
                    f.writeBytes(get("$base/$rel"))
                }
                File(tmp, "version.json").writeText(remote.toString())
                val old = File(root(ctx), "old").apply { deleteRecursively() }
                live(ctx).let { if (it.exists()) it.renameTo(old) }
                tmp.renameTo(live(ctx))
                old.deleteRecursively()
                onNew?.invoke()
            } catch (e: Exception) { /* coba lagi pada pengecekan berikutnya */ }
            finally { busy.set(false) }
        }
    }
}
