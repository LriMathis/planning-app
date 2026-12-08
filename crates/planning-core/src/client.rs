//! HTTP client for my.epitech.eu: Bearer auth, refresh on 401, SSO fallback.
//! Same behaviour and token file as the Python client (`~/epiplan/client.py`).
//!
//! Shared by several threads (`&self` everywhere): the tokens, the profile and the cache sit behind
//! short locks that are never held during a request, so independent calls run side by side.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, MutexGuard, RwLock};
use std::time::{Duration, Instant};

use reqwest::blocking::Client as Http;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::files::write_atomic;

const BASE: &str = "https://my.epitech.eu/api";

/// How long a cached read stays valid. The watcher, the proposals and the pages often ask for the
/// same `/events` window within a few seconds of each other; a write or a manual refresh clears it.
const CACHE_TTL: Duration = Duration::from_secs(30);

/// Set once at startup where there is no `~/.config` (Android: the app's own data folder).
static CONFIG_DIR: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// Puts every file of `config_dir` in `dir` instead. Only the first call counts.
pub fn set_config_dir(dir: PathBuf) {
    let _ = CONFIG_DIR.set(dir);
}

/// `~/.config/epiplan`, shared with the Python tools, unless `set_config_dir` chose another folder.
pub fn config_dir() -> PathBuf {
    if let Some(dir) = CONFIG_DIR.get() {
        return dir.clone();
    }
    dirs::home_dir()
        .expect("no home directory")
        .join(".config")
        .join("epiplan")
}

#[derive(Debug)]
pub enum ApiError {
    Status(u16, String),
    Transport(String),
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ApiError::Status(code, body) => write!(f, "HTTP {code}: {body}"),
            ApiError::Transport(msg) => write!(f, "{msg}"),
        }
    }
}

#[derive(Serialize, Deserialize, Default)]
struct Tokens {
    access_token: Option<String>,
    refresh_token: Option<String>,
}

/// Test double of my.epitech.eu: gets (method, path, query, body, bearer token) and answers like the API would.
#[cfg(test)]
pub(crate) type FakeApi =
    Box<dyn Fn(&Method, &str, &[(&str, String)], Option<&Value>, Option<&str>) -> Result<Value, ApiError> + Send + Sync>;

/// Signs in again and rewrites `tokens.json`; gets the reason the tokens were needed.
pub type ReloginHook = Box<dyn Fn(&str) -> Result<(), String> + Send + Sync>;

/// How to get fresh tokens once `/auth/refresh` no longer works (or there are none).
enum Relogin {
    /// The Python SSO script (`epilogin.py refresh`), which rewrites `tokens.json`.
    Script(PathBuf),
    /// A caller-provided login (the desktop app's own sign-in window), which also rewrites
    /// `tokens.json`. Gets the reason the tokens were needed.
    Hook(ReloginHook),
}

/// Locks even after a panic in another thread: the data behind it stays valid.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub struct Client {
    http: Http,
    tokens: RwLock<Tokens>,
    /// Held while the tokens are renewed: one renewal for many requests that got a 401 together.
    renewing: Mutex<()>,
    profile: Mutex<Option<Value>>,
    relogin: Relogin,
    /// `tokens.json`, shared with the Python tools (a temporary file in tests).
    tokens_file: PathBuf,
    cache: Mutex<HashMap<String, (Instant, Value)>>,
    #[cfg(test)]
    fake: Option<FakeApi>,
}

impl Client {
    /// Loads the tokens; if there are none, runs the SSO login once.
    pub fn new(sso_script: PathBuf) -> Result<Self, String> {
        let client = Self::build(Relogin::Script(sso_script))?;
        if !client.has_tokens() {
            client.sso_login("no tokens")?;
        }
        Ok(client)
    }

    /// A client that signs in through `hook` instead of the Python script. Never fails for lack of
    /// tokens: the first call that needs them runs the hook.
    pub fn with_relogin(hook: ReloginHook) -> Result<Self, String> {
        Self::build(Relogin::Hook(hook))
    }

    fn build(relogin: Relogin) -> Result<Self, String> {
        let http = Http::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| e.to_string())?;
        let client = Client {
            http,
            tokens: RwLock::default(),
            renewing: Mutex::new(()),
            profile: Mutex::new(None),
            relogin,
            tokens_file: config_dir().join("tokens.json"),
            cache: Mutex::default(),
            #[cfg(test)]
            fake: None,
        };
        client.load();
        Ok(client)
    }

    /// Whether there is anything to authenticate with (no network involved).
    pub fn has_tokens(&self) -> bool {
        self.load();
        let t = self.tokens();
        t.access_token.is_some() || t.refresh_token.is_some()
    }

    /// Forgets the tokens (in memory and in `tokens.json`), the profile and the cached reads.
    pub fn sign_out(&self) -> Result<(), String> {
        let _renewing = lock(&self.renewing);
        self.set_tokens(Tokens::default());
        *lock(&self.profile) = None;
        self.clear_cache();
        self.save()
    }

    /// Tokens were written by someone else (a sign-in): use them, and forget what the old
    /// session cached.
    pub fn reload(&self) {
        self.load();
        *lock(&self.profile) = None;
        self.clear_cache();
    }

    /// A client that never touches the network nor `~/.config`: every call goes to `api`, and the
    /// tokens are saved to a temporary file removed with the client.
    #[cfg(test)]
    pub(crate) fn fake(api: FakeApi) -> Self {
        use std::sync::atomic::{AtomicU32, Ordering};
        static N: AtomicU32 = AtomicU32::new(0);
        let n = N.fetch_add(1, Ordering::Relaxed);
        Client {
            http: Http::new(),
            tokens: RwLock::new(Tokens {
                access_token: Some("test-token".into()),
                refresh_token: Some("test-refresh".into()),
            }),
            renewing: Mutex::new(()),
            profile: Mutex::new(None),
            relogin: Relogin::Script(PathBuf::new()),
            tokens_file: std::env::temp_dir().join(format!("planning-test-tokens-{}-{n}.json", std::process::id())),
            cache: Mutex::default(),
            fake: Some(api),
        }
    }

    /// A copy of the current tokens (the lock is released at once).
    fn tokens(&self) -> Tokens {
        let t = self.tokens.read().unwrap_or_else(|p| p.into_inner());
        Tokens { access_token: t.access_token.clone(), refresh_token: t.refresh_token.clone() }
    }

    fn set_tokens(&self, t: Tokens) {
        *self.tokens.write().unwrap_or_else(|p| p.into_inner()) = t;
    }

    fn load(&self) {
        if let Ok(text) = fs::read_to_string(&self.tokens_file) {
            if let Ok(t) = serde_json::from_str::<Tokens>(&text) {
                self.set_tokens(t);
            }
        }
    }

    fn save(&self) -> Result<(), String> {
        let path = &self.tokens_file;
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let text = serde_json::to_string(&self.tokens()).map_err(|e| e.to_string())?;
        // Atomic: the Python tools may read or rewrite it at the same moment.
        write_atomic(path, text.as_bytes(), true)
    }

    fn raw(
        &self,
        method: Method,
        path: &str,
        query: &[(&str, String)],
        body: Option<&Value>,
        token: Option<&str>,
    ) -> Result<Value, ApiError> {
        #[cfg(test)]
        if let Some(api) = &self.fake {
            return api(&method, path, query, body, token);
        }
        let mut req = self
            .http
            .request(method, format!("{BASE}{path}"))
            .header("Accept", "application/json")
            .query(query);
        if let Some(token) = token {
            req = req.bearer_auth(token);
        }
        if let Some(body) = body {
            req = req.json(body);
        }
        let resp = req.send().map_err(|e| ApiError::Transport(e.to_string()))?;
        let status = resp.status();
        let text = resp.text().map_err(|e| ApiError::Transport(e.to_string()))?;
        if !status.is_success() {
            let body: String = text.chars().take(500).collect();
            return Err(ApiError::Status(status.as_u16(), body));
        }
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text).map_err(|e| ApiError::Transport(e.to_string()))
    }

    /// Authenticated call. On 401: renew the token once and retry.
    ///
    /// When several requests get a 401 together, the first one renews the token and the others
    /// wait for it, then retry with the new token instead of renewing again.
    pub fn call(
        &self,
        method: Method,
        path: &str,
        query: &[(&str, String)],
        body: Option<&Value>,
    ) -> Result<Value, ApiError> {
        let mut sent = self.tokens().access_token;
        if sent.is_none() {
            // Nothing to send: sign in first rather than collect a certain 401.
            {
                let _renewing = lock(&self.renewing);
                if self.tokens().access_token.is_none() {
                    self.refresh_tokens()?;
                }
            }
            sent = self.tokens().access_token;
        }
        match self.raw(method.clone(), path, query, body, sent.as_deref()) {
            Err(ApiError::Status(401, _)) => {
                {
                    let _renewing = lock(&self.renewing);
                    if self.tokens().access_token == sent {
                        self.refresh_tokens()?;
                    }
                }
                let token = self.tokens().access_token;
                self.raw(method, path, query, body, token.as_deref())
            }
            other => other,
        }
    }

    pub fn get(&self, path: &str, query: &[(&str, String)]) -> Result<Value, ApiError> {
        self.call(Method::GET, path, query, None)
    }

    /// GET served from a short cache (`CACHE_TTL`). Only for reads where a few seconds of staleness
    /// is fine: never use it for the checks made before a write.
    pub fn get_cached(&self, path: &str, query: &[(&str, String)]) -> Result<Value, ApiError> {
        let key = format!("{path}?{query:?}");
        if let Some((at, v)) = lock(&self.cache).get(&key) {
            if at.elapsed() < CACHE_TTL {
                return Ok(v.clone());
            }
        }
        let v = self.get(path, query)?; // cache unlocked during the request
        let mut cache = lock(&self.cache);
        cache.retain(|_, (at, _)| at.elapsed() < CACHE_TTL);
        cache.insert(key, (Instant::now(), v.clone()));
        Ok(v)
    }

    /// Forgets every cached read (after a write, or when the user asks for a refresh).
    pub fn clear_cache(&self) {
        lock(&self.cache).clear();
    }

    fn refresh_tokens(&self) -> Result<(), ApiError> {
        // Another process may have refreshed already.
        self.load();
        let refresh = match self.tokens().refresh_token {
            Some(r) => r,
            None => {
                return self
                    .sso_login("no refresh token")
                    .map_err(ApiError::Transport)
            }
        };
        match self.raw(
            Method::POST,
            "/auth/refresh",
            &[],
            Some(&json!({ "refresh_token": refresh })),
            None,
        ) {
            Ok(t) => {
                self.set_tokens(Tokens {
                    access_token: t["access_token"].as_str().map(str::to_owned),
                    refresh_token: t["refresh_token"].as_str().map(str::to_owned),
                });
                self.save().map_err(ApiError::Transport)
            }
            Err(e) => self.sso_login(&e.to_string()).map_err(ApiError::Transport),
        }
    }

    /// Refresh is dead: sign in again (the app's hook, or epilogin.py), which rewrites tokens.json.
    fn sso_login(&self, reason: &str) -> Result<(), String> {
        let script = match &self.relogin {
            Relogin::Hook(hook) => {
                hook(reason)?;
                self.load();
                return Ok(());
            }
            Relogin::Script(script) => script,
        };
        let python = python_for(script);
        let out = Command::new(python)
            .arg(script)
            .arg("refresh")
            .output()
            .map_err(|e| format!("SSO fallback could not start: {e}"))?;
        if !out.status.success() {
            let msg = String::from_utf8_lossy(&out.stdout).to_string()
                + &String::from_utf8_lossy(&out.stderr);
            let msg: String = msg.trim().chars().take(300).collect();
            return Err(format!("Login failed ({reason}); SSO fallback: {msg}"));
        }
        self.load();
        Ok(())
    }

    /// The bearer token this app currently uses against my.epitech.eu, if signed in. Meant only to
    /// let a server the user runs themselves (their own Teams relay) check with my.epitech.eu's own
    /// `/auth/verify` that the caller is a signed-in Epitech student, before handing out anything.
    pub fn access_token(&self) -> Option<String> {
        self.tokens().access_token
    }

    /// Who am I (cached): login, cursus, semester, school year...
    pub fn profile(&self) -> Result<Value, String> {
        if let Some(p) = lock(&self.profile).as_ref() {
            return Ok(p.clone());
        }
        // Two first calls at once may both ask: harmless, the answer is the same.
        let p = self.get("/auth/verify", &[]).map_err(|e| e.to_string())?;
        *lock(&self.profile) = Some(p.clone());
        Ok(p)
    }
}

#[cfg(test)]
impl Drop for Client {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.tokens_file);
    }
}

/// The SSO fallback script shipped with the Python tools (`~/epiplan/epilogin.py`).
pub fn default_sso_script() -> PathBuf {
    dirs::home_dir()
        .expect("no home directory")
        .join("epiplan")
        .join("epilogin.py")
}

/// Python of the script's virtualenv if there is one, else the system interpreter.
/// Layout and names differ on Windows (`.venv\Scripts\python.exe`, `python`).
fn python_for(script: &Path) -> PathBuf {
    let venv = if cfg!(windows) { ".venv/Scripts/python.exe" } else { ".venv/bin/python" };
    match script.parent().map(|d| d.join(venv)) {
        Some(p) if p.exists() => p,
        _ => PathBuf::from(if cfg!(windows) { "python" } else { "python3" }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Arc;

    /// 8 requests sent together with an expired token: one renewal, then all of them succeed.
    #[test]
    fn requests_that_expire_together_renew_the_token_once() {
        let renewals = Arc::new(AtomicU32::new(0));
        let seen = renewals.clone();
        let c = Client::fake(Box::new(move |_method, path, _query, body, token| {
            if path == "/auth/refresh" {
                assert_eq!(body.unwrap()["refresh_token"], "test-refresh");
                std::thread::sleep(Duration::from_millis(20)); // the other requests pile up meanwhile
                let n = seen.fetch_add(1, Ordering::SeqCst) + 1;
                return Ok(json!({ "access_token": format!("new-{n}"), "refresh_token": "next" }));
            }
            if token == Some("test-token") {
                std::thread::sleep(Duration::from_millis(5)); // all 8 leave with the old token
                return Err(ApiError::Status(401, "expired".into()));
            }
            Ok(json!({ "path": path, "token": token }))
        }));
        let out = crate::parallel::parallel(&[0; 8], 8, |_| c.get("/events", &[]));
        for r in &out {
            assert_eq!(r.as_ref().unwrap()["token"], "new-1");
        }
        assert_eq!(renewals.load(Ordering::SeqCst), 1);
        assert_eq!(c.tokens().refresh_token.as_deref(), Some("next"));
        // Saved for the Python tools, in the temporary file only.
        let saved = fs::read_to_string(&c.tokens_file).unwrap();
        assert!(saved.contains("new-1"), "{saved}");
        assert!(c.tokens_file.starts_with(std::env::temp_dir()));
    }

    /// A client whose relogin is a hook that writes `tokens.json` like the sign-in window does.
    fn with_hook(api: FakeApi, calls: Arc<AtomicU32>, tokens: Tokens) -> Client {
        let mut c = Client::fake(api);
        c.set_tokens(tokens);
        let _ = fs::remove_file(&c.tokens_file);
        let file = c.tokens_file.clone();
        c.relogin = Relogin::Hook(Box::new(move |_reason| {
            calls.fetch_add(1, Ordering::SeqCst);
            fs::write(&file, r#"{"access_token":"signed-in","refresh_token":"r2"}"#).map_err(|e| e.to_string())
        }));
        c
    }

    /// Answers only to the token written by the hook.
    fn api_for_signed_in() -> FakeApi {
        Box::new(|_method, path, _query, _body, token| match (path, token) {
            ("/auth/refresh", _) => Err(ApiError::Status(401, "refresh token revoked".into())),
            (_, Some("signed-in")) => Ok(json!({ "login": "me@epitech.eu" })),
            _ => Err(ApiError::Status(401, "expired".into())),
        })
    }

    #[test]
    fn a_dead_refresh_token_signs_in_through_the_hook() {
        let calls = Arc::new(AtomicU32::new(0));
        let c = with_hook(
            api_for_signed_in(),
            calls.clone(),
            Tokens { access_token: Some("old".into()), refresh_token: Some("dead".into()) },
        );
        assert_eq!(c.get("/auth/verify", &[]).unwrap()["login"], "me@epitech.eu");
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn without_tokens_the_first_call_signs_in_before_asking() {
        let calls = Arc::new(AtomicU32::new(0));
        let c = with_hook(api_for_signed_in(), calls.clone(), Tokens::default());
        assert!(!c.has_tokens());
        assert_eq!(c.get("/auth/verify", &[]).unwrap()["login"], "me@epitech.eu");
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        c.sign_out().unwrap();
        assert!(!c.has_tokens());
    }
}
