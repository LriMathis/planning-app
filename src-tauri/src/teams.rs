//! Thin commands over `planning_core::teams` (Microsoft Graph). Network calls run on a blocking thread.

use planning_core::teams::{self, AutoPick, DeviceCode, LoginPoll, Named, Post, Status};
use tauri::AppHandle;

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn teams_status() -> Status {
    teams::status()
}

#[tauri::command]
pub fn teams_set_app(client_id: String, tenant_id: String) -> Result<(), String> {
    teams::set_app(&client_id, &tenant_id)
}

#[tauri::command]
pub async fn teams_login_start() -> Result<DeviceCode, String> {
    blocking(teams::start_login).await
}

#[tauri::command]
pub async fn teams_login_poll(device_code: String) -> Result<LoginPoll, String> {
    blocking(move || Ok(teams::poll_login(&device_code))).await
}

#[tauri::command]
pub fn teams_logout() -> Result<(), String> {
    teams::logout()
}

#[tauri::command]
pub async fn teams_teams() -> Result<Vec<Named>, String> {
    blocking(teams::teams).await
}

#[tauri::command]
pub async fn teams_channels(team_id: String) -> Result<Vec<Named>, String> {
    blocking(move || teams::channels(&team_id)).await
}

#[tauri::command]
pub fn teams_set_relay(relay_url: Option<String>) -> Result<(), String> {
    teams::set_relay(relay_url)
}

#[tauri::command]
pub fn teams_set_todo(enabled: bool) -> Result<(), String> {
    teams::set_todo(enabled)
}

#[tauri::command]
pub fn teams_select(team: Option<Named>, channel: Option<Named>) -> Result<(), String> {
    teams::select(team, channel)
}

#[tauri::command]
pub async fn teams_auto() -> Result<AutoPick, String> {
    blocking(teams::auto_pick).await
}

#[tauri::command]
pub async fn teams_primary_channel(team_id: String) -> Result<Named, String> {
    blocking(move || teams::primary_channel(&team_id)).await
}

#[tauri::command]
pub async fn teams_posts(app: AppHandle) -> Result<Vec<Post>, String> {
    // Only read when a relay is used: it is the proof my.epitech.eu's own `/auth/verify` checks
    // before the relay hands out anything, so an attacker with just the relay URL gets a 401.
    let token = crate::run(app, |c| Ok(c.access_token())).await?;
    blocking(move || teams::posts(token.as_deref())).await
}

/// Opens a Microsoft page in the default browser: the sign-in page, or a post in Teams.
/// Only these addresses: the webview never opens anything else.
#[tauri::command]
pub fn open_microsoft_url(url: String) -> Result<(), String> {
    const ALLOWED: &[&str] = &[
        "https://teams.microsoft.com/",
        "https://microsoft.com/devicelogin",
        "https://www.microsoft.com/devicelogin",
        "https://login.microsoft.com/device",
        "https://login.microsoftonline.com/",
    ];
    if !ALLOWED.iter().any(|p| url.starts_with(p)) {
        return Err("Adresse non autorisée.".into());
    }
    #[cfg(target_os = "linux")]
    let mut cmd = std::process::Command::new("xdg-open");
    #[cfg(target_os = "macos")]
    let mut cmd = std::process::Command::new("open");
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    cmd.arg(&url).spawn().map(|_| ()).map_err(|e| e.to_string())
}
