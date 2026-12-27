package pl.mavinci.ekran

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * Ekran Mavinci (u564): pełnoekranowy WebView ze stroną `/ekran` (parowanie kodem, tablica na żywo, weekly, zegar).
 * Ekran nie gaśnie; przy braku sieci strona ładuje się ponownie co 10 s. Pilot: OK/Wstecz — odświeżenie strony.
 * Parowanie i sekret ekranu trzyma sama strona (pamięć WebView), więc po restarcie telewizora ekran pamięta parowanie.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private val handler = Handler(Looper.getMainLooper())
    private val retry = Runnable { web.loadUrl(BuildConfig.SCREEN_URL) }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        web = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.loadWithOverviewMode = true
            settings.useWideViewPort = true
            settings.userAgentString = settings.userAgentString + " MavinciScreen/1.0"
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (request.isForMainFrame) {
                        handler.removeCallbacks(retry)
                        handler.postDelayed(retry, 10_000)
                    }
                }
            }
        }
        setContentView(web)
        hideSystemUi()
        web.loadUrl(BuildConfig.SCREEN_URL)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemUi()
    }

    @Suppress("DEPRECATION")
    private fun hideSystemUi() {
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_STABLE)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER) {
            web.reload()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    @Deprecated("Wstecz na pilocie — odświeżenie zamiast wyjścia; wyjście przyciskiem Home.")
    override fun onBackPressed() {
        web.reload()
    }

    override fun onDestroy() {
        handler.removeCallbacks(retry)
        web.destroy()
        super.onDestroy()
    }
}
