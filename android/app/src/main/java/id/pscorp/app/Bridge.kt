package id.pscorp.app

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Jembatan JS ↔ native. JS: PSAndroid.postMessage(JSON {id, cmd, args}); balasan: window.__psNative({id, ok, result|error|progress}).
 * Unggah besar dikirim LANGSUNG ke sesi resumable Google Drive (tidak lewat GAS).
 */
class Bridge(private val act: MainActivity) {
    private val pool = Executors.newFixedThreadPool(3)
    private var pickId: Int = 0

    @JavascriptInterface
    fun postMessage(json: String) {
        val m = try { JSONObject(json) } catch (e: Exception) { return }
        val id = m.optInt("id")
        val args = m.optJSONObject("args") ?: JSONObject()
        when (m.optString("cmd")) {
            "info" -> reply(id, JSONObject().put("platform", "android").put("version", BuildConfig.VERSION_NAME)
                .put("fcm", Prefs.fcm(act) ?: "").put("deviceId", Prefs.deviceId(act)).put("ui", Ota.currentVersion(act)))
            "token.get" -> reply(id, JSONObject().put("token", Prefs.token(act) ?: JSONObject.NULL))
            "token.set" -> { Prefs.setToken(act, args.optString("token")); reply(id, true) }
            "token.clear" -> { Prefs.setToken(act, null); reply(id, true) }
            "pickFiles" -> act.runOnUiThread {
                pickId = id
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, args.optBoolean("multiple"))
                try { act.pickDocs.launch(i) } catch (e: Exception) { fail(id, e.message ?: "Tidak bisa membuka pemilih file") }
            }
            "upload" -> pool.execute { upload(id, args) }
            "stage" -> pool.execute {
                try { reply(id, JSONObject().put("ref", NativeQueue.stage(act, args.getString("ref"), args.getString("id")))) }
                catch (e: Exception) { fail(id, "Gagal menyalin file: " + (e.message ?: "")) }
            }
            "unstage" -> pool.execute { NativeQueue.unstage(act, args.optString("id")); reply(id, true) }
            "queue.sync" -> pool.execute { NativeQueue.save(act, args); reply(id, true) }
            "queue.results" -> pool.execute { reply(id, NativeQueue.results(act)) }
            "queue.ack" -> pool.execute { NativeQueue.ack(act, args.optJSONArray("ids") ?: JSONArray()); reply(id, true) }
            "saveFile" -> pool.execute { saveFile(id, args) }
            "exit" -> act.runOnUiThread { reply(id, true); act.finish() }
            "haptic" -> act.runOnUiThread { act.web.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); reply(id, true) }
            // Pindai QR (label inventaris) memakai Google Code Scanner: tanpa izin kamera, UI dari Google Play Services
            "scan" -> act.runOnUiThread {
                val opts = com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions.Builder()
                    .setBarcodeFormats(com.google.mlkit.vision.barcode.common.Barcode.FORMAT_QR_CODE).build()
                com.google.mlkit.vision.codescanner.GmsBarcodeScanning.getClient(act, opts).startScan()
                    .addOnSuccessListener { b -> reply(id, b.rawValue ?: "") }
                    .addOnCanceledListener { reply(id, "") }
                    .addOnFailureListener { e -> fail(id, e.message ?: "Pemindai tidak tersedia") }
            }
            "reloadUi" -> { reply(id, true); act.runOnUiThread { act.reloadUi() } }
            "openExternal" -> act.runOnUiThread { runCatching { act.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(args.optString("url")))) }; reply(id, true) }
            else -> fail(id, "Perintah tidak dikenal")
        }
    }

    fun onPicked(code: Int, data: Intent?) {
        val out = JSONArray()
        if (code == Activity.RESULT_OK && data != null) {
            val uris = mutableListOf<Uri>()
            data.clipData?.let { c -> for (i in 0 until c.itemCount) uris.add(c.getItemAt(i).uri) } ?: data.data?.let { uris.add(it) }
            for (u in uris) {
                var name = "dokumen"; var size = 0L
                act.contentResolver.query(u, null, null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); val si = c.getColumnIndex(OpenableColumns.SIZE)
                        if (ni >= 0) name = c.getString(ni) ?: name
                        if (si >= 0) size = c.getLong(si)
                    }
                }
                out.put(JSONObject().put("ref", u.toString()).put("name", name).put("size", size).put("mime", act.contentResolver.getType(u) ?: "application/octet-stream"))
            }
        }
        reply(pickId, out)
    }

    private fun upload(id: Int, a: JSONObject) {
        try {
            val ref = a.getString("ref")
            val fileId = Uploader.send({ NativeQueue.open(act, ref) }, a.getString("session"), a.getLong("size"),
                a.optInt("chunk", 4 * 1024 * 1024), a.optString("mime", "application/octet-stream"), a.optBoolean("resume")) { p -> progress(id, p) }
            reply(id, JSONObject().put("fileId", fileId))
        } catch (e: Exception) { fail(id, "Unggah gagal: " + (e.message ?: e.javaClass.simpleName)) }
    }

    private fun saveFile(id: Int, a: JSONObject) {
        try {
            val name = a.optString("name", "dokumen").replace(Regex("[\\\\/:*?\"<>|]"), "_")
            val mime = a.optString("mime", "application/octet-stream")
            val parts = a.getJSONArray("parts")
            val write: (java.io.OutputStream) -> Unit = { os -> for (i in 0 until parts.length()) os.write(Base64.decode(parts.getString(i), Base64.DEFAULT)) }
            val uri: Uri
            if (Build.VERSION.SDK_INT >= 29) {
                val v = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.MIME_TYPE, mime)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Keuangan PSCorp")
                }
                uri = act.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v)!!
                act.contentResolver.openOutputStream(uri)!!.use(write)
            } else {
                val dir = File(act.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Keuangan PSCorp").apply { mkdirs() }
                val f = File(dir, name)
                FileOutputStream(f).use(write)
                uri = androidx.core.content.FileProvider.getUriForFile(act, act.packageName + ".files", f)
            }
            act.runOnUiThread {
                runCatching { act.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
            }
            reply(id, "Download/Keuangan PSCorp/$name")
        } catch (e: Exception) { fail(id, "Gagal menyimpan: " + e.message) }
    }

    /* ---------- kirim ke JS ---------- */
    private fun js(payload: String) = act.runOnUiThread { act.web.evaluateJavascript("window.__psNative&&window.__psNative($payload)", null) }
    fun reply(id: Int, result: Any) = js(JSONObject().put("id", id).put("ok", true).put("result", result).toString())
    fun fail(id: Int, msg: String) = js(JSONObject().put("id", id).put("ok", false).put("error", msg).toString())
    private fun progress(id: Int, p: Double) = js(JSONObject().put("id", id).put("progress", p).toString())
    fun emit(event: String, extra: String) = js("{\"event\":\"$event\"" + (if (extra.isNotEmpty()) ",$extra" else "") + "}")
}
