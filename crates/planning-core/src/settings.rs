//! Settings and the rules file, same files as the Python app:
//! `~/.config/epiplan/planning_app.json` (source of truth) and `rules.md` (read by the /planning agent).
//!
//! Each function has a variant taking the folder, so the tests work in a temporary one and never
//! in `~/.config`.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::client::config_dir;
use crate::files::write_atomic;
use crate::rules::{render_rules_md, Settings, GENERATED_MARK};

const SETTINGS_FILE: &str = "planning_app.json";

fn settings_file(dir: &Path) -> PathBuf {
    dir.join(SETTINGS_FILE)
}

fn rules_file(dir: &Path) -> PathBuf {
    dir.join("rules.md")
}

fn rules_backup(dir: &Path) -> PathBuf {
    dir.join("rules.md.bak")
}

fn refused_file(dir: &Path) -> PathBuf {
    dir.join("refused.json")
}

/// The settings as stored, or an error when the file exists but cannot be used (unreadable, not
/// JSON, a key of the wrong type). No file yet: the defaults. For the UI, which must say so
/// rather than show (and later save) the defaults in place of the user's rules.
pub fn try_load() -> Result<Settings, String> {
    load_from(&config_dir())
}

/// The settings for the readers that just need rules to work with (week, advice, attendees…):
/// the defaults when the file is invalid. They never save: the file stays as it is until it is
/// fixed, and `try_load` (the UI) reports the problem.
pub fn load() -> Settings {
    try_load().unwrap_or_default()
}

/// Missing keys fall back to the defaults, so older files keep working.
pub fn load_from(dir: &Path) -> Result<Settings, String> {
    let path = settings_file(dir);
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Settings::default()),
        Err(e) => return Err(invalid(&path, &e.to_string())),
    };
    let stored: Value = serde_json::from_str(&text).map_err(|e| invalid(&path, &e.to_string()))?;
    let Some(stored) = stored.as_object() else {
        return Err(invalid(&path, "not a JSON object"));
    };
    let defaults = serde_json::to_value(Settings::default()).expect("defaults serialise");
    let with = |keys: &mut dyn Iterator<Item = (&String, &Value)>| -> Result<Settings, serde_json::Error> {
        let mut merged = defaults.clone();
        let base = merged.as_object_mut().expect("defaults are an object");
        for (k, v) in keys {
            base.insert(k.clone(), v.clone());
        }
        serde_json::from_value(merged)
    };
    with(&mut stored.iter()).map_err(|e| {
        // serde does not say which key is wrong: try them one by one to name it.
        let key = stored.iter().find(|kv| with(&mut std::iter::once(*kv)).is_err());
        match key {
            Some((k, _)) => invalid(&path, &format!("key \"{k}\": {e}")),
            None => invalid(&path, &e.to_string()),
        }
    })
}

fn invalid(path: &Path, why: &str) -> String {
    format!("Settings file {} is invalid ({why}): fix or delete it, it is left untouched.", path.display())
}

pub fn save(s: &Settings) -> Result<(), String> {
    save_in(&config_dir(), s)
}

pub fn save_in(dir: &Path, s: &Settings) -> Result<(), String> {
    // Never over a file that could not be read: it still holds the user's rules.
    load_from(dir)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    write_atomic(&settings_file(dir), json.as_bytes(), false)?;
    write_rules_md(dir, s)
}

/// Keep the hand-written rules.md once, before the app takes over the file.
fn write_rules_md(dir: &Path, s: &Settings) -> Result<(), String> {
    let path = rules_file(dir);
    if let Ok(existing) = fs::read_to_string(&path) {
        if !existing.contains(GENERATED_MARK) && !rules_backup(dir).exists() {
            fs::copy(&path, rules_backup(dir)).map_err(|e| e.to_string())?;
        }
    }
    write_atomic(&path, render_rules_md(s).as_bytes(), false)
}

pub fn load_refused() -> Vec<i64> {
    fs::read_to_string(refused_file(&config_dir()))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn save_refused(ids: &[i64]) -> Result<(), String> {
    let dir = config_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut sorted = ids.to_vec();
    sorted.sort();
    sorted.dedup();
    let json = serde_json::to_string(&sorted).map_err(|e| e.to_string())?;
    write_atomic(&refused_file(&dir), json.as_bytes(), false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// A fresh folder under the system temp dir, removed at the end of the test.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            static N: AtomicU32 = AtomicU32::new(0);
            let n = N.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!("planning-test-settings-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }

        fn write(&self, text: &str) {
            fs::write(settings_file(&self.0), text).unwrap();
        }

        fn read(&self) -> String {
            fs::read_to_string(settings_file(&self.0)).unwrap()
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn no_file_gives_the_defaults() {
        let dir = TempDir::new();
        assert_eq!(load_from(&dir.0), Ok(Settings::default()));
    }

    #[test]
    fn missing_keys_fall_back_to_the_defaults() {
        let dir = TempDir::new();
        dir.write(r#"{ "people": ["Potapova"], "earliestHour": 10, "somethingNewer": true }"#);
        let s = load_from(&dir.0).unwrap();
        assert_eq!(s.people, ["Potapova"]);
        assert_eq!(s.earliest_hour, 10);
        assert_eq!(s.never, Settings::default().never);
    }

    #[test]
    fn a_file_that_is_not_json_is_an_error_and_is_never_overwritten() {
        let dir = TempDir::new();
        let broken = r#"{ "people": ["Potapova"], "#;
        dir.write(broken);
        let err = load_from(&dir.0).unwrap_err();
        assert!(err.contains("planning_app.json is invalid"), "{err}");
        assert!(save_in(&dir.0, &Settings::default()).is_err());
        assert_eq!(dir.read(), broken);
        assert!(!rules_file(&dir.0).exists());
    }

    #[test]
    fn a_key_of_the_wrong_type_is_named_and_the_file_kept() {
        let dir = TempDir::new();
        let wrong = r#"{ "people": ["Potapova"], "earliestHour": "9h" }"#;
        dir.write(wrong);
        let err = load_from(&dir.0).unwrap_err();
        assert!(err.contains("key \"earliestHour\""), "{err}");
        assert!(save_in(&dir.0, &Settings::default()).is_err());
        assert_eq!(dir.read(), wrong);
    }

    #[test]
    fn json_that_is_not_an_object_is_an_error() {
        let dir = TempDir::new();
        dir.write("[]");
        assert!(load_from(&dir.0).is_err());
        dir.write("");
        assert!(load_from(&dir.0).is_err());
    }

    #[test]
    fn saved_settings_read_back_with_their_rules_md() {
        let dir = TempDir::new();
        let s = Settings { people: vec!["Potapova".into()], earliest_hour: 8, ..Settings::default() };
        save_in(&dir.0, &s).unwrap();
        assert_eq!(load_from(&dir.0), Ok(s));
        assert!(fs::read_to_string(rules_file(&dir.0)).unwrap().contains(GENERATED_MARK));
    }
}
