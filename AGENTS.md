# AGENTS.md

Epiplan — a Tauri 2 + React 19 app for the my.epitech.eu planning (Epitech), desktop and Android:
weekly grid, registration advice, moulinette (exams), Teams announcements, project archiving.
French UI. Rust crate `planning-app` (lib `planning_app_lib`), npm package `planning`, Tauri identifier
`local.planning.Planning` (Android: `io.github.luckythecookie.epiplan`, `tauri.android.conf.json`).
Companion to the Python `epiplan` tools (same `~/.config/epiplan/` files and token file).
This repo (LuckyTheCookie/epiplan-android) follows LriMathis/planning-app as `upstream`.

## Commands

| What | Command |
|---|---|
| Dev (hot reload) | `npm ci` then `npx tauri dev` |
| Frontend only | `npm run dev` (vite, port 1420) |
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` (oxlint) |
| Frontend tests | `npm test` (vitest) |
| Everything | `npm run check` = `tsc --noEmit && oxlint src && vitest run && cargo test -p planning-core` |
| Build | `npm run build`, `npx tauri build` (bundles), `npx tauri build --no-bundle` |
| Rust tests/lint | `cargo test -p planning-core`, `cargo clippy` (workspace: `src-tauri`, `crates/planning-core`) |
| Core debugging | `crates/planning-core/examples/`: `dryrun` (advice dry-run), `readcheck` (network read-only sweep) |
| Popups dev | app flags `--preview-reminder`, `--preview-teams`; `--hidden` = tray only |
| Android | `JAVA_HOME` = JDK 21, `NDK_HOME` = NDK 29; `npx tauri android dev`, `npx tauri android build --apk` (signing: README) |

## Architecture

| Path | Role |
|---|---|
| `src-tauri/src/lib.rs` | Thin `#[tauri::command]` wrappers (all listed in `invoke_handler`), tray icon, single instance, close-to-tray (`#[cfg(desktop)]`), Android setup (`#[cfg(mobile)]`: config dir, writes on). `main.rs` only calls `launch()`. `mod` files: `login.rs`, `mouli.rs`, `teams.rs`, `workspace.rs`, `reminder.rs`, `autostart.rs`. No business logic. |
| `src-tauri/gen/android` | Android project (committed). `LoginPlugin.kt`: the Android sign-in WebView (no JS interface, sentinel URL caught in its `WebViewClient`); `MainActivity.kt`: system bar insets. |
| `crates/planning-core` | The engine (Rust only; it shares the `~/.config/epiplan/` files with the Python MCP server, not code). Modules: `client` (HTTP + tokens.json, TTL cache), `planning` (advice, write gate), `settings`/`rules`, `files`, `projects`, `mouli`, `teams`, `workspace`, `attendees`, `parallel`, `advice`. |
| `src/lib/*.ts` | UI logic without React rendering: `api.ts` (invoke wrapper), `cache.ts`, `watcher.ts` (notifications/reminders/archiving), `errors.ts`, `types.ts`, `format/period/layout/now/shortcuts/promotions/followed/prefs/teams/mouli/slots/twins/text/markdown/colors/notify`. |
| `src/pages` | Inbox (Propositions), Week, Modules, Teams, Mouli, Projects, Rules, Settings — the 8 sidebar pages of `NAV` (`Sidebar.tsx`), routed by `App.tsx`. |
| `src/components` | `PlanningCalendar` (week and month grids, made in house), `Palette` (Ctrl K), `Sidebar` (NAV), `ReminderPopup`/`TeamsPopup` (popup window), `EventDialog`, `ui.tsx` (building blocks on HeroUI). |
| `~/.config/epiplan/` | `tokens.json` (0600, shared with Python tools), `planning_app.json` + `rules.md` (same files as the Python app), `refused.json`, `teams.json`, `workspace.json`, `audit.jsonl`. Display prefs live in the webview's localStorage. |

Data flow: pages → `api.ts` invoke → Tauri command → `planning-core` → my.epitech.eu. Every invoke is
wrapped in `frenchError`. TS types mirror the core's camelCase JSON (`src/lib/types.ts`).

## Conventions & pitfalls

- **Error strings**: planning-core errors are English (shared with the MCP server); `src/lib/errors.ts`
  rewrites them for the French UI. New user-facing error → add a rule there, do not translate in Rust.
- **Atomic writes**: all file writes go through `files::write_atomic` (temp + rename, `private` = 0600
  from creation, symlinks canonicalized). `settings.rs` never overwrites an invalid settings file.
- **Write gate**: registrations are dry-run unless `EPIPLAN_ENABLE_WRITES=1` (Android: `planning::enable_writes()` at startup); budget `EPIPLAN_MAX_WRITES`
  (default 5/run); every write logged to `audit.jsonl`. Do not remove the gate.
- **Android**: `src/lib/platform.ts` (`isAndroid`) hides desktop-only UI; Rust gates with `#[cfg(desktop)]` / `#[cfg(mobile)]`.
  `config_dir()` is the app data folder there (`client::set_config_dir`). my.epitech.eu never loads in a Tauri webview.
- **Other students' names are desktop-only**: never sent to the MCP server or an agent, never written to disk (privacy).
- **Look**: HeroUI v3 (`@heroui/react`, `@heroui/styles`) on React Aria, lucide-react icons, Inter bundled locally
  (`@fontsource-variable/inter`, no CDN). Every theme sets source tokens `--t-*` in `index.css`, mapped once onto
  HeroUI's variables; `contrast.test.ts` checks the text tokens. HeroUI's `Button` drops `title`: `ui.tsx` sets it.
- **Lint**: oxlint ignores `dist`, `target`, `src-tauri`; ARIA roles on `<button>` (radio, switch) follow
  the W3C model and stay allowed; reload-in-effect and the `version` dependency are intentional.
- **Naming**: Rust/comments English, UI strings French, tests next to the code (`*.test.ts`, `tests.rs`).
- **Cache**: `cache.ts` serves the last value per (key, version); refreshes bump `version`; old values
  stay visible while new ones load (no flash). Persisted subset goes to localStorage.
- **Stack**: React 19, Tauri 2, HeroUI 3, Tailwind 4, Vite 8, Vitest 5, oxlint, TS 7.

## Gotchas

- Panics are intentionally not `panic=abort` so poisoned locks recover (`lock()` clears poison).
- Popup window placement: X11/Windows/macOS place themselves; Wayland needs Hyprland rules or XWayland.
- Times are already Paris-local; `hm()` slices the ISO string, never `Date`.
