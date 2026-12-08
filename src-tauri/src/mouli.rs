//! Thin commands over `planning_core::mouli` and `planning_core::projects`. Read only: there is
//! no command to launch a moulinette run, on purpose.

use planning_core::mouli::{self, RunDetail, RunSummary};
use planning_core::projects::{self, ProjectDetail, ProjectFile, ProjectView};
use tauri::AppHandle;

use crate::run;

#[tauri::command]
pub async fn mouli_results(app: AppHandle) -> Result<Vec<RunSummary>, String> {
    run(app, mouli::results).await
}

#[tauri::command]
pub async fn mouli_run(app: AppHandle, project_instance_id: i64, run_id: i64) -> Result<RunDetail, String> {
    run(app, move |c| mouli::run(c, project_instance_id, run_id)).await
}

#[tauri::command]
pub async fn mouli_history(app: AppHandle, year: i64, unit: String, slug: String) -> Result<Vec<RunSummary>, String> {
    run(app, move |c| mouli::history(c, year, &unit, &slug)).await
}

#[tauri::command]
pub async fn projects(app: AppHandle) -> Result<Vec<ProjectView>, String> {
    run(app, projects::projects).await
}

#[tauri::command]
pub async fn project_detail(app: AppHandle, id: i64) -> Result<ProjectDetail, String> {
    run(app, move |c| projects::project(c, id)).await
}

#[tauri::command]
pub async fn project_file(app: AppHandle, id: i64, path: String) -> Result<ProjectFile, String> {
    run(app, move |c| projects::project_file(c, id, &path)).await
}

/// Opens a subject PDF in the default browser. The page only names the file: the link itself is
/// read here from my.epitech.eu (a signed https link, checked by `projects::subject_url`), so the
/// webview can never make the app open an address of its choosing.
#[tauri::command]
pub async fn open_project_file(app: AppHandle, id: i64, path: String) -> Result<(), String> {
    let url = run(app.clone(), move |c| projects::open_url(c, id, &path)).await?;
    crate::open_in_browser(&app, &url)
}
