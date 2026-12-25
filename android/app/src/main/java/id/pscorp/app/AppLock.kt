package id.pscorp.app

import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.ActivityResultLauncher
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat

/**
 * Kunci aplikasi WAJIB dengan kunci layar bawaan HP (sidik jari / wajah / PIN / pola).
 * Muncul setiap aplikasi dibuka dan setelah lebih dari 1 menit di latar belakang, hanya bila sudah login.
 */
class AppLock(private val act: MainActivity, root: FrameLayout, private val legacy: ActivityResultLauncher<Intent>) {

    private val overlay = LinearLayout(act)
    private val msg = TextView(act)
    private val btn = Button(act)
    private var unlocked = false
    private var bgAt = 0L
    private var prompting = false
    private val prompt: BiometricPrompt

    init {
        val dp = { v: Int -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), act.resources.displayMetrics).toInt() }
        overlay.orientation = LinearLayout.VERTICAL
        overlay.gravity = Gravity.CENTER
        overlay.setBackgroundColor(Color.WHITE)
        overlay.isClickable = true
        overlay.setPadding(dp(32), dp(32), dp(32), dp(32))
        val logo = ImageView(act).apply { setImageResource(R.drawable.splash_logo_img); adjustViewBounds = true }
        overlay.addView(logo, LinearLayout.LayoutParams(dp(118), dp(142)))
        val title = TextView(act).apply {
            text = "Keuangan PSCorp terkunci"; setTextColor(Color.parseColor("#14233A")); textSize = 18f; typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER
        }
        overlay.addView(title, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(22) })
        msg.setTextColor(Color.parseColor("#5B6472")); msg.textSize = 14f; msg.gravity = Gravity.CENTER
        msg.text = "Gunakan sidik jari, wajah, atau PIN HP untuk membuka."
        overlay.addView(msg, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
        btn.text = "Buka kunci"; btn.isAllCaps = false; btn.setTextColor(Color.WHITE)
        btn.setBackgroundColor(ContextCompat.getColor(act, R.color.brand))
        btn.setOnClickListener { onButton() }
        overlay.addView(btn, LinearLayout.LayoutParams(dp(200), dp(48)).apply { topMargin = dp(24) })
        overlay.visibility = View.GONE
        root.addView(overlay, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))

        prompt = BiometricPrompt(act, ContextCompat.getMainExecutor(act), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { prompting = false; unlock() }
            override fun onAuthenticationError(code: Int, err: CharSequence) {
                prompting = false
                msg.text = "Kunci belum dibuka. Ketuk \"Buka kunci\" untuk mencoba lagi."
            }
        })
    }

    private fun needLock(): Boolean = Prefs.token(act) != null
    fun showing(): Boolean = overlay.visibility == View.VISIBLE

    private fun unlock() { unlocked = true; overlay.visibility = View.GONE }

    fun onStop() { bgAt = System.currentTimeMillis() }

    /** Dipanggil dari onResume. */
    fun check() {
        if (!needLock()) { unlocked = true; overlay.visibility = View.GONE; return }
        if (unlocked && (bgAt == 0L || System.currentTimeMillis() - bgAt < 60_000)) return
        unlocked = false
        overlay.visibility = View.VISIBLE
        overlay.bringToFront()
        overlay.post { ask() }
    }

    private fun secure(): Boolean = act.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true

    private fun onButton() { if (secure()) ask() else runCatching { act.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS)) } }

    private fun ask() {
        if (prompting || unlocked) return
        if (!secure()) {
            msg.text = "Demi keamanan data, Keuangan PSCorp wajib memakai kunci layar HP. Aktifkan PIN, pola, atau sidik jari di Pengaturan, lalu kembali ke aplikasi."
            btn.text = "Buka Pengaturan"
            return
        }
        btn.text = "Buka kunci"
        msg.text = "Gunakan sidik jari, wajah, atau PIN HP untuk membuka."
        prompting = true
        if (Build.VERSION.SDK_INT >= 28) {
            val allowed = if (Build.VERSION.SDK_INT >= 30) BIOMETRIC_STRONG or DEVICE_CREDENTIAL else BIOMETRIC_WEAK or DEVICE_CREDENTIAL
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle("Buka Keuangan PSCorp")
                .setSubtitle("Gunakan sidik jari, wajah, atau PIN HP")
                .setAllowedAuthenticators(allowed)
                .build()
            try { prompt.authenticate(info) } catch (e: Exception) { prompting = false; msg.text = "Gagal membuka kunci: " + (e.message ?: "") }
        } else {
            @Suppress("DEPRECATION")
            val i = act.getSystemService(KeyguardManager::class.java)?.createConfirmDeviceCredentialIntent("Buka Keuangan PSCorp", "Masukkan PIN / pola HP")
            if (i == null) { prompting = false; unlock(); return }
            legacy.launch(i)
        }
    }

    /** Hasil layar PIN/pola untuk Android 7–8. */
    fun onLegacyResult(ok: Boolean) {
        prompting = false
        if (ok) unlock() else msg.text = "Kunci belum dibuka. Ketuk \"Buka kunci\" untuk mencoba lagi."
    }
}
