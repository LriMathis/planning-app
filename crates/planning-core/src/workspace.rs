//! My project folders on this computer: where they are, which Epitech project each one is,
//! cloning a missing one and archiving one after its defense.
//!
//! Everything works on a root folder chosen in Paramètres (`~/.config/epiplan/workspace.json`).
//! A folder is a project when it holds a `.git`; its `origin` remote is compared with the
//! project's `repoLink` (`registrations/me`), whatever the form of the URL (ssh or https, `.git`
//! or not, any case).
//!
//! Safety, in this order: git runs without a shell, with checked arguments and without ever
//! asking for a password (`GIT_TERMINAL_PROMPT=0`, ssh in batch mode); a folder is only moved by a
//! rename inside the root (never copied, never deleted); an automatic move only happens when the
//! repository has nothing left to push; every clone and move is written to `audit.jsonl`.

use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use chrono::{DateTime, FixedOffset, TimeZone, Utc};
use chrono_tz::Europe::Paris;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::client::{config_dir, Client};
use crate::planning::{local, parse_any};
use crate::projects::{self, ActivityView, ProjectView};
use crate::rules::fold;

// ---------- settings ----------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkspaceConfig {
    /// The projects folder as typed (`~/Documents/epitech`); `None` until chosen.
    pub root: Option<String>,
    /// Name of the archive folder, directly inside the root.
    pub archive: String,
    /// Move a project to the archive by itself once its defense is over (if nothing is unpushed).
    pub auto_archive: bool,
}

impl Default for WorkspaceConfig {
    fn default() -> Self {
        WorkspaceConfig { root: None, archive: "archive".into(), auto_archive: true }
    }
}

fn config_file() -> PathBuf {
    config_dir().join("workspace.json")
}

pub fn audit_file() -> PathBuf {
    config_dir().join("audit.jsonl")
}

pub fn load_config() -> WorkspaceConfig {
    load_config_from(&config_file())
}

pub(crate) fn load_config_from(path: &Path) -> WorkspaceConfig {
    fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

/// Checks then saves the settings: the root must be an existing folder, the archive a plain name.
pub fn save_config(cfg: &WorkspaceConfig) -> Result<WorkspaceConfig, String> {
    let home = dirs::home_dir().ok_or("No home directory")?;
    save_config_to(&config_file(), cfg, &home)
}

pub(crate) fn save_config_to(path: &Path, cfg: &WorkspaceConfig, home: &Path) -> Result<WorkspaceConfig, String> {
    let mut clean = cfg.clone();
    clean.archive = cfg.archive.trim().to_string();
    if !plain_name(&clean.archive) {
        return Err("Bad archive folder name".into());
    }
    clean.root = cfg.root.as_deref().map(str::trim).filter(|r| !r.is_empty()).map(str::to_string);
    if let Some(root) = &clean.root {
        let dir = expand(root, home)?;
        if !dir.is_dir() {
            return Err(format!("Projects folder not found: {}", dir.display()));
        }
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&clean).map_err(|e| e.to_string())?;
    crate::files::write_atomic(path, text.as_bytes(), false)?;
    Ok(clean)
}

/// `~` and `~/…` from the home folder; anything else must already be absolute.
pub fn expand(root: &str, home: &Path) -> Result<PathBuf, String> {
    let root = root.trim();
    let path = if root == "~" {
        home.to_path_buf()
    } else if let Some(rest) = root.strip_prefix("~/") {
        home.join(rest)
    } else {
        PathBuf::from(root)
    };
    if !path.is_absolute() {
        return Err(format!("Projects folder must be an absolute path: {root}"));
    }
    Ok(path)
}

/// A single folder name: not empty, not hidden, no separator.
fn plain_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 100 && !s.starts_with('.') && !s.contains(['/', '\\']) && !s.chars().any(char::is_control)
}

/// The root folder of the settings, expanded, if chosen and present.
pub fn root_of(cfg: &WorkspaceConfig) -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    expand(cfg.root.as_deref()?, &home).ok().filter(|p| p.is_dir())
}

// ---------- repository URLs ----------

/// A GitHub repository, from any of its URLs.
#[derive(Debug, Clone, PartialEq)]
pub struct Repo {
    pub owner: String,
    pub name: String,
}

/// Owner and repository names as GitHub allows them; never starting with `-` (it would read as an
/// option of git) nor `.`.
fn repo_part(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && !s.starts_with(['-', '.'])
        && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// `https://github.com/Org/repo(.git)`, `git@github.com:Org/repo.git`, `ssh://git@github.com/Org/repo`
/// or `github.com/Org/repo`. Anything else (another host, a sub-page, odd characters): `None`.
pub fn parse_github(url: &str) -> Option<Repo> {
    let url = url.trim();
    let lower = url.to_ascii_lowercase();
    let rest = ["https://github.com/", "ssh://git@github.com/", "git@github.com:", "github.com/"]
        .iter()
        .find(|p| lower.starts_with(*p))
        .map(|p| &url[p.len()..])?;
    let rest = rest.strip_suffix('/').unwrap_or(rest);
    let rest = rest.strip_suffix(".git").unwrap_or(rest);
    let (owner, name) = rest.split_once('/')?;
    (repo_part(owner) && repo_part(name)).then(|| Repo { owner: owner.into(), name: name.into() })
}

impl Repo {
    /// Same repository whatever the URL form or the case.
    pub fn key(&self) -> String {
        format!("{}/{}", self.owner, self.name).to_ascii_lowercase()
    }
    pub fn web(&self) -> String {
        format!("https://github.com/{}/{}", self.owner, self.name)
    }
    /// Epitech repositories are cloned over SSH.
    pub fn ssh(&self) -> String {
        format!("git@github.com:{}/{}.git", self.owner, self.name)
    }
    pub fn https(&self) -> String {
        format!("https://github.com/{}/{}.git", self.owner, self.name)
    }
}

/// The key of any URL (`None` when it is not a GitHub repository).
pub fn repo_key(url: &str) -> Option<String> {
    parse_github(url).map(|r| r.key())
}

// ---------- finding the projects on disk ----------

/// How deep under the root a project may sit (`epitech/maths/s1/projet`: 3).
pub const MAX_DEPTH: usize = 4;
const SKIPPED: [&str; 2] = ["node_modules", "target"];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LocalRepo {
    pub path: String,
    /// Relative to the root, or to the archive folder for an archived one.
    pub rel: String,
    /// URL of `origin` as written in the repository.
    pub remote: Option<String>,
    pub archived: bool,
}

fn skipped(name: &str) -> bool {
    name.starts_with('.') || SKIPPED.contains(&name)
}

/// Every folder holding a `.git` under `root` (not inside another one), without following
/// symbolic links nor entering hidden folders, `node_modules`, `target` or the archive (looked
/// at separately, its projects marked `archived`).
pub fn scan(root: &Path, archive: &str) -> Vec<LocalRepo> {
    let mut out = vec![];
    walk(root, root, 1, Some(archive), false, &mut out);
    let arch = root.join(archive);
    if is_real_dir(&arch) {
        walk(&arch, &arch, 1, None, true, &mut out);
    }
    out.sort_by(|a, b| (a.archived, &a.rel).cmp(&(b.archived, &b.rel)));
    out
}

/// A folder, not a link to one.
fn is_real_dir(p: &Path) -> bool {
    fs::symlink_metadata(p).map(|m| m.is_dir()).unwrap_or(false)
}

fn rel_of(base: &Path, p: &Path) -> String {
    p.strip_prefix(base).unwrap_or(p).components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
}

fn walk(base: &Path, dir: &Path, depth: usize, skip: Option<&str>, archived: bool, out: &mut Vec<LocalRepo>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        // `file_type` does not follow links: a link to a folder is not a folder here.
        if !e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let name = e.file_name().to_string_lossy().into_owned();
        if skipped(&name) || skip == Some(name.as_str()) {
            continue;
        }
        let path = e.path();
        if fs::symlink_metadata(path.join(".git")).is_ok() {
            out.push(LocalRepo { remote: remote_url(&path), rel: rel_of(base, &path), path: path.to_string_lossy().into_owned(), archived });
        } else if depth < MAX_DEPTH {
            walk(base, &path, depth + 1, None, archived, out);
        }
    }
}

/// Folders a project can be cloned into: the root (`""`) and its sub-folders that are not
/// repositories (nor inside one, nor the archive), down to `MAX_DEPTH - 1`.
pub fn folders(root: &Path, archive: &str) -> Vec<String> {
    fn go(base: &Path, dir: &Path, depth: usize, archive: &str, out: &mut Vec<String>) {
        let Ok(entries) = fs::read_dir(dir) else { return };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let path = e.path();
            if !e.file_type().map(|t| t.is_dir()).unwrap_or(false) || skipped(&name) || (depth == 1 && name == archive) {
                continue;
            }
            if fs::symlink_metadata(path.join(".git")).is_ok() {
                continue;
            }
            out.push(rel_of(base, &path));
            if depth + 1 < MAX_DEPTH {
                go(base, &path, depth + 1, archive, out);
            }
        }
    }
    let mut out = vec![String::new()];
    go(root, root, 1, archive, &mut out);
    out.sort();
    out
}

/// `url` of `[remote "origin"]` in a git config file (else of the first remote).
pub fn parse_remote(config: &str) -> Option<String> {
    let mut section = String::new();
    let mut first = None;
    for line in config.lines().map(str::trim) {
        if line.starts_with('[') {
            section = line.to_string();
            continue;
        }
        let Some((key, value)) = line.split_once('=') else { continue };
        if key.trim() != "url" || !section.starts_with("[remote ") {
            continue;
        }
        let value = value.trim().trim_matches('"').to_string();
        if section == "[remote \"origin\"]" {
            return Some(value);
        }
        first.get_or_insert(value);
    }
    first
}

/// The `origin` URL: from `.git/config` when `.git` is a folder, else (worktree, submodule) by
/// asking git.
fn remote_url(repo: &Path) -> Option<String> {
    let git = repo.join(".git");
    if is_real_dir(&git) {
        return fs::read_to_string(git.join("config")).ok().and_then(|c| parse_remote(&c));
    }
    let out = git_cmd(repo).args(["remote", "get-url", "origin"]).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string()).filter(|s| !s.is_empty())
}

// ---------- git ----------

/// `git -C <dir>`, never asking anything on a terminal. Arguments go one by one, no shell.
fn git_cmd(dir: &Path) -> Command {
    let mut c = Command::new("git");
    c.arg("-C").arg(dir).env("GIT_TERMINAL_PROMPT", "0").stdin(Stdio::null());
    c
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitState {
    /// Uncommitted changes or untracked files (`git status --porcelain`).
    pub dirty: bool,
    /// The current branch follows a remote branch.
    pub upstream: bool,
    /// Commits not pushed to it (`git rev-list --count @{u}..HEAD`), when there is one.
    pub unpushed: Option<u32>,
}

impl GitState {
    /// Everything is on the remote. Without an upstream nothing says so: not safe either.
    pub fn safe(&self) -> bool {
        !self.dirty && self.upstream && self.unpushed == Some(0)
    }
}

pub fn git_state(dir: &Path) -> Result<GitState, String> {
    let status = git_cmd(dir).args(["status", "--porcelain"]).output().map_err(git_missing)?;
    if !status.status.success() {
        return Err(format!("git status failed: {}", String::from_utf8_lossy(&status.stderr).trim()));
    }
    let ahead = git_cmd(dir).args(["rev-list", "--count", "@{u}..HEAD"]).output().map_err(git_missing)?;
    let unpushed = ahead.status.success().then(|| String::from_utf8_lossy(&ahead.stdout).trim().parse().ok()).flatten();
    Ok(GitState { dirty: !status.stdout.is_empty(), upstream: unpushed.is_some(), unpushed })
}

fn git_missing(e: std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::NotFound {
        "git is not installed".into()
    } else {
        e.to_string()
    }
}

/// Longest a clone may take before it is stopped.
pub const CLONE_TIMEOUT: Duration = Duration::from_secs(300);

/// `git clone -- <url> <dest>`, stopped after `timeout`. A failed or stopped clone leaves no
/// folder behind (`dest` did not exist before). SSH runs in batch mode unless the user set their
/// own ssh command: a key with a passphrase and no agent fails at once instead of waiting.
pub(crate) fn run_clone(url: &str, dest: &Path, timeout: Duration) -> Result<(), String> {
    if dest.exists() {
        return Err(format!("Destination already exists: {}", dest.display()));
    }
    let parent = dest.parent().ok_or("Bad destination")?;
    let mut cmd = git_cmd(parent);
    let own_ssh = std::env::var_os("GIT_SSH_COMMAND").is_some()
        || git_cmd(parent).args(["config", "--get", "core.sshCommand"]).output().map(|o| !o.stdout.is_empty()).unwrap_or(false);
    if !own_ssh {
        cmd.env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes -o ConnectTimeout=20");
    }
    let mut child = cmd
        .args(["clone", "--quiet", "--"])
        .arg(url)
        .arg(dest)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(git_missing)?;
    let start = Instant::now();
    let status = loop {
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? {
            break Some(s);
        }
        if start.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let mut err = String::new();
    if let Some(mut e) = child.stderr.take() {
        let _ = e.read_to_string(&mut err);
    }
    match status {
        Some(s) if s.success() => Ok(()),
        other => {
            let _ = fs::remove_dir_all(dest);
            Err(match other {
                None => "Clone timed out".to_string(),
                Some(_) => clone_error(&err),
            })
        }
    }
}

/// git's message, with a recognisable start for the usual failures (translated by the UI).
fn clone_error(stderr: &str) -> String {
    let e = stderr.trim();
    let kind = if ["Could not resolve hostname", "Network is unreachable", "Connection timed out", "Connection refused"].iter().any(|n| e.contains(n)) {
        "Network unreachable"
    } else if e.contains("Permission denied (publickey") {
        "SSH authentication failed"
    } else if e.contains("Host key verification failed") {
        "SSH host key unknown"
    } else if e.contains("Repository not found") || e.contains("does not appear to be a git repository") {
        "Repository not found"
    } else if e.contains("could not read Username") || e.contains("Authentication failed") {
        "HTTPS authentication failed"
    } else {
        "Clone failed"
    };
    format!("{kind}: {}", e.chars().take(300).collect::<String>())
}

// ---------- defense and archive ----------

/// The defense of a project: the last of my activities named "Défense", "Defense" or
/// "Soutenance" (any case, accents ignored).
pub fn defense_start(activities: &[ActivityView]) -> Option<DateTime<FixedOffset>> {
    activities
        .iter()
        .filter(|a| {
            let n = fold(&a.name);
            n.contains("defense") || n.contains("soutenance")
        })
        .filter_map(|a| a.start.as_deref().and_then(|s| parse_any(s).ok()))
        .max()
}

/// A project can be archived from 18:00 (Paris) on the day of its defense.
pub fn archivable_at(defense: DateTime<FixedOffset>) -> DateTime<Utc> {
    let day = defense.with_timezone(&Paris).date_naive();
    let at = day.and_hms_opt(18, 0, 0).expect("valid time");
    Paris.from_local_datetime(&at).earliest().expect("18:00 exists in Paris").with_timezone(&Utc)
}

/// Where `path` (a project under `root`) goes: `<root>/<archive>/<same relative path>`.
pub fn archive_destination(root: &Path, archive: &str, path: &Path) -> Result<PathBuf, String> {
    let rel = path.strip_prefix(root).map_err(|_| "Folder is not inside the projects folder".to_string())?;
    let parts: Vec<Component> = rel.components().collect();
    if parts.is_empty() || !parts.iter().all(|c| matches!(c, Component::Normal(_))) {
        return Err("Folder is not inside the projects folder".into());
    }
    if parts[0].as_os_str() == archive {
        return Err("Already archived".into());
    }
    Ok(root.join(archive).join(rel))
}

/// Moves a project folder to the archive by a rename: never a copy (a move between two file
/// systems is refused), never over an existing folder.
pub fn move_to_archive(root: &Path, archive: &str, path: &Path) -> Result<PathBuf, String> {
    let dest = archive_destination(root, archive, path)?;
    if fs::symlink_metadata(&dest).is_ok() {
        return Err(format!("Destination already exists: {}", dest.display()));
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(path, &dest).map_err(|e| {
        // EXDEV (Unix) / ERROR_NOT_SAME_DEVICE (Windows): the archive is on another disk.
        if matches!(e.raw_os_error(), Some(18) if cfg!(unix)) || matches!(e.raw_os_error(), Some(17) if cfg!(windows)) {
            "Archive is on another file system".to_string()
        } else {
            e.to_string()
        }
    })?;
    Ok(dest)
}

fn audit(file: &Path, mut entry: Value) {
    entry["at"] = json!(Utc::now().with_timezone(&Paris).format("%Y-%m-%dT%H:%M:%S%:z").to_string());
    if let Some(dir) = file.parent() {
        let _ = fs::create_dir_all(dir);
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(file) {
        let _ = writeln!(f, "{entry}");
    }
}

// ---------- with the API ----------

/// What the Projects page needs to know about this computer.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub config: WorkspaceConfig,
    /// The root, expanded; `None` when not chosen or missing.
    pub root: Option<String>,
    /// Every repository found, with the project it belongs to when its remote matches one.
    pub local: Vec<LocalProject>,
    /// Where a project can be cloned (`""`: the root itself).
    pub folders: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LocalProject {
    pub project_id: Option<i64>,
    #[serde(flatten)]
    pub repo: LocalRepo,
}

/// Projects as listed, with the key of their repository.
fn keyed(list: &[ProjectView]) -> Vec<(String, i64)> {
    list.iter().filter_map(|p| p.repo.as_ref().and_then(|r| repo_key(&r.web)).map(|k| (k, p.id))).collect()
}

fn link(repos: Vec<LocalRepo>, list: &[ProjectView]) -> Vec<LocalProject> {
    let keys = keyed(list);
    repos
        .into_iter()
        .map(|repo| {
            let key = repo.remote.as_deref().and_then(repo_key);
            let project_id = key.and_then(|k| keys.iter().find(|(pk, _)| *pk == k).map(|(_, id)| *id));
            LocalProject { project_id, repo }
        })
        .collect()
}

pub fn overview(c: &Client, cfg: &WorkspaceConfig, root: Option<&Path>) -> Result<Overview, String> {
    let Some(root) = root else {
        return Ok(Overview { config: cfg.clone(), root: None, local: vec![], folders: vec![] });
    };
    let list = projects::projects(c)?;
    Ok(Overview {
        config: cfg.clone(),
        root: Some(root.to_string_lossy().into_owned()),
        local: link(scan(root, &cfg.archive), &list),
        folders: folders(root, &cfg.archive),
    })
}

/// A project whose defense is over and whose folder is still out of the archive.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEvent {
    pub project_id: i64,
    pub name: String,
    pub rel: String,
    pub defense: String,
    /// `archived` (moved now), `blocked` (something is not pushed: left in place) or `due`
    /// (automatic archiving is off).
    pub state: String,
    pub git: Option<GitState>,
    /// Where it went, relative to the root.
    pub to: Option<String>,
    pub error: Option<String>,
}

fn my_activities(c: &Client, id: i64) -> Vec<ActivityView> {
    c.get_cached(&format!("/units/instances/projects/{id}/my-activities"), &[])
        .map(projects::activities)
        .unwrap_or_default()
}

/// At each check: projects on disk whose defense is over (18:00 Paris that day). With
/// `auto_archive`, those with nothing left to push are moved to the archive; the others are left
/// in place and reported. If the app was not running at 18:00, this happens at the next check.
/// `force`: "Archiver maintenant" in the settings, archives what is due even with automatic
/// archiving off. The other checks stay: defense over, nothing left to push.
pub fn check_archives(c: &Client, cfg: &WorkspaceConfig, root: &Path, force: bool, now: DateTime<Utc>, audit_to: &Path) -> Result<Vec<ArchiveEvent>, String> {
    let list = projects::projects(c)?;
    let mut out = vec![];
    for lp in link(scan(root, &cfg.archive), &list) {
        let (Some(id), false) = (lp.project_id, lp.repo.archived) else { continue };
        let Some(defense) = defense_start(&my_activities(c, id)) else { continue };
        if now < archivable_at(defense) {
            continue;
        }
        let name = list.iter().find(|p| p.id == id).map(|p| p.name.clone()).unwrap_or_default();
        let git = git_state(Path::new(&lp.repo.path)).ok();
        let mut ev = ArchiveEvent { project_id: id, name, rel: lp.repo.rel.clone(), defense: local(defense), state: "due".into(), git: git.clone(), to: None, error: None };
        if !git.as_ref().is_some_and(GitState::safe) {
            ev.state = "blocked".into();
        } else if cfg.auto_archive || force {
            match archive_path(root, &cfg.archive, Path::new(&lp.repo.path), id, if force { "forced" } else { "auto" }, audit_to) {
                Ok(to) => {
                    ev.state = "archived".into();
                    ev.to = Some(to);
                }
                Err(e) => {
                    ev.state = "blocked".into();
                    ev.error = Some(e);
                }
            }
        }
        out.push(ev);
    }
    Ok(out)
}

fn archive_path(root: &Path, archive: &str, path: &Path, id: i64, how: &str, audit_to: &Path) -> Result<String, String> {
    let result = move_to_archive(root, archive, path);
    let from = rel_of(root, path);
    match &result {
        Ok(dest) => audit(audit_to, json!({ "action": "archive_project", "target": id, "how": how, "from": from, "to": rel_of(root, dest), "ok": true })),
        Err(e) => audit(audit_to, json!({ "action": "archive_project", "target": id, "how": how, "from": from, "ok": false, "error": e })),
    }
    result.map(|dest| rel_of(root, &dest))
}

/// "Archiver" on a project page. Checked again here: its folder is on disk out of the archive, its
/// defense is over, and nothing is left to push unless `allow_unpushed` (asked to the user).
pub fn archive_project(c: &Client, cfg: &WorkspaceConfig, root: &Path, id: i64, allow_unpushed: bool, now: DateTime<Utc>, audit_to: &Path) -> Result<String, String> {
    let list = projects::projects(c)?;
    let lp = link(scan(root, &cfg.archive), &list)
        .into_iter()
        .find(|l| l.project_id == Some(id) && !l.repo.archived)
        .ok_or("Project folder not found")?;
    let defense = defense_start(&my_activities(c, id)).ok_or("No defense for this project")?;
    if now < archivable_at(defense) {
        return Err("Defense not over yet".into());
    }
    let path = PathBuf::from(&lp.repo.path);
    if !allow_unpushed && !git_state(&path)?.safe() {
        return Err("Unpushed changes".into());
    }
    archive_path(root, &cfg.archive, &path, id, if allow_unpushed { "manual, unpushed accepted" } else { "manual" }, audit_to)
}

/// Where a clone goes: `<root>/<folder>/<repository name>`. `folder` must be one of `folders`.
pub fn clone_destination(root: &Path, archive: &str, folder: &str, name: &str) -> Result<PathBuf, String> {
    if !folders(root, archive).iter().any(|f| f == folder) {
        return Err("Bad destination folder".into());
    }
    let dest = if folder.is_empty() { root.join(name) } else { root.join(folder).join(name) };
    if fs::symlink_metadata(&dest).is_ok() {
        return Err(format!("Destination already exists: {}", dest.display()));
    }
    Ok(dest)
}

/// "Cloner": my group's repository into `folder`, over SSH (or HTTPS when asked).
pub fn clone_project(c: &Client, cfg: &WorkspaceConfig, root: &Path, id: i64, folder: &str, https: bool, audit_to: &Path) -> Result<String, String> {
    let project = projects::projects(c)?.into_iter().find(|p| p.id == id).ok_or_else(|| format!("Project {id} is not one of my projects this year"))?;
    let repo = project.repo.as_ref().and_then(|r| parse_github(&r.web)).ok_or("No repository for this project")?;
    let dest = clone_destination(root, &cfg.archive, folder, &repo.name)?;
    let url = if https { repo.https() } else { repo.ssh() };
    let result = run_clone(&url, &dest, CLONE_TIMEOUT);
    let to = rel_of(root, &dest);
    audit(audit_to, json!({ "action": "clone_project", "target": id, "to": to, "ok": result.is_ok(), "error": result.as_ref().err() }));
    result.map(|()| to)
}

/// The repository folder of a project on this computer, for its git state.
pub fn project_git(c: &Client, cfg: &WorkspaceConfig, root: &Path, id: i64) -> Result<Option<GitState>, String> {
    let list = projects::projects(c)?;
    match link(scan(root, &cfg.archive), &list).into_iter().find(|l| l.project_id == Some(id)) {
        Some(l) => git_state(Path::new(&l.repo.path)).map(Some),
        None => Ok(None),
    }
}

#[cfg(test)]
mod tests;
