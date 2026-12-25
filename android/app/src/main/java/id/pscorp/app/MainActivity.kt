package id.pscorp.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.GeolocationPermissions
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.app.Activity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.webkit.WebViewAssetLoader
import com.google.firebase.messaging.FirebaseMessaging
import java.lang.ref.WeakReference

/**
 * PSCorp Android: UI (HTML/CSS/JS) dimuat LOKAL dari APK atau dari salinan OTA terbaru,
 * lewat https://appassets.androidplatform.net agar fetch ke GAS berjalan normal.
 * GAS hanya dipanggil sebagai API JSON oleh UI.
 */
class MainActivity : AppCompatActivity() {

    lateinit var web: WebView
    lateinit var bridge: Bridge
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private lateinit var loader: WebViewAssetLoader
    @Volatile private var webShown = false
    /* pembaruan tampilan tanpa keluar aplikasi */
    @Volatile private var uiPending = false
    private var resumed = false
    private var lastOta = 0L
    private val otaHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val otaTick = object : Runnable { override fun run() { checkOta(); otaHandler.postDelayed(this, OTA_EVERY) } }

    val pickDocs = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res -> bridge.onPicked(res.resultCode, res.data) }
    private val pickForInput = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res.resultCode, res.data))
        fileCallback = null
    }
    private val askNotif = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }
    /** Izin lokasi untuk isian "Pakai lokasi saya" (diminta hanya saat tombol itu ditekan). */
    private var geoPending: Pair<String, GeolocationPermissions.Callback>? = null
    private val askGeo = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        val ok = res.values.any { it }
        geoPending?.let { (origin, cb) -> cb.invoke(origin, ok, false) }
        geoPending = null
    }
    private val legacyLock = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res -> lock.onLegacyResult(res.resultCode == Activity.RESULT_OK) }
    lateinit var lock: AppLock

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        // Splash native (putih + logo) ditahan sampai halaman web tergambar pertama kali,
        // lalu bumper web melanjutkan dari bingkai yang sama → tanpa kedip putih.
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        splash.setKeepOnScreenCondition { !webShown }
        android.os.Handler(mainLooper).postDelayed({ webShown = true }, 4000)
        instance = WeakReference(this)
        Push.createChannel(this)
        web = WebView(this)
        web.setBackgroundColor(Color.WHITE)
        web.overScrollMode = View.OVER_SCROLL_NEVER   // tarik-untuk-menyegarkan ditangani UI
        val root = FrameLayout(this)
        root.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        setContentView(root)
        lock = AppLock(this, root, legacyLock)
        navBarStyle()

        loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/ota/", WebViewAssetLoader.InternalStoragePathHandler(this, Ota.root(this)))
            .build()

        with(web.settings) {
            // kunci zoom (cubit/tombol) & ukuran teks tetap seperti rancangan
            setSupportZoom(false); builtInZoomControls = false; displayZoomControls = false; textZoom = 100
            javaScriptEnabled = true
            setGeolocationEnabled(true)
            domStorageEnabled = true
            databaseEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            allowContentAccess = false
            userAgentString = "$userAgentString KeuanganPSCorpAndroid/${BuildConfig.VERSION_NAME}"
        }
        bridge = Bridge(this)
        web.addJavascriptInterface(bridge, "PSAndroid")

        web.webViewClient = object : WebViewClient() {
            override fun onPageCommitVisible(view: WebView, url: String) { webShown = true }
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? = loader.shouldInterceptRequest(req.url)
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                if (req.url.host == "appassets.androidplatform.net") return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, req.url)) }
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                val fine = ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                val coarse = ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                if (fine || coarse) { callback.invoke(origin, true, false); return }
                geoPending = origin to callback
                askGeo.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
            }
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                return try { pickForInput.launch(params.createIntent()); true } catch (e: Exception) { fileCallback = null; false }
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (lock.showing()) { moveTaskToBack(true); return }
                // tutup dialog/dropdown → mundur halaman → konfirmasi keluar di halaman awal (ditangani UI)
                web.evaluateJavascript("(window.__psBack&&window.__psBack())||'none'") { r ->
                    if (r == null || r.contains("none")) { if (web.canGoBack()) web.goBack() else finish() }
                }
            }
        })

        FirebaseMessaging.getInstance().token.addOnCompleteListener { t ->
            if (t.isSuccessful && !t.result.isNullOrBlank()) { Prefs.setFcm(this, t.result); bridge.emit("fcm", "\"token\":" + org.json.JSONObject.quote(t.result)) }
        }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askNotif.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        val go = intent?.getStringExtra("go")
        web.loadUrl(Ota.entryUrl(this) + (if (!go.isNullOrBlank()) "#/$go" else ""))
        checkOta()
    }

    /** Cek tampilan baru di belakang layar. Sedang dipakai → web menawarkan "Muat ulang"; di latar belakang → dimuat ulang saat dibuka lagi. */
    private fun checkOta() {
        lastOta = System.currentTimeMillis()
        Ota.checkInBackground(this) {
            runOnUiThread {
                uiPending = !(resumed && ::bridge.isInitialized)
                if (!uiPending) bridge.emit("uiUpdate", "")
            }
        }
    }

    /** Muat ulang tampilan dari versi terpasang terbaru, tetap di halaman yang sama. Data tidak terhapus. */
    fun reloadUi() {
        uiPending = false
        val frag = web.url?.substringAfter('#', "").orEmpty()
        web.clearCache(true)
        web.loadUrl(Ota.entryUrl(this) + (if (frag.isNotEmpty()) "#$frag" else ""))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val go = intent.getStringExtra("go")
        if (!go.isNullOrBlank()) bridge.emit("go", "\"link\":" + org.json.JSONObject.quote(go))
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        if (uiPending && ::web.isInitialized) reloadUi()
        else if (System.currentTimeMillis() - lastOta > OTA_EVERY) checkOta()
        otaHandler.removeCallbacks(otaTick); otaHandler.postDelayed(otaTick, OTA_EVERY)
        if (::bridge.isInitialized) bridge.emit("resume", "")
        if (::lock.isInitialized) lock.check()
        navBarStyle()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus) navBarStyle() }

    /** Tombol navigasi bawaan HP tetap tampil (seperti Shopee/Tokopedia); menu aplikasi berada di atasnya.
     *  Latar bar dibuat putih dengan tombol gelap agar menyatu dengan menu bawah aplikasi. */
    private fun navBarStyle() {
        val c = WindowCompat.getInsetsController(window, window.decorView)
        c.show(WindowInsetsCompat.Type.navigationBars())
        window.navigationBarColor = Color.WHITE
        c.isAppearanceLightNavigationBars = true
    }

    /** Aplikasi terlihat: hentikan pengirim latar belakang, JS mengambil hasilnya lalu melanjutkan sendiri. */
    override fun onStart() {
        super.onStart()
        OutboxWorker.cancel(this)
        if (::bridge.isInitialized) bridge.emit("fg", "")
    }

    /** Aplikasi ke latar belakang: antrean yang tersisa dikirim oleh WorkManager begitu ada sinyal. */
    override fun onStop() {
        super.onStop()
        if (::bridge.isInitialized) bridge.emit("bg", "")
        if (::lock.isInitialized) lock.onStop()
        OutboxWorker.schedule(this)
    }

    override fun onPause() { super.onPause(); resumed = false; otaHandler.removeCallbacks(otaTick) }

    override fun onDestroy() { super.onDestroy(); instance = null }

    companion object {
        /** Interval cek tampilan baru saat aplikasi dipakai (30 menit). */
        const val OTA_EVERY = 30 * 60 * 1000L
        var instance: WeakReference<MainActivity>? = null
        fun current(): MainActivity? = instance?.get()
    }
}
