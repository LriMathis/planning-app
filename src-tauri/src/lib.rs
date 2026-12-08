//! Epiplan: Tauri shell over `planning-core`, for the desktop (`main.rs`) and Android.
//! Every command is a thin wrapper. Network work runs on a blocking thread so the UI never freezes.
//! The client is shared: independent commands (a week, an activity sheet) run side by side.
//!
//! Desktop only: tray, single instance, window state, close-to-tray, popups (`reminder.rs`).
//! Android: the config files live in the app's data folder, registrations are on, links open
//! through the system and the sign-in runs in a plain Android WebView (`login.rs`).

mod autostart;
mod login;
mod mouli;
mod reminder;
mod teams;
mod workspace;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use chrono::NaiveDate;
use planning_core::advice::Advice;
use planning_core::attendees::{self, Person};
use planning_core::client::Client;
use planning_core::parallel::{parallel, MAX_PARALLEL};
use planning_core::planning::{self, parse_any, ActionResult, EventDetail, EventView, ModuleView};
use planning_core::rules::{self, Classification, Settings};
use planning_core::settings;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, State};
#[cfg(desktop)]
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, WindowEvent,
};
#[cfg(desktop)]
use tauri_plugin_window_state::StateFlags;

/// Created at the first command (it may run the SSO login), then shared without holding the lock.
pub(crate) type Shared = Mutex<Option<Arc<Client>>>;

/// Attendee lists by event, kept 10 minutes: the week view asks for many events at once.
#[derive(Default)]
struct AttendeeCache(Mutex<HashMap<i64, (Instant, Vec<Person>)>>);
const ATTENDEES_TTL: Duration = Duration::from_secs(600);

/// Same reason text as the Python app, so the audit log stays comparable.
const REASON: &str = "Inscription via l'app Planning";

fn parse_date(s: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|e| format!("bad date {s}: {e}"))
}

/// Locks even after a panic in another command. A poisoned lock would otherwise turn every later
/// call into an error until the app restarts; the data behind it (tokens, caches) stays valid.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| {
        m.clear_poison();
        poisoned.into_inner()
    })
}

fn with_client<T>(app: &AppHandle, state: &State<'_, Shared>, f: impl FnOnce(&Client) -> Result<T, String>) -> Result<T, String> {
    let client = {
        let mut guard = lock(state);
        match guard.as_ref() {
            Some(c) => c.clone(),
            None => {
                let handle = app.clone();
                let c = Arc::new(Client::with_relogin(Box::new(move |reason| login::silent(&handle, reason)))?);
                *guard = Some(c.clone());
                c
            }
        }
    }; // lock released: the request below does not block the other commands
    f(&client)
}

/// Runs a planning call on a blocking thread and returns its result to the UI.
async fn run<T, F>(app: AppHandle, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&Client) -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Shared>();
        with_client(&app, &state, f)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn profile(app: AppHandle) -> Result<Value, String> {
    run(app, planning::profile).await
}

/// One planning activity together with what the rules say about it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WeekItem {
    event: EventView,
    rule: Classification,
}

#[tauri::command]
async fn week(app: AppHandle, start: String, end: String) -> Result<Vec<WeekItem>, String> {
    let (start, end) = (parse_date(&start)?, parse_date(&end)?);
    let rules = settings::load();
    run(app, move |c| {
        let events = planning::list_events(c, start, end)?;
        events
            .into_iter()
            .map(|event| {
                let rule = rules::classify(&event.title, parse_any(&event.start)?, &rules);
                Ok(WeekItem { event, rule })
            })
            .collect()
    })
    .await
}

#[tauri::command]
async fn modules(app: AppHandle) -> Result<Vec<ModuleView>, String> {
    run(app, planning::modules).await
}

#[tauri::command]
async fn event_detail(app: AppHandle, id: i64) -> Result<EventDetail, String> {
    run(app, move |c| planning::event_detail(c, id)).await
}

#[tauri::command]
async fn advice(app: AppHandle, start: String) -> Result<Advice, String> {
    let start = parse_date(&start)?;
    let rules = settings::load();
    run(app, move |c| planning_core::advice::gather(c, start, &rules)).await
}

/// `dry_run` is true unless the UI asks for the real write after the user accepted.
#[tauri::command]
async fn register(
    app: AppHandle,
    id: i64,
    slot: Option<i64>,
    dry_run: bool,
    allow_overlap: bool,
) -> Result<ActionResult, String> {
    run(app, move |c| planning::register(c, id, slot, REASON, allow_overlap, dry_run)).await
}

#[tauri::command]
async fn unregister(app: AppHandle, id: i64, dry_run: bool) -> Result<ActionResult, String> {
    run(app, move |c| planning::unregister(c, id, REASON, dry_run)).await
}

/// An error, not the defaults, when planning_app.json exists but cannot be read: the UI says so,
/// and nothing saves the defaults over the user's rules.
#[tauri::command]
fn get_settings() -> Result<Settings, String> {
    settings::try_load()
}

#[tauri::command]
fn save_settings(new_settings: Settings) -> Result<(), String> {
    settings::save(&new_settings)
}

#[tauri::command]
fn get_refused() -> Vec<i64> {
    settings::load_refused()
}

#[tauri::command]
fn set_refused(ids: Vec<i64>) -> Result<(), String> {
    settings::save_refused(&ids)
}

/// Everyone registered to an event (always fresh), followed people first.
/// Other students' names: shown in the app only, never sent to the MCP server or the agent.
#[tauri::command]
async fn event_attendees(app: AppHandle, id: i64) -> Result<Vec<Person>, String> {
    let people = settings::load().people;
    let list = run(app.clone(), move |c| attendees::attendees(c, id, &people)).await?;
    lock(&app.state::<AttendeeCache>().0).insert(id, (Instant::now(), list.clone()));
    Ok(list)
}

/// Attendee lists of `ids`: from the 10-minute cache, the others read `MAX_PARALLEL` at a time
/// (and cached). An event whose list cannot be read is left out; the first error comes along.
async fn attendee_lists(
    app: &AppHandle,
    ids: Vec<i64>,
    people: &[String],
) -> Result<(Vec<(i64, Vec<Person>)>, Option<String>), String> {
    let mut lists: Vec<(i64, Vec<Person>)> = vec![];
    let mut missing = vec![];
    {
        let state = app.state::<AttendeeCache>();
        let cache = lock(&state.0);
        for id in ids {
            match cache.get(&id).filter(|(at, _)| at.elapsed() < ATTENDEES_TTL) {
                Some((_, l)) => lists.push((id, l.clone())),
                None => missing.push(id),
            }
        }
    }
    let mut first_error = None;
    if !missing.is_empty() {
        let followed = people.to_vec();
        let read = run(app.clone(), move |c| {
            Ok(parallel(&missing, MAX_PARALLEL, |&id| (id, attendees::attendees(c, id, &followed))))
        })
        .await?;
        let state = app.state::<AttendeeCache>();
        let mut cache = lock(&state.0);
        for (id, list) in read {
            match list {
                Ok(l) => {
                    cache.insert(id, (Instant::now(), l.clone()));
                    lists.push((id, l));
                }
                Err(e) => {
                    first_error.get_or_insert(e);
                }
            }
        }
    }
    Ok((lists, first_error))
}

/// For each event, the full names of the followed people registered to it (events without any are left out).
/// An event whose list cannot be read is skipped (this information is optional).
#[tauri::command]
async fn followed_in(app: AppHandle, ids: Vec<i64>) -> Result<HashMap<i64, Vec<String>>, String> {
    let people = settings::load().people;
    if people.is_empty() {
        return Ok(HashMap::new());
    }
    let ids: Vec<i64> = ids.into_iter().take(150).collect();
    let (lists, first_error) = attendee_lists(&app, ids, &people).await?;
    // Nothing could be read at all (offline, session expired): say so rather than "nobody".
    if let Some(e) = first_error.filter(|_| lists.is_empty()) {
        return Err(e);
    }
    Ok(lists
        .into_iter()
        .filter_map(|(id, list)| {
            let names: Vec<String> = list
                .iter()
                // Recomputed from the current rules: the cache may predate a follow / unfollow.
                .filter(|p| attendees::is_followed(p, &people))
                .map(|p| format!("{} {}", p.firstname, p.lastname))
                .collect();
            (!names.is_empty()).then_some((id, names))
        })
        .collect())
}

/// More activities than this in one period: too many requests to rebuild a schedule (a month of
/// my cursus is about 110).
const MAX_SCHEDULE_EVENTS: usize = 400;

/// The activities of a followed person over a period. The API refuses another student's planning
/// (`student=<login>`: 403), so it is rebuilt from the attendee lists of my own cursus and semester:
/// those of other cursus answer 403 too, so their activities elsewhere cannot be seen.
/// Only for someone both followed and ticked in the rules. Like every attendee list, it stays in
/// the app: never saved to disk, never sent to the MCP server or the agent.
#[tauri::command]
async fn person_week(app: AppHandle, name: String, start: String, end: String) -> Result<Vec<WeekItem>, String> {
    let rules = settings::load();
    if !rules::schedule_allowed(&rules, &name) {
        return Err("Cet emploi du temps n'est pas coché dans Règles.".into());
    }
    let (start, end) = (parse_date(&start)?, parse_date(&end)?);
    let events = run(app.clone(), move |c| planning::list_events(c, start, end)).await?;
    if events.len() > MAX_SCHEDULE_EVENTS {
        return Err("Période trop longue pour reconstituer un emploi du temps : choisis au plus un mois.".into());
    }
    let ids = events.iter().map(|e| e.id).collect();
    let (lists, first_error) = attendee_lists(&app, ids, &rules.people).await?;
    if let Some(e) = first_error.filter(|_| lists.is_empty()) {
        return Err(e);
    }
    let who = [name];
    let theirs: std::collections::HashSet<i64> = lists
        .iter()
        .filter(|(_, list)| list.iter().any(|p| attendees::is_followed(p, &who)))
        .map(|(id, _)| *id)
        .collect();
    events
        .into_iter()
        .filter(|e| theirs.contains(&e.id))
        .map(|event| {
            let rule = rules::classify(&event.title, parse_any(&event.start)?, &rules);
            Ok(WeekItem { event, rule })
        })
        .collect()
}

/// The activities of a promotion listed in the rules ("cursusCode:promotion"), from the
/// `promotions` filter of `/events`. Who attends them cannot be read (403 outside my cursus).
#[tauri::command]
async fn promotion_week(app: AppHandle, promotion: String, start: String, end: String) -> Result<Vec<WeekItem>, String> {
    let rules = settings::load();
    if !rules::promotion_allowed(&rules, &promotion) {
        return Err("Cette promotion n'est pas dans tes règles.".into());
    }
    let (start, end) = (parse_date(&start)?, parse_date(&end)?);
    run(app, move |c| {
        planning::list_promotion_events(c, start, end, &promotion)?
            .into_iter()
            .map(|event| {
                let rule = rules::classify(&event.title, parse_any(&event.start)?, &rules);
                Ok(WeekItem { event, rule })
            })
            .collect()
    })
    .await
}

/// Forgets the short read cache of the client (manual refresh: the user wants fresh data).
#[tauri::command]
async fn clear_cache(app: AppHandle) -> Result<(), String> {
    run(app, |c| {
        c.clear_cache();
        Ok(())
    })
    .await
}

/// On the desktop, writes are off unless the app is launched with EPIPLAN_ENABLE_WRITES=1 (the
/// same kill switch as the MCP). Android turns them on at startup (`setup`).
#[tauri::command]
fn writes_enabled() -> bool {
    planning::writes_enabled()
}

/// Opens an address in the default browser, as one argument (no shell). Callers check the address
/// first: `teams::open_microsoft_url` against its list, `mouli::open_project_file` a signed link.
#[cfg(desktop)]
fn open_in_browser(_app: &AppHandle, url: &str) -> Result<(), String> {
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
    // XWayland is for the popups only: a browser started from here stays native Wayland.
    if reminder::forced_x11() {
        cmd.env_remove("GDK_BACKEND");
    }
    cmd.arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Android: the system picks the app for the address (browser, Teams, PDF viewer).
#[cfg(mobile)]
fn open_in_browser(app: &AppHandle, url: &str) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[cfg(desktop)]
/// Launched at login with `--hidden`: the window stays hidden, only the tray icon shows.
const HIDDEN_FLAG: &str = "--hidden";

#[cfg(desktop)]
/// Event the frontend listens to: the tray's "Actualiser" runs the same refresh as Ctrl R.
const REFRESH_EVENT: &str = "tray-refresh";

#[cfg(desktop)]
/// Closing the window should end dev runs and terminal launches, not leave the shell waiting.
fn quits_on_close() -> bool {
    use std::io::IsTerminal;
    cfg!(debug_assertions) || std::io::stdout().is_terminal() || std::io::stderr().is_terminal()
}

#[cfg(mobile)]
fn show_main(_app: &AppHandle) {}

#[cfg(desktop)]
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg(desktop)]
fn toggle_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false) {
            let _ = w.hide();
        } else {
            show_main(app);
        }
    }
}

#[cfg(desktop)]
/// Tray icon: the app keeps running (watcher, notifications, reminders) while the window is hidden.
fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Ouvrir Epiplan", true, None::<&str>)?;
    let refresh = MenuItem::with_id(app, "refresh", "Actualiser", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &refresh, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Epiplan")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "refresh" => {
                let _ = app.emit(REFRESH_EVENT, ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        // Not emitted on Linux (StatusNotifierItem): there, any click opens the menu.
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn launch() {
    #[cfg(desktop)]
    reminder::prefer_x11();
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        // A second launch focuses the existing window instead of opening another one
        // (two windows would poll my.epitech.eu twice and send every notification twice).
        // A second `--hidden` launch (autostart while already running) leaves it as it is.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|a| a == "--preview-reminder") {
                reminder::preview_from_args(app, &args);
            } else if args.iter().any(|a| a == "--preview-teams") {
                reminder::preview_teams_from_args(app, &args);
            } else if !args.iter().any(|a| a == HIDDEN_FLAG) {
                show_main(app);
            }
        }))
        // Remembers size, position and maximised state between launches. Not visibility: the
        // window starts hidden (config) and setup shows it unless `--hidden`.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .with_filter(|label| !label.starts_with(reminder::LABEL_PREFIX))
                .build(),
        );
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_opener::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(login::init());
    let builder = builder
        .plugin(tauri_plugin_notification::init())
        .manage(Shared::default())
        .manage(login::LoginState::default())
        .manage(AttendeeCache::default())
        .manage(reminder::Current::default())
        .invoke_handler(tauri::generate_handler![
            profile,
            week,
            modules,
            event_detail,
            advice,
            register,
            unregister,
            get_settings,
            save_settings,
            get_refused,
            set_refused,
            writes_enabled,
            event_attendees,
            followed_in,
            person_week,
            promotion_week,
            clear_cache,
            login::login,
            login::logout,
            login::auth_status,
            reminder::show_reminder,
            reminder::reminder_data,
            reminder::close_reminder,
            reminder::open_from_reminder,
            reminder::set_popups_enabled,
            reminder::fold_reminder,
            reminder::close_teams_popup,
            reminder::open_teams_from_popup,
            autostart::autostart_state,
            autostart::set_autostart,
            teams::teams_status,
            teams::teams_set_app,
            teams::teams_login_start,
            teams::teams_login_poll,
            teams::teams_logout,
            teams::teams_teams,
            teams::teams_channels,
            teams::teams_select,
            teams::teams_set_relay,
            teams::teams_request_relay,
            teams::teams_set_todo,
            teams::teams_posts,
            teams::teams_auto,
            teams::teams_primary_channel,
            teams::open_microsoft_url,
            mouli::mouli_results,
            mouli::mouli_run,
            mouli::mouli_history,
            mouli::projects,
            mouli::project_detail,
            mouli::project_file,
            mouli::open_project_file,
            workspace::workspace_config,
            workspace::set_workspace_config,
            workspace::workspace_overview,
            workspace::check_archives,
            workspace::archive_project,
            workspace::clone_project,
            workspace::project_git,
            workspace::open_repo,
        ])
        .setup(|app| {
            #[cfg(desktop)]
            {
                build_tray(app.handle())?;
                let args: Vec<String> = std::env::args().collect();
                if !args.iter().any(|a| a == HIDDEN_FLAG || a == "--preview-reminder" || a == "--preview-teams") {
                    show_main(app.handle());
                }
                reminder::preview_from_args(app.handle(), &args);
                reminder::preview_teams_from_args(app.handle(), &args);
            }
            // No ~/.config on Android: the same files (tokens.json, rules, audit.jsonl) go to the
            // app's private data folder. Registrations are on, as the user chose for the phone;
            // the per-launch budget and the audit log stay.
            #[cfg(mobile)]
            {
                let dir = app.path().app_data_dir()?.join("epiplan");
                std::fs::create_dir_all(&dir)?;
                planning_core::client::set_config_dir(dir);
                planning::enable_writes();
            }
            Ok(())
        });
    // Normally closing the window hides it: the webview (and its watcher) keeps running.
    // From a terminal (or `tauri dev`), quit instead so the shell command ends. "Quitter" still quits.
    #[cfg(desktop)]
    let builder = builder.on_window_event(|window, event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            if window.label() == "main" {
                if quits_on_close() {
                    window.app_handle().exit(0);
                } else {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        }
    });
    builder
        .run(tauri::generate_context!())
        .expect("error while running Epiplan");
}
