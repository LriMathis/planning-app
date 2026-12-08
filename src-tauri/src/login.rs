//! Sign-in to my.epitech.eu from the app itself, without the Python tools.
//!
//! Same idea as `~/epiplan/epilogin.py`, with a Tauri window instead of Playwright: the window
//! loads my.epitech.eu and the site does its own Microsoft login. Once it has exchanged the
//! Microsoft token at `/api/auth/token`, it keeps the pair in `localStorage["@account"]`; a small
//! script picks it up there and navigates to a sentinel URL that never leaves the app:
//! `on_navigation` blocks it, writes the tokens to `tokens.json` and closes the window.
//!
//! The site never gets the app's IPC (the `login` window is in no capability). Microsoft's cookies
//! stay in the window's own data directory, so the next sign-in runs hidden, like
//! `epilogin.py refresh`; it only fails (and asks for the button) when Microsoft wants the user.
//!
//! Android: a Tauri window there is a whole activity with the app's IPC bridge in it, so the site
//! gets a plain Android WebView instead, opened by `LoginPlugin.kt` (no JavaScript interface at
//! all). Same script, same sentinel URL, caught by its `WebViewClient`; the tokens come back here
//! and are written by `save_tokens`. Its cookies (Microsoft's session) stay in the app's WebView
//! storage, so the hidden renewal works there too, with an invisible WebView.
//!
//! iOS: the same with a WKWebView, opened by `LoginPlugin.swift` (plugins/epilogin/ios), with no
//! script message handler, so no IPC either.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(desktop)]
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::Duration;

use planning_core::client::config_dir;
use planning_core::files::write_atomic;
use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, Url};
#[cfg(desktop)]
use tauri::{WebviewUrl, WebviewWindowBuilder, WindowEvent};

#[cfg(desktop)]
const LABEL: &str = "login";
#[cfg(desktop)]
const SITE: &str = "https://my.epitech.eu";
/// Reserved TLD (RFC 2606): even if a navigation slipped through, it could not resolve.
const SENTINEL_HOST: &str = "planning-app.invalid";
const SILENT_WAIT: Duration = Duration::from_secs(45);
const VISIBLE_WAIT: Duration = Duration::from_secs(600);
/// The error every command returns when signing in needs the user (matched in `src/lib/errors.ts`).
pub const NOT_SIGNED_IN: &str = "Not signed in to myEpitech";

/// Runs in every page of the window, before the page's own scripts. Acts on my.epitech.eu only.
const INIT_JS: &str = r#"(() => {
  if (location.origin !== "https://my.epitech.eu") return;
  // Once per window: drop the site's own tokens so that it exchanges a fresh Microsoft token,
  // like epilogin.py does. The flag survives the round trip through Microsoft.
  if (!sessionStorage.getItem("planning-app:cleared")) {
    localStorage.removeItem("@account");
    sessionStorage.setItem("planning-app:cleared", "1");
  }
  // Once per window too: the site logs in by redirect, so this page is loaded again on the way
  // back from Microsoft, and a second click would start the login over and over.
  const clicked = sessionStorage.getItem("planning-app:clicked") === "1";
  // On a slow device the first click can come before the site's Microsoft sign-in is ready and
  // do nothing: while this page stays, click again every 4 s, a few times.
  let tries = 0;
  let lastClick = 0;
  const timer = setInterval(() => {
    let account = null;
    try { account = JSON.parse(localStorage.getItem("@account") || "null"); } catch (e) {}
    if (account && account.token && account.refresh_token) {
      clearInterval(timer);
      const q = new URLSearchParams({ access: account.token, refresh: account.refresh_token });
      location.href = "https://planning-app.invalid/auth?" + q.toString();
      return;
    }
    if (!clicked && document.body) {
      // The site's "Epitech account" button (once "Epitech account · Office 365") starts the
      // Microsoft login. Clicked for the user too: the email/password form is not for students.
      const button = [...document.querySelectorAll("button")].find((b) =>
        /epitech account|compte epitech|office\s*365/i.test(b.textContent || ""));
      if (button && tries < 6 && Date.now() - lastClick > 4000) {
        tries += 1;
        lastClick = Date.now();
        sessionStorage.setItem("planning-app:clicked", "1");
        button.click();
      }
    }
  }, 250);
})();"#;

#[derive(Default)]
pub struct LoginState {
    /// Everyone waiting for the window currently open (a button press and a silent renewal may
    /// meet on the same window).
    #[cfg(desktop)]
    waiting: Mutex<Vec<Sender<Result<(), String>>>>,
    /// Android: one sign-in WebView at a time; a second caller waits for the first one.
    #[cfg(mobile)]
    busy: Mutex<()>,
    /// The last silent attempt needed the user: do not retry hidden until a sign-in succeeds,
    /// or every background call would wait 45 s for nothing.
    silent_failed: AtomicBool,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

/// The window's own browser data (Microsoft cookies), apart from the app's localStorage.
fn data_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|d| d.join("login-webview"))
}

/// Written once a sign-in succeeded: only then can the window's Microsoft session renew hidden.
fn marker(app: &AppHandle) -> Option<PathBuf> {
    data_dir(app).map(|d| d.join("signed-in"))
}

fn finish(app: &AppHandle, result: Result<(), String>) {
    let state = app.state::<LoginState>();
    if result.is_ok() {
        state.silent_failed.store(false, Ordering::SeqCst);
        if let Some(m) = marker(app) {
            if let Some(dir) = m.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let _ = std::fs::write(m, b"");
        }
    }
    #[cfg(desktop)]
    for tx in lock(&state.waiting).drain(..) {
        let _ = tx.send(result.clone());
    }
}

/// What the sentinel URL carries, written as the Python tools expect it.
fn save_tokens(url: &Url) -> Result<(), String> {
    let get = |k: &str| url.query_pairs().find(|(name, _)| name == k).map(|(_, v)| v.into_owned());
    let (Some(access), Some(refresh)) = (get("access"), get("refresh")) else {
        return Err("Connexion incomplète : jetons absents.".into());
    };
    if access.is_empty() || refresh.is_empty() {
        return Err("Connexion incomplète : jetons vides.".into());
    }
    let text = json!({ "access_token": access, "refresh_token": refresh }).to_string();
    write_atomic(&config_dir().join("tokens.json"), text.as_bytes(), true)
}

#[cfg(desktop)]
/// Opens the sign-in window (or reuses the one already open) and returns a channel that gets
/// the outcome.
fn open(app: &AppHandle, visible: bool) -> Result<std::sync::mpsc::Receiver<Result<(), String>>, String> {
    let (tx, rx) = channel();
    lock(&app.state::<LoginState>().waiting).push(tx);
    if let Some(w) = app.get_webview_window(LABEL) {
        if visible {
            let _ = w.show();
            let _ = w.set_focus();
        }
        return Ok(rx);
    }
    let site: Url = SITE.parse().map_err(|e| format!("{e}"))?;
    let on_nav_app = app.clone();
    let mut builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(site))
        .title("Connexion myEpitech")
        .inner_size(900.0, 720.0)
        .center()
        .visible(visible)
        .initialization_script(INIT_JS)
        .on_navigation(move |url| {
            if url.host_str() != Some(SENTINEL_HOST) {
                return true;
            }
            let result = save_tokens(url);
            finish(&on_nav_app, result);
            if let Some(w) = on_nav_app.get_webview_window(LABEL) {
                let _ = w.close();
            }
            false
        });
    if let Some(dir) = data_dir(app) {
        builder = builder.data_directory(dir);
    }
    let window = builder.build().map_err(|e| format!("Fenêtre de connexion : {e}"))?;
    let closed_app = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            // No-op when the sentinel already answered everyone.
            finish(&closed_app, Err("Connexion annulée.".into()));
        }
    });
    Ok(rx)
}

#[cfg(desktop)]
fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
}

#[cfg(desktop)]
/// Waits for the window's outcome.
fn wait(rx: std::sync::mpsc::Receiver<Result<(), String>>, timeout: Duration) -> Result<(), String> {
    match rx.recv_timeout(timeout) {
        Ok(result) => result,
        Err(RecvTimeoutError::Timeout) => Err("Connexion trop longue, abandonnée.".into()),
        Err(RecvTimeoutError::Disconnected) => Err("Connexion interrompue.".into()),
    }
}

/// The client's relogin hook: a hidden sign-in with the cookies kept from the last one.
/// Runs on a blocking thread (never the main one), so waiting here does not freeze the UI.
pub fn silent(app: &AppHandle, reason: &str) -> Result<(), String> {
    let state = app.state::<LoginState>();
    let never_signed_in = marker(app).is_none_or(|m| !m.exists());
    if never_signed_in || state.silent_failed.load(Ordering::SeqCst) {
        give_up(app);
        return Err(NOT_SIGNED_IN.into());
    }
    #[cfg(mobile)]
    let result = mobile::sign_in(app, false, SILENT_WAIT);
    #[cfg(desktop)]
    let result = {
        let rx = open(app, false)?;
        let result = wait(rx, SILENT_WAIT);
        if result.is_err() {
            // Unless the user has opened it meanwhile (button pressed): then it is theirs.
            if let Some(w) = app.get_webview_window(LABEL) {
                if !w.is_visible().unwrap_or(false) {
                    let _ = w.close();
                }
            }
        }
        result
    };
    result.map_err(|e| {
        give_up(app);
        format!("{NOT_SIGNED_IN} ({reason}; {e})")
    })
}

/// Hidden sign-in is not possible: stop trying until the user signs in, and tell the UI once.
fn give_up(app: &AppHandle) {
    if !app.state::<LoginState>().silent_failed.swap(true, Ordering::SeqCst) {
        let _ = app.emit("signed-out", ());
    }
}

/// The "Se connecter à myEpitech" button: a visible window, as long as the user needs.
#[tauri::command]
pub async fn login(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(mobile)]
        let result = mobile::sign_in(&handle, true, VISIBLE_WAIT);
        #[cfg(desktop)]
        let result = {
            let rx = open(&handle, true)?;
            let result = wait(rx, VISIBLE_WAIT);
            if result.is_err() {
                close(&handle);
            }
            result
        };
        result
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Some(c) = lock(&app.state::<crate::Shared>()).as_ref() {
        c.reload();
    }
    let _ = app.emit("signed-in", ());
    Ok(())
}

/// Forgets the tokens and Microsoft's cookies: the next sign-in asks for the account again.
#[tauri::command]
pub async fn logout(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    close(&app);
    // Microsoft's and my.epitech.eu's cookies and storage, in the app's WebView profile.
    #[cfg(mobile)]
    mobile::forget(&app)?;
    let client = lock(&app.state::<crate::Shared>()).clone();
    if let Some(c) = client {
        c.sign_out()?;
    } else {
        write_atomic(&config_dir().join("tokens.json"), b"{}", true)?;
    }
    if let Some(dir) = data_dir(&app) {
        // The window may still be releasing its files: a second try covers it.
        if std::fs::remove_dir_all(&dir).is_err() {
            std::thread::sleep(Duration::from_millis(300));
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
    app.state::<LoginState>().silent_failed.store(false, Ordering::SeqCst);
    let _ = app.emit("signed-out", ());
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    signed_in: bool,
}

/// Whether there are tokens at all (no network: an expired session shows on the first call).
#[tauri::command]
pub fn auth_status() -> AuthStatus {
    let text = std::fs::read_to_string(config_dir().join("tokens.json")).unwrap_or_default();
    let v: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
    let has = |k: &str| v.get(k).and_then(|t| t.as_str()).is_some_and(|t| !t.is_empty());
    AuthStatus { signed_in: has("access_token") || has("refresh_token") }
}

/// Android: the sign-in WebView of `LoginPlugin.kt` (in the app's own Android project).
/// iOS: the WKWebView of `LoginPlugin.swift` (the `tauri-plugin-epilogin` crate, plugins/epilogin).
/// Both take the same calls and answer the same way.
#[cfg(mobile)]
mod mobile {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    use serde::{Deserialize, Serialize};
    use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
    use tauri::{AppHandle, Manager, Url, Wry};

    use super::{finish, lock, save_tokens, LoginState, INIT_JS, SENTINEL_HOST};

    /// Kotlin package of `LoginPlugin` (the app's namespace, see gen/android/app/build.gradle.kts).
    #[cfg(target_os = "android")]
    const PACKAGE: &str = "io.github.luckythecookie.epiplan";

    pub struct Plugin(PluginHandle<Wry>);

    /// Sign-ins that succeeded: a hidden renewal that waited behind one of them has nothing to do.
    static SIGNED_IN: AtomicU64 = AtomicU64::new(0);

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct SignInArgs<'a> {
        visible: bool,
        script: &'a str,
        sentinel_host: &'a str,
        timeout_ms: u64,
    }

    #[derive(Deserialize)]
    struct SignInDone {
        url: String,
    }

    pub fn init() -> TauriPlugin<Wry> {
        Builder::new("epilogin")
            .setup(|app, api| {
                #[cfg(target_os = "android")]
                let handle = api.register_android_plugin(PACKAGE, "LoginPlugin")?;
                #[cfg(target_os = "ios")]
                let handle = tauri_plugin_epilogin::register(&api)?;
                app.manage(Plugin(handle));
                Ok(())
            })
            .build()
    }

    fn plugin(app: &AppHandle) -> Result<PluginHandle<Wry>, String> {
        app.try_state::<Plugin>().map(|p| p.0.clone()).ok_or_else(|| "Connexion indisponible.".into())
    }

    fn message(e: tauri::plugin::mobile::PluginInvokeError) -> String {
        match e {
            tauri::plugin::mobile::PluginInvokeError::InvokeRejected(r) => {
                r.message.unwrap_or_else(|| "Connexion interrompue.".into())
            }
            other => other.to_string(),
        }
    }

    /// Opens the WebView (`visible`) or runs it unseen, and waits for the sentinel URL.
    /// Blocks: only from a blocking thread (the plugin answers on Android's main thread).
    pub fn sign_in(app: &AppHandle, visible: bool, timeout: Duration) -> Result<(), String> {
        let state = app.state::<LoginState>();
        let before = SIGNED_IN.load(Ordering::SeqCst);
        let _one_at_a_time = lock(&state.busy);
        if !visible && SIGNED_IN.load(Ordering::SeqCst) != before {
            return Ok(());
        }
        let args = SignInArgs { visible, script: INIT_JS, sentinel_host: SENTINEL_HOST, timeout_ms: timeout.as_millis() as u64 };
        let result = plugin(app)?
            .run_mobile_plugin::<SignInDone>("signIn", args)
            .map_err(message)
            .and_then(|done| {
                let url: Url = done.url.parse().map_err(|_| "Connexion incomplète : adresse illisible.".to_string())?;
                if url.host_str() != Some(SENTINEL_HOST) {
                    return Err("Connexion incomplète : adresse inattendue.".into());
                }
                save_tokens(&url)
            });
        if result.is_ok() {
            SIGNED_IN.fetch_add(1, Ordering::SeqCst);
        }
        finish(app, result.clone());
        result
    }

    /// Drops the WebView cookies and site storage (Microsoft's session included).
    pub fn forget(app: &AppHandle) -> Result<(), String> {
        plugin(app)?.run_mobile_plugin::<serde_json::Value>("signOut", ()).map(|_| ()).map_err(message)
    }
}

#[cfg(mobile)]
pub use mobile::init;
