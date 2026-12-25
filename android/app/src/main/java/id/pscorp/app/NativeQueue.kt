package id.pscorp.app

import android.content.Context
import android.net.Uri
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import org.json.JSONArray
import org.json.JSONObject

/**
 * Salinan antrean offline di sisi native (disalin dari JS setiap kali antrean berubah).
 * Dipakai OutboxWorker untuk mengirim saat aplikasi ditutup; hasilnya dibaca JS saat aplikasi dibuka lagi.
 */
object NativeQueue {
    private const val STATE = "outbox.json"
    private const val DONE = "outbox_done.json"

    private fun file(ctx: Context, name: String) = File(ctx.filesDir, name)
    private fun read(ctx: Context, name: String): JSONObject? = try {
        val f = file(ctx, name); if (f.exists()) JSONObject(f.readText()) else null
    } catch (e: Exception) { null }
    private fun write(ctx: Context, name: String, o: JSONObject) {
        val tmp = file(ctx, "$name.tmp"); tmp.writeText(o.toString()); tmp.renameTo(file(ctx, name))
    }

    /* ---------- dari JS ---------- */
    @Synchronized fun save(ctx: Context, a: JSONObject) {
        val token = a.optString("token")
        if (token.isNotEmpty()) Prefs.setQueueToken(ctx, token)
        a.remove("token")
        write(ctx, STATE, a)
    }
    @Synchronized fun results(ctx: Context): JSONObject = read(ctx, DONE) ?: JSONObject().put("done", JSONArray()).put("updates", JSONArray())
    @Synchronized fun ack(ctx: Context, ids: JSONArray) {
        val r = results(ctx)
        val keep = JSONArray(); val set = HashSet<String>()
        for (i in 0 until ids.length()) set.add(ids.optString(i))
        val d = r.optJSONArray("done") ?: JSONArray()
        for (i in 0 until d.length()) { val x = d.getJSONObject(i); if (!set.contains(x.optString("opId"))) keep.put(x) }
        r.put("done", keep)
        write(ctx, DONE, r)
    }

    /* ---------- untuk worker ---------- */
    @Synchronized fun load(ctx: Context): JSONObject? = read(ctx, STATE)
    @Synchronized fun saveItems(ctx: Context, items: JSONArray, map: JSONObject) {
        val s = read(ctx, STATE) ?: return
        s.put("items", items); s.put("map", map)
        write(ctx, STATE, s)
    }
    @Synchronized fun addDone(ctx: Context, opId: String, ok: Boolean, data: Any?, error: String?, code: String?) {
        val r = results(ctx)
        val d = JSONObject().put("opId", opId).put("ok", ok)
        if (data != null) d.put("data", data)
        if (error != null) d.put("error", error)
        if (code != null) d.put("code", code)
        (r.optJSONArray("done") ?: JSONArray().also { r.put("done", it) }).put(d)
        write(ctx, DONE, r)
    }
    @Synchronized fun addUpdate(ctx: Context, opId: String, uploadId: String, session: String) {
        val r = results(ctx)
        (r.optJSONArray("updates") ?: JSONArray().also { r.put("updates", it) })
            .put(JSONObject().put("opId", opId).put("uploadId", uploadId).put("session", session))
        write(ctx, DONE, r)
    }
    fun pending(ctx: Context): Int = load(ctx)?.optJSONArray("items")?.length() ?: 0

    /* ---------- salinan file unggahan ---------- */
    fun stageDir(ctx: Context) = File(ctx.filesDir, "outbox").apply { mkdirs() }
    fun stage(ctx: Context, ref: String, id: String): String {
        val safe = id.replace(Regex("[^A-Za-z0-9_]"), "")
        val out = File(stageDir(ctx), safe)
        ctx.contentResolver.openInputStream(Uri.parse(ref))!!.use { input -> out.outputStream().use { input.copyTo(it, 1 shl 16) } }
        return "file://" + out.absolutePath
    }
    fun unstage(ctx: Context, id: String) { File(stageDir(ctx), id.replace(Regex("[^A-Za-z0-9_]"), "")).delete() }
    fun open(ctx: Context, ref: String): InputStream =
        if (ref.startsWith("file://")) FileInputStream(File(ref.removePrefix("file://")))
        else ctx.contentResolver.openInputStream(Uri.parse(ref)) ?: throw Exception("File tidak bisa dibaca")
}
