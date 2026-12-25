package id.pscorp.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/**
 * Mengirim antrean offline saat aplikasi ditutup/di latar belakang, begitu HP mendapat sinyal.
 * Hanya berjalan ketika aplikasi tidak terbuka (dibatalkan saat aplikasi dibuka) sehingga tidak bentrok dengan JS.
 * Setiap perintah ber-opId, jadi server tidak mencatat dua kali walau terkirim ulang.
 */
class OutboxWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {

    private class RetryLater(msg: String) : Exception(msg)
    private val retryCodes = setOf("REMOTE_LOCK", "REMOTE_END", "BUSY", "SERVER", "ERR")

    override fun doWork(): Result {
        val ctx = applicationContext
        val st = NativeQueue.load(ctx) ?: return Result.success()
        val items = st.optJSONArray("items") ?: return Result.success()
        if (items.length() == 0) return Result.success()
        val api = st.optString("api")
        val token = Prefs.queueToken(ctx) ?: return Result.success()
        val meta = st.optJSONObject("meta") ?: JSONObject()
        val map = st.optJSONObject("map") ?: JSONObject()
        var sent = 0
        try {
            while (items.length() > 0) {
                if (isStopped) return Result.retry()
                val item = items.getJSONObject(0)
                val opId = item.optString("opId")
                try {
                    if (item.optString("kind") == "upload") {
                        val doc = upload(ctx, api, token, meta, item)
                        map.put(opId, doc.optString("id"))
                        NativeQueue.addDone(ctx, opId, true, doc, null, null)
                    } else {
                        val r = call(api, item.optString("action"), token, resolve(item.optJSONObject("payload") ?: JSONObject(), map), meta)
                        if (r.optBoolean("ok")) NativeQueue.addDone(ctx, opId, true, r.opt("data"), null, null)
                        else {
                            val code = r.optString("code")
                            if (retryCodes.contains(code) || code == "AUTH") throw RetryLater(r.optString("error"))
                            NativeQueue.addDone(ctx, opId, false, null, r.optString("error", "Gagal"), code)
                        }
                    }
                } catch (e: FinalFail) {
                    NativeQueue.addDone(ctx, opId, false, null, e.message ?: "Gagal", e.code)
                }
                items.remove(0)
                sent++
                NativeQueue.saveItems(ctx, items, map)
            }
        } catch (e: RetryLater) {
            NativeQueue.saveItems(ctx, items, map)
            if (sent > 0) Push.show(ctx, "PSCorp", "$sent item terkirim. ${items.length()} lainnya dicoba lagi nanti.", "account")
            return Result.retry()
        } catch (e: IOException) {
            NativeQueue.saveItems(ctx, items, map)
            return Result.retry()
        } catch (e: Exception) {
            NativeQueue.saveItems(ctx, items, map)
            return Result.retry()
        }
        if (sent > 0) Push.show(ctx, "Antrean PSCorp terkirim", "$sent perintah/unggahan yang tersimpan di HP sudah terkirim.", "account")
        return Result.success()
    }

    /** Ganti id unggahan lokal ("lu…") dengan id dokumen server; dokumen yang gagal dilepas dari checkout. */
    private fun resolve(p: JSONObject, map: JSONObject): JSONObject {
        val s = Regex("\"(lu[0-9a-z]{10,})\"").replace(p.toString()) { m -> map.optString(m.groupValues[1]).let { v -> if (v.isNotEmpty()) "\"$v\"" else m.value } }
        val o = JSONObject(s)
        o.optJSONArray("docs")?.let { docs ->
            val keep = JSONArray()
            for (i in 0 until docs.length()) { val d = docs.optJSONObject(i) ?: continue; if (!d.optString("docId").startsWith("lu")) keep.put(d) }
            o.put("docs", keep)
        }
        return o
    }

    private fun upload(ctx: Context, api: String, token: String, meta: JSONObject, item: JSONObject): JSONObject {
        val opId = item.optString("opId")
        val size = item.optLong("size")
        val mime = item.optString("mime", "application/octet-stream")
        if (item.optString("uploadId").isEmpty() || item.optString("session").isEmpty()) {
            val r = call(api, "upload.start", token, JSONObject().put("name", item.optString("name")).put("mime", mime).put("size", size)
                .put("target", item.optJSONObject("target") ?: JSONObject()).put("native", true), meta)
            if (!r.optBoolean("ok")) {
                if (retryCodes.contains(r.optString("code"))) throw RetryLater(r.optString("error"))
                throw FinalFail(r.optString("error", "Gagal memulai unggahan"), r.optString("code"))
            }
            val d = r.getJSONObject("data")
            item.put("uploadId", d.optString("uploadId")).put("session", d.optString("session")).put("chunk", d.optInt("chunk", 4 * 1024 * 1024))
            NativeQueue.addUpdate(ctx, opId, d.optString("uploadId"), d.optString("session"))
        }
        val fileId = try {
            Uploader.send({ NativeQueue.open(ctx, item.optString("ref")) }, item.optString("session"), size, item.optInt("chunk", 4 * 1024 * 1024), mime, true) { _ -> }
        } catch (e: IOException) { throw e } catch (e: Exception) {
            if (e.message?.contains("HTTP 404") == true || e.message?.contains("HTTP 410") == true) { item.put("uploadId", "").put("session", ""); throw RetryLater("Sesi unggah diulang") }
            throw RetryLater(e.message ?: "Unggah gagal")
        }
        val r = call(api, "upload.commit", token, JSONObject().put("uploadId", item.optString("uploadId")).put("fileId", fileId), meta)
        if (!r.optBoolean("ok")) throw RetryLater(r.optString("error"))
        return r.getJSONObject("data").getJSONObject("doc")
    }

    private class FinalFail(msg: String, val code: String) : Exception(msg)

    /** POST ke GAS (balasan GAS berupa redirect 302 → diikuti dengan GET). */
    private fun call(api: String, action: String, token: String, payload: JSONObject, meta: JSONObject): JSONObject {
        val body = JSONObject().put("action", action).put("token", token).put("payload", payload).put("meta", meta).toString().toByteArray(Charsets.UTF_8)
        var c = URL(api).openConnection() as HttpURLConnection
        try {
            c.instanceFollowRedirects = false
            c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 30000; c.readTimeout = 90000
            c.setRequestProperty("Content-Type", "text/plain;charset=utf-8")
            c.setFixedLengthStreamingMode(body.size)
            c.outputStream.use { it.write(body) }
            var code = c.responseCode
            var hops = 0
            while (code in 301..308 && code != 304 && hops++ < 5) {
                val loc = c.getHeaderField("Location") ?: break
                c.disconnect()
                c = URL(loc).openConnection() as HttpURLConnection
                c.connectTimeout = 30000; c.readTimeout = 90000
                code = c.responseCode
            }
            if (code >= 500) throw IOException("HTTP $code")
            return JSONObject(c.inputStream.bufferedReader().readText())
        } finally { c.disconnect() }
    }

    companion object {
        private const val NAME = "pscorp_outbox"

        /** Dijadwalkan saat aplikasi masuk latar belakang; menunggu sampai ada koneksi. */
        fun schedule(ctx: Context) {
            if (NativeQueue.pending(ctx) == 0) return
            val req = OneTimeWorkRequestBuilder<OutboxWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInitialDelay(5, TimeUnit.SECONDS)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(ctx).enqueueUniqueWork(NAME, ExistingWorkPolicy.REPLACE, req)
            if (!online(ctx)) Push.show(ctx, "Antrean PSCorp", "${NativeQueue.pending(ctx)} perintah/unggahan tersimpan di HP dan akan dikirim otomatis saat ada sinyal.", "account")
        }

        fun cancel(ctx: Context) { WorkManager.getInstance(ctx).cancelUniqueWork(NAME) }

        private fun online(ctx: Context): Boolean {
            val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return false
            val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
            return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        }
    }
}
