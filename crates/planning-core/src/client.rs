//! HTTP client for my.epitech.eu: Bearer auth, refresh on 401, SSO fallback.
//! Same behaviour and token file as the Python client (`~/epiplan/client.py`).
//!
//! Shared by several threads (`&self` everywhere): the tokens, the profile and the cache sit behind
//! short locks that are never held during a request, so independent calls run side by side.

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, MutexGuard, RwLock};
use std::time::{Duration, Instant};

use reqwest::blocking::Client as Http;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const BASE: &str = "https://my.epitech.eu/api";

/// How long a cached read stays valid. The watcher, the proposals and the pages often ask for the
/// same `/events` window within a few seconds of each other; a write or a manual refresh clears it.
const CACHE_TTL: Duration = Duration::from_secs(30);

pub fn config_dir() -> PathBuf {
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
    sso_script: PathBuf,
    /// `tokens.json`, shared with the Python tools (a temporary file in tests).
    tokens_file: PathBuf,
    cache: Mutex<HashMap<String, (Instant, Value)>>,
    #[cfg(test)]
    fake: Option<FakeApi>,
}

impl Client {
    /// Loads the tokens; if there are none, runs the SSO login once.
    pub fn new(sso_script: PathBuf) -> Result<Self, String> {
        let http = Http::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| e.to_string())?;
        let client = Client {
            http,
            tokens: RwLock::default(),
            renewing: Mutex::new(()),
            profile: Mutex::new(None),
            sso_script,
            tokens_file: config_dir().join("tokens.json"),
            cache: Mutex::default(),
            #[cfg(test)]
            fake: None,
        };
        client.load();
        let t = client.tokens();
        if t.access_token.is_none() && t.refresh_token.is_none() {
            client.sso_login("no tokens")?;
        }
        Ok(client)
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
            sso_script: PathBuf::new(),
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
        write_private(path, &text)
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
        let sent = self.tokens().access_token;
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

    /// Refresh is dead: silent Microsoft SSO through epilogin.py, which rewrites tokens.json.
    fn sso_login(&self, reason: &str) -> Result<(), String> {
        let python = python_for(&self.sso_script);
        let out = Command::new(python)
            .arg(&self.sso_script)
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

/// Writes a secret file readable by the user only (0600 on Unix).
/// On Windows the file inherits the ACL of the user's profile folder, which is already private.
pub(crate) fn write_private(path: &Path, text: &str) -> Result<(), String> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path).map_err(|e| e.to_string())?;
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())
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
}
