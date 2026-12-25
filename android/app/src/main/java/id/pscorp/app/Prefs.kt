package id.pscorp.app

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.util.UUID

/** Penyimpanan aman (terenkripsi) untuk token login, token FCM, dan ID perangkat. */
object Prefs {
    @Volatile private var sp: SharedPreferences? = null

    private fun sp(ctx: Context): SharedPreferences = sp ?: synchronized(this) {
        sp ?: try {
            val key = MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
            EncryptedSharedPreferences.create(ctx, "pscorp_secure", key,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV, EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM)
        } catch (e: Exception) {
            ctx.getSharedPreferences("pscorp_fallback", Context.MODE_PRIVATE)
        }.also { sp = it }
    }

    fun deviceId(ctx: Context): String = sp(ctx).getString("device_id", null)
        ?: ("android-" + UUID.randomUUID().toString().replace("-", "")).also { sp(ctx).edit().putString("device_id", it).apply() }
    fun token(ctx: Context): String? = sp(ctx).getString("token", null)
    fun setToken(ctx: Context, t: String?) = sp(ctx).edit().apply { if (t.isNullOrEmpty()) remove("token") else putString("token", t) }.apply()
    fun queueToken(ctx: Context): String? = sp(ctx).getString("queue_token", null)
    fun setQueueToken(ctx: Context, t: String) = sp(ctx).edit().putString("queue_token", t).apply()
    fun fcm(ctx: Context): String? = sp(ctx).getString("fcm", null)
    fun setFcm(ctx: Context, t: String) = sp(ctx).edit().putString("fcm", t).apply()
}
