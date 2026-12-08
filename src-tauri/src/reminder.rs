//! Popups: a small borderless window above everything (island, card or centred card), instead
//! of a desktop notification. The same window shows an activity reminder or new Teams messages,
//! depending on what it is given. The page is the app's own (`index.html#reminder`).
//!
//! Placement: on X11, Windows and macOS the window places itself. Wayland lets no app do that:
//! Hyprland places it with window rules matched on the title (see README), and on other Wayland
//! desktops (GNOME on Ubuntu…) `prefer_x11` runs the app through XWayland so placement works.

// Android shows no popup windows (`show` falls back to a notification): the window code sits unused there.
#![cfg_attr(mobile, allow(dead_code))]

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(desktop)]
use tauri::{PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

/// Each popup gets a new label (`reminder-1`, `reminder-2`…): a window being destroyed keeps
/// its label a moment, and building the next one under the same label would fail.
pub const LABEL_PREFIX: &str = "reminder-";
static NEXT: AtomicU64 = AtomicU64::new(1);
/// Asks the main window to open an activity sheet (payload: the event id).
pub const OPEN_EVENT: &str = "open-event";

/// What a popup shows, in one of the three styles.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Popup {
    /// "island" | "card" | "center"
    pub style: String,
    /// The app's theme when the popup was sent (none from the `--preview-*` flags: the saved one).
    #[serde(default)]
    pub theme: Option<String>,
    #[serde(flatten)]
    pub content: Content,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Content {
    Activity(Activity),
    /// One or more new posts of the followed channel(s), newest first.
    Teams { messages: Vec<TeamsMessage> },
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    /// 0 for the settings' preview: "open" then only shows the app.
    pub id: i64,
    pub title: String,
    pub module: String,
    pub start: String,
    pub end: String,
    pub slot: bool,
    /// The "leave now" reminder.
    pub leave: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamsMessage {
    pub id: String,
    pub author: String,
    pub channel: String,
    /// Plain text, already shortened.
    pub preview: String,
    pub created: String,
    pub banner_title: Option<String>,
    /// Teams' own colour theme name ("mulberryRed"…).
    pub banner_color: Option<String>,
}

/// Asks the main window to show the Teams page.
pub const OPEN_TEAMS: &str = "open-teams";
/// At most this many messages are listed; the rest is a "+N".
const MAX_ROWS: usize = 4;

#[derive(Default)]
pub struct Current(pub Mutex<Option<Popup>>);

/// Logical size of each style for what it shows. The island's window has the size of its open
/// state; the pill sits at the top of it and the rest stays transparent. Card and centre fill
/// their window, so these follow the layout of ReminderPopup.tsx / TeamsPopup.tsx.
fn size_of(popup: &Popup) -> (f64, f64) {
    let style = popup.style.as_str();
    match &popup.content {
        Content::Activity(_) => match style {
            "island" => (460.0, 170.0),
            "center" => (420.0, 260.0),
            _ => (360.0, 172.0),
        },
        Content::Teams { messages } => {
            let rows = messages.len().min(MAX_ROWS) as f64;
            let more = if messages.len() > MAX_ROWS { 22.0 } else { 0.0 };
            let banner = messages.first().is_some_and(|m| m.banner_color.is_some());
            match (style, messages.len()) {
                ("island", 1) => (460.0, 196.0),
                ("island", _) => (480.0, 112.0 + 60.0 * rows + more),
                ("center", 1) => (420.0, 348.0),
                ("center", _) => (420.0, 168.0 + 58.0 * rows + more),
                (_, 1) => (380.0, if banner { 238.0 } else { 206.0 }),
                _ => (380.0, 112.0 + 54.0 * rows + more),
            }
        }
    }
}

/// Window titles: Hyprland rules match on them.
fn title_of(style: &str) -> &'static str {
    match style {
        "island" => "Epiplan rappel île",
        "center" => "Epiplan rappel centre",
        _ => "Epiplan rappel carte",
    }
}

/// Async: a synchronous command runs on the main thread, and building a window there deadlocks
/// on Windows (the whole UI hangs, as "Tester" did).
#[tauri::command]
pub async fn show_reminder(app: AppHandle, reminder: Popup) -> Result<(), String> {
    show(&app, &app.state::<Current>(), reminder)
}

/// `planning-app --preview-reminder island|card|center`: shows an example, also in the running
/// app (a second launch only passes its arguments on). Handy to try a style or the window rules.
pub fn preview_from_args(app: &AppHandle, args: &[String]) {
    let Some(i) = args.iter().position(|a| a == "--preview-reminder") else { return };
    let style = args.get(i + 1).cloned().unwrap_or_else(|| "card".into());
    let at = |min: i64| (chrono::Local::now() + chrono::Duration::minutes(min)).format("%Y-%m-%dT%H:%M%:z").to_string();
    let sample = Popup {
        style,
        theme: None,
        content: Content::Activity(Activity {
            id: 0,
            title: "Mid-term ORGANIZED".into(),
            module: "G-PRO-100".into(),
            start: at(5),
            end: at(25),
            slot: true,
            leave: true,
        }),
    };
    let _ = show(app, &app.state::<Current>(), sample);
}

/// `planning-app --preview-teams island|card|center [n]`: same idea as `--preview-reminder`, for
/// the Teams popup (n defaults to 1; pass e.g. 3 to see the grouped layout).
pub fn preview_teams_from_args(app: &AppHandle, args: &[String]) {
    let Some(i) = args.iter().position(|a| a == "--preview-teams") else { return };
    let style = args.get(i + 1).cloned().unwrap_or_else(|| "card".into());
    let n: usize = args.get(i + 2).and_then(|a| a.parse().ok()).unwrap_or(1);
    let ago = |min: i64| (chrono::Local::now() - chrono::Duration::minutes(min)).format("%Y-%m-%dT%H:%M%:z").to_string();
    let all = [
        TeamsMessage {
            id: "sample-1".into(),
            author: "Jordan De gruttola".into(),
            channel: "Général".into(),
            preview: "Le BDE d'EPITECH Mulhouse vous donne rendez-vous jeudi à 18h au foyer pour la soirée de Noël : raclette, blind test et Secret Santa. Pensez à vous inscrire avant mardi !".into(),
            created: ago(0),
            banner_title: Some("Soirée de Noël du BDE".into()),
            banner_color: Some("mulberryRed".into()),
        },
        TeamsMessage {
            id: "sample-2".into(),
            author: "Sofiane Benali".into(),
            channel: "Général".into(),
            preview: "La salle 2.04 est fermée demain matin, les suivis passent en 1.12.".into(),
            created: ago(2),
            banner_title: None,
            banner_color: None,
        },
        TeamsMessage {
            id: "sample-3".into(),
            author: "Camille Hertz".into(),
            channel: "Vie étudiante".into(),
            preview: "Les casiers du 2e étage seront vidés vendredi, pensez à récupérer vos affaires.".into(),
            created: ago(4),
            banner_title: None,
            banner_color: None,
        },
    ];
    let messages = all.into_iter().take(n.max(1)).collect();
    let sample = Popup { style, theme: None, content: Content::Teams { messages } };
    let _ = show(app, &app.state::<Current>(), sample);
}

/// Android has no floating windows: the caller falls back to a system notification.
#[cfg(mobile)]
fn show(_app: &AppHandle, _current: &Current, _popup: Popup) -> Result<(), String> {
    Err("Popups are desktop only".into())
}

#[cfg(desktop)]
fn show(app: &AppHandle, current: &Current, popup: Popup) -> Result<(), String> {
    // An activity reminder on screen stays: Teams messages then go to a system notification.
    let teams = matches!(popup.content, Content::Teams { .. });
    let reminder_shown = matches!(*crate::lock(&current.0), Some(Popup { content: Content::Activity(_), .. }));
    if teams && reminder_shown && app.webview_windows().keys().any(|l| l.starts_with(LABEL_PREFIX)) {
        return Err("Un rappel d'activité est déjà affiché".into());
    }
    close_all(app);
    let style = popup.style.clone();
    let (w, h) = size_of(&popup);
    *crate::lock(&current.0) = Some(popup);

    let label = format!("{LABEL_PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html#reminder".into()))
        .title(title_of(&style))
        .inner_size(w, h)
        // Resizable but pinned: GTK sizes a non-resizable window to what the webview asks for
        // (200 px high) and ignores the island folding into its pill.
        .min_inner_size(w, h)
        .max_inner_size(w, h)
        .decorations(false)
        .resizable(true)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;

    // Top centre, top right or centre of the screen the pointer is on (else the main one).
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten());
    if let Some(m) = monitor {
        let scale = m.scale_factor();
        let (mw, mh) = (m.size().width as f64, m.size().height as f64);
        let (pw, ph) = (w * scale, h * scale);
        let margin = 16.0 * scale;
        let (x, y) = match style.as_str() {
            "island" => ((mw - pw) / 2.0, 8.0 * scale),
            "center" => ((mw - pw) / 2.0, (mh - ph) / 2.0),
            _ => (mw - pw - margin, 56.0 * scale),
        };
        let origin = m.position();
        let _ = window.set_position(PhysicalPosition::new(origin.x + x as i32, origin.y + y as i32));
    }
    window.show().map_err(|e| e.to_string())
}

/// What the popup page shows (it asks once loaded).
#[tauri::command]
pub fn reminder_data(current: State<'_, Current>) -> Option<Popup> {
    crate::lock(&current.0).clone()
}

fn close_all(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(LABEL_PREFIX) {
            let _ = w.destroy();
        }
    }
}

#[tauri::command]
pub fn close_reminder(app: AppHandle, current: State<'_, Current>) {
    close_all(&app);
    *crate::lock(&current.0) = None;
}

/// The Teams page was opened: a Teams popup has nothing more to say (a reminder stays).
#[tauri::command]
pub fn close_teams_popup(app: AppHandle, current: State<'_, Current>) {
    if matches!(*crate::lock(&current.0), Some(Popup { content: Content::Teams { .. }, .. })) {
        close_reminder(app, current);
    }
}

/// "Ouvrir dans Epiplan" on a Teams popup: closes it, brings the app forward on the Teams page.
#[tauri::command]
pub fn open_teams_from_popup(app: AppHandle, current: State<'_, Current>) {
    close_reminder(app.clone(), current);
    crate::show_main(&app);
    let _ = app.emit_to("main", OPEN_TEAMS, ());
}

/// "Voir l'activité": closes the popup, brings the app forward on that activity.
#[tauri::command]
pub fn open_from_reminder(app: AppHandle, current: State<'_, Current>, id: i64) {
    close_reminder(app.clone(), current);
    crate::show_main(&app);
    if id > 0 {
        let _ = app.emit_to("main", OPEN_EVENT, id);
    }
}

/// Marker file: present while a popup style is chosen in the settings (the choice itself lives in
/// the webview's storage, which Rust cannot read before GTK starts).
fn popups_marker() -> std::path::PathBuf {
    planning_core::client::config_dir().join("reminder-popups")
}

/// Settings › Style du rappel: remembers whether popups are on, for `prefer_x11` at the next launch.
#[tauri::command]
pub fn set_popups_enabled(enabled: bool) -> Result<(), String> {
    let path = popups_marker();
    if enabled {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&path, b"").map_err(|e| e.to_string())
    } else {
        match std::fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

/// Island folded into its pill: the window shrinks to the pill's height. A transparent window
/// still takes clicks on X11, so the full-size window would block the top of the screen until
/// the activity starts. Only the height changes: the pill stays centred without moving the window
/// (Hyprland ignores an app's own moves).
#[tauri::command]
pub fn fold_reminder(window: tauri::WebviewWindow, current: State<'_, Current>, folded: bool) -> Result<(), String> {
    if !window.label().starts_with(LABEL_PREFIX) {
        return Ok(());
    }
    #[cfg(desktop)]
    {
        let Some((w, h)) = crate::lock(&current.0).as_ref().map(size_of) else { return Ok(()) };
        let height = if folded { ISLAND_FOLDED_HEIGHT } else { h };
        // Its minimum and maximum are pinned to its size (see `show`): move them with it.
        let size = tauri::LogicalSize::new(w, height);
        window.set_min_size(Some(size)).map_err(|e| e.to_string())?;
        window.set_max_size(Some(size)).map_err(|e| e.to_string())?;
        window.set_size(size).map_err(|e| e.to_string())?;
    }
    #[cfg(mobile)]
    let _ = (current, folded);
    Ok(())
}

/// The pill (40 px) and the 4 px above it.
const ISLAND_FOLDED_HEIGHT: f64 = 48.0;

/// Wayland gives apps no way to place their windows. Hyprland places the popup with its window
/// rules; elsewhere (GNOME, KDE…) the app runs through XWayland, where it can, but only once a
/// popup style is chosen (or for `--preview-reminder`): otherwise the app stays native Wayland.
/// Must run before Tauri starts GTK. An explicit GDK_BACKEND always wins.
pub fn prefer_x11() {
    #[cfg(target_os = "linux")]
    {
        let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
        let hyprland = std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some();
        let popups = popups_marker().exists() || std::env::args().any(|a| a == "--preview-reminder" || a == "--preview-teams");
        if wayland && !hyprland && popups && std::env::var_os("GDK_BACKEND").is_none() {
            std::env::set_var("GDK_BACKEND", "x11");
            FORCED_X11.store(true, Ordering::Relaxed);
        }
    }
}

/// Set when `prefer_x11` chose XWayland: programs the app starts (the browser) must not inherit it.
static FORCED_X11: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn forced_x11() -> bool {
    FORCED_X11.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_both_kinds_from_the_page() {
        let a: Popup = serde_json::from_str(
            r#"{"style":"card","kind":"activity","id":1,"title":"T","module":"M","start":"s","end":"e","slot":false,"leave":true}"#,
        )
        .unwrap();
        assert!(matches!(a.content, Content::Activity(Activity { leave: true, .. })));
        let t: Popup = serde_json::from_str(
            r#"{"style":"island","kind":"teams","messages":[{"id":"1","author":"A","channel":"Général","preview":"p","created":"c","bannerTitle":null,"bannerColor":"mulberryRed"}]}"#,
        )
        .unwrap();
        assert_eq!(size_of(&t), (460.0, 196.0));
        let back = serde_json::to_value(&t).unwrap();
        assert_eq!(back["kind"], "teams");
        assert_eq!(back["messages"][0]["bannerColor"], "mulberryRed");
    }
}
