//! Thin commands over `planning_core::workspace`: my project folders, clone, archive.
//! Moves and clones go one at a time (`Busy`): an automatic check never runs in the middle of a
//! clone or of a move asked by the user.

use std::sync::Mutex;

use chrono::Utc;
use planning_core::workspace::{self, ArchiveEvent, GitState, Overview, WorkspaceConfig};
use tauri::AppHandle;

use crate::run;

static BUSY: Mutex<()> = Mutex::new(());

/// The local projects folder. None on Android: no git, no folders to clone into or archive.
fn root_of(cfg: &WorkspaceConfig) -> Option<std::path::PathBuf> {
    if cfg!(mobile) {
        return None;
    }
    workspace::root_of(cfg)
}

fn root(cfg: &WorkspaceConfig) -> Result<std::path::PathBuf, String> {
    root_of(cfg).ok_or_else(|| "No projects folder".to_string())
}

#[tauri::command]
pub fn workspace_config() -> WorkspaceConfig {
    workspace::load_config()
}

#[tauri::command]
pub fn set_workspace_config(config: WorkspaceConfig) -> Result<WorkspaceConfig, String> {
    if cfg!(mobile) {
        return Err("No projects folder on Android".into());
    }
    workspace::save_config(&config)
}

#[tauri::command]
pub async fn workspace_overview(app: AppHandle) -> Result<Overview, String> {
    let cfg = workspace::load_config();
    run(app, move |c| workspace::overview(c, &cfg, root_of(&cfg).as_deref())).await
}

/// At each refresh: archives the projects whose defense is over (if set so and safe). Skipped
/// while a clone or a move is running; nothing to do without a projects folder.
/// `force` ("Archiver maintenant"): archives even with automatic archiving off, and waits for a
/// running clone instead of skipping.
#[tauri::command]
pub async fn check_archives(app: AppHandle, force: Option<bool>) -> Result<Vec<ArchiveEvent>, String> {
    let force = force.unwrap_or(false);
    let cfg = workspace::load_config();
    let Some(root) = root_of(&cfg) else { return Ok(vec![]) };
    run(app, move |c| {
        let _busy = if force {
            BUSY.lock().unwrap_or_else(|p| p.into_inner())
        } else {
            let Ok(b) = BUSY.try_lock() else { return Ok(vec![]) };
            b
        };
        workspace::check_archives(c, &cfg, &root, force, Utc::now(), &workspace::audit_file())
    })
    .await
}

#[tauri::command]
pub async fn archive_project(app: AppHandle, id: i64, allow_unpushed: bool) -> Result<String, String> {
    let cfg = workspace::load_config();
    let root = root(&cfg)?;
    run(app, move |c| {
        let _busy = BUSY.lock().unwrap_or_else(|p| p.into_inner());
        workspace::archive_project(c, &cfg, &root, id, allow_unpushed, Utc::now(), &workspace::audit_file())
    })
    .await
}

/// `git clone` on a blocking thread (stopped after `workspace::CLONE_TIMEOUT`).
#[tauri::command]
pub async fn clone_project(app: AppHandle, id: i64, folder: String, https: bool) -> Result<String, String> {
    let cfg = workspace::load_config();
    let root = root(&cfg)?;
    run(app, move |c| {
        let _busy = BUSY.lock().unwrap_or_else(|p| p.into_inner());
        workspace::clone_project(c, &cfg, &root, id, &folder, https, &workspace::audit_file())
    })
    .await
}

#[tauri::command]
pub async fn project_git(app: AppHandle, id: i64) -> Result<Option<GitState>, String> {
    let cfg = workspace::load_config();
    let Some(root) = root_of(&cfg) else { return Ok(None) };
    run(app, move |c| workspace::project_git(c, &cfg, &root, id)).await
}

/// Opens my group's repository on GitHub. The address is the project's own `repoLink`, read
/// here, and only a `https://github.com/<org>/<repo>` one.
#[tauri::command]
pub async fn open_repo(app: AppHandle, id: i64) -> Result<(), String> {
    let url = run(app.clone(), move |c| {
        let p = planning_core::projects::projects(c)?.into_iter().find(|p| p.id == id).ok_or_else(|| format!("Project {id} is not one of my projects this year"))?;
        let repo = p.repo.and_then(|r| workspace::parse_github(&r.web)).ok_or("No repository for this project")?;
        Ok(repo.web())
    })
    .await?;
    if !url.starts_with("https://github.com/") {
        return Err("Adresse non autorisée.".into());
    }
    crate::open_in_browser(&app, &url)
}
