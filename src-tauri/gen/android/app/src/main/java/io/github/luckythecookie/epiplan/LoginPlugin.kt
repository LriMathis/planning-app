package io.github.luckythecookie.epiplan

// Sign-in to my.epitech.eu on Android (called from src-tauri/src/login.rs).
//
// The site loads in a plain android.webkit.WebView made here, never in the app's Tauri WebView:
// no JavaScript interface is added to it, so my.epitech.eu has no way to reach the app's IPC.
// The script given by Rust waits for the site's tokens and navigates to a sentinel URL on a
// reserved host; the WebViewClient stops that navigation and hands the URL back to Rust, which
// writes tokens.json. Nothing here logs the URL or the tokens.

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

private const val SITE = "https://my.epitech.eu"

@TauriPlugin
class LoginPlugin(private val activity: Activity) : Plugin(activity) {
    private val main = Handler(Looper.getMainLooper())
    private var session: Session? = null

    /** One sign-in: its WebView, where it is shown, and the call waiting for it. */
    private inner class Session(val invoke: Invoke, val webView: WebView) {
        var dialog: Dialog? = null
        var done = false
        val timeout = Runnable { end(null, "Connexion trop longue, abandonnée.") }

        fun end(url: String?, error: String?) {
            if (done) return
            done = true
            main.removeCallbacks(timeout)
            session = null
            if (url != null) {
                invoke.resolve(JSObject().put("url", url))
            } else {
                invoke.reject(error ?: "Connexion interrompue.")
            }
            dialog?.setOnDismissListener(null)
            dialog?.dismiss()
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.stopLoading()
            webView.destroy()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Command
    fun signIn(invoke: Invoke) {
        val args = invoke.getArgs()
        val visible = args.getBoolean("visible", false)
        val script = args.getString("script", "") ?: ""
        val sentinelHost = args.getString("sentinelHost", "") ?: ""
        val timeoutMs = args.optLong("timeoutMs", 600_000L)
        if (script.isEmpty() || sentinelHost.isEmpty()) {
            invoke.reject("Connexion : paramètres manquants.")
            return
        }
        // A new sign-in replaces one still running (Rust lets only one through at a time).
        session?.end(null, "Connexion remplacée.")

        // Like epilogin.py: drop the site's stored tokens so it exchanges a fresh Microsoft token.
        WebStorage.getInstance().deleteOrigin(SITE)

        val webView = WebView(activity)
        val s = Session(invoke, webView)
        session = s
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.javaScriptCanOpenWindowsAutomatically = false
        webView.settings.setSupportMultipleWindows(false)
        webView.setBackgroundColor(Color.BLACK)
        CookieManager.getInstance().setAcceptCookie(true)

        val documentStart = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        if (documentStart) {
            WebViewCompat.addDocumentStartJavaScript(webView, script, setOf(SITE))
        }
        // Without document-start scripts (old WebView), inject after each page of the site starts.
        val guarded = "if (!window.__epiplanLogin) { window.__epiplanLogin = true; $script }"

        webView.webViewClient = object : WebViewClient() {
            fun sentinel(url: String?): Boolean {
                if (url == null) return false
                val host = android.net.Uri.parse(url).host ?: return false
                if (host != sentinelHost) return false
                s.end(url, null)
                return true
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                return sentinel(request.url.toString())
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                if (sentinel(url)) return
                super.onPageStarted(view, url, favicon)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                if (!documentStart && !s.done && url != null && url.startsWith("$SITE/")) {
                    view.evaluateJavascript(guarded, null)
                }
            }
        }

        if (visible) {
            showDialog(s)
        } else {
            // Unseen renewal: the WebView stays in the layout (a detached one may not run its
            // timers) but takes one pixel and draws nothing.
            val root = activity.window.decorView as ViewGroup
            webView.alpha = 0f
            webView.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            root.addView(webView, FrameLayout.LayoutParams(1, 1))
        }
        main.postDelayed(s.timeout, timeoutMs)
        webView.loadUrl(SITE)
    }

    private fun showDialog(s: Session) {
        val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        val bar = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.BLACK)
            val pad = dp(12)
            setPadding(dp(16), pad, dp(4), pad)
        }
        val title = TextView(activity).apply {
            text = "Connexion myEpitech"
            setTextColor(Color.WHITE)
            textSize = 17f
        }
        val close = TextView(activity).apply {
            text = "Annuler"
            setTextColor(Color.parseColor("#7fb4ff"))
            textSize = 15f
            gravity = Gravity.CENTER
            minHeight = dp(44)
            minWidth = dp(64)
            setPadding(dp(12), 0, dp(12), 0)
            isClickable = true
            contentDescription = "Annuler la connexion"
            setOnClickListener { s.end(null, "Connexion annulée.") }
        }
        bar.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(close)

        val column = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
        }
        column.addView(bar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        column.addView(s.webView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        // Keep the bar and the page clear of the status bar, the navigation bar and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(column) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        dialog.setContentView(column)
        dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        dialog.setOnKeyListener { _, keyCode, event ->
            // Back goes back in the page first, then cancels.
            if (keyCode == android.view.KeyEvent.KEYCODE_BACK && event.action == android.view.KeyEvent.ACTION_UP) {
                if (s.webView.canGoBack()) s.webView.goBack() else s.end(null, "Connexion annulée.")
                true
            } else {
                keyCode == android.view.KeyEvent.KEYCODE_BACK
            }
        }
        dialog.setOnDismissListener { s.end(null, "Connexion annulée.") }
        s.dialog = dialog
        dialog.show()
    }

    /** "Se déconnecter": forgets the Microsoft session and the site's storage. */
    @Command
    fun signOut(invoke: Invoke) {
        session?.end(null, "Connexion annulée.")
        val storage = WebStorage.getInstance()
        storage.deleteOrigin(SITE)
        storage.deleteOrigin("https://login.microsoftonline.com")
        storage.deleteOrigin("https://login.live.com")
        CookieManager.getInstance().removeAllCookies { CookieManager.getInstance().flush() }
        invoke.resolve()
    }

    private fun dp(v: Int): Int = (v * activity.resources.displayMetrics.density).toInt()
}
