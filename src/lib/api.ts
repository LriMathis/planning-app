import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { frenchError } from "./errors";
import type {
  ActionResult,
  Advice,
  EventDetail,
  ModuleView,
  Person,
  Profile,
  ArchiveEvent,
  GitState,
  Overview,
  ProjectDetail,
  ProjectFile,
  ProjectView,
  RunDetail,
  RunSummary,
  Settings,
  WeekItem,
  WorkspaceConfig,
} from "./types";

/** Every failure reaches the UI as a French sentence (see errors.ts). */
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await tauriInvoke<T>(cmd, args);
  } catch (e) {
    throw frenchError(e);
  }
}

const translated = (r: ActionResult): ActionResult => (r.error ? { ...r, error: frenchError(r.error) } : r);

/** An activity reminder popup (src-tauri/src/reminder.rs). `id` 0: the settings' preview. */
export interface Reminder {
  kind: "activity";
  style: ReminderStyle;
  id: number;
  title: string;
  module: string;
  start: string;
  end: string;
  slot: boolean;
  leave: boolean;
  /** The app's theme: the popup draws itself with it. */
  theme?: string;
}
/** A new post, as the Teams popup shows it. */
export interface TeamsMessage {
  id: string;
  author: string;
  channel: string;
  /** Plain text, already shortened. */
  preview: string;
  created: string;
  bannerTitle: string | null;
  bannerColor: string | null;
}
/** New posts of the followed channel(s) in the same popup window, newest first. */
export interface TeamsAlert {
  kind: "teams";
  style: ReminderStyle;
  messages: TeamsMessage[];
  /** The app's theme: the popup draws itself with it. */
  theme?: string;
}
export type Popup = Reminder | TeamsAlert;
export interface Named {
  id: string;
  name: string;
}
export interface TeamsStatus {
  clientId: string;
  tenantId: string;
  signedIn: boolean;
  account: string | null;
  team: Named | null;
  channel: Named | null;
  relayConfigured: boolean;
  useTodo: boolean;
}
export interface DeviceCode {
  userCode: string;
  verificationUri: string;
  deviceCode: string;
  interval: number;
  expiresIn: number;
}
export type LoginPoll = { state: "pending" } | { state: "done"; account: string | null } | { state: "failed"; error: string };
export type AutoPick = { state: "picked"; team: Named; channel: Named } | { state: "choose"; teams: Named[] };
/** A post of the followed Teams channel, its text as a small Markdown subset (see lib/markdown). */
export interface TeamsPost {
  id: string;
  author: string;
  /** Which followed channel this came from, when more than one is configured (relay only). */
  channel: string | null;
  subject: string | null;
  text: string;
  created: string;
  url: string | null;
  replies: number | null;
  /** An announcement's banner (relay only): a title and Teams' own colour theme name, never a photo. */
  bannerTitle: string | null;
  bannerColor: string | null;
  /** A real uploaded banner photo's Graph URL, when there is one — not fetchable without the
   * admin-gated ChannelMessage.Read.All, so the app shows a placeholder instead of the image. */
  bannerImageUrl: string | null;
}
export type ReminderStyle = "island" | "card" | "center";

// One typed wrapper per Rust command (src-tauri/src/main.rs).
export const api = {
  profile: () => invoke<Profile>("profile"),
  week: (start: string, end: string) => invoke<WeekItem[]>("week", { start, end }),
  modules: () => invoke<ModuleView[]>("modules"),
  eventDetail: (id: number) => invoke<EventDetail>("event_detail", { id }),
  advice: (start: string) => invoke<Advice>("advice", { start }),
  register: (id: number, slot: number | null, dryRun: boolean, allowOverlap = false) =>
    invoke<ActionResult>("register", { id, slot, dryRun, allowOverlap }).then(translated),
  unregister: (id: number, dryRun: boolean) => invoke<ActionResult>("unregister", { id, dryRun }).then(translated),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { newSettings: settings }),
  getRefused: () => invoke<number[]>("get_refused"),
  setRefused: (ids: number[]) => invoke<void>("set_refused", { ids }),
  writesEnabled: () => invoke<boolean>("writes_enabled"),
  eventAttendees: (id: number) => invoke<Person[]>("event_attendees", { id }),
  /** Activities of a followed person ticked in Règles, rebuilt from the attendee lists of every cursus. */
  personWeek: (name: string, start: string, end: string) => invoke<WeekItem[]>("person_week", { name, start, end }),
  /** Activities of a promotion listed in Règles ("cursusCode:promotion"). */
  promotionWeek: (promotion: string, start: string, end: string) =>
    invoke<WeekItem[]>("promotion_week", { promotion, start, end }),
  /** Followed people per event id (events without any are absent). */
  followedIn: (ids: number[]) => invoke<Record<string, string[]>>("followed_in", { ids }),
  /** Drops the backend's short read cache (before a refresh). */
  clearCache: () => invoke<void>("clear_cache"),
  /** Opens the my.epitech.eu sign-in window; resolves once signed in (src-tauri/src/login.rs). */
  login: () => invoke<void>("login"),
  /** Forgets the tokens and the Microsoft session of the sign-in window. */
  logout: () => invoke<void>("logout"),
  /** Whether there are tokens at all (no network). */
  authStatus: () => invoke<{ signedIn: boolean }>("auth_status"),
  showReminder: (reminder: Popup) => invoke<void>("show_reminder", { reminder }),
  reminderData: () => invoke<Popup | null>("reminder_data"),
  closeReminder: () => invoke<void>("close_reminder"),
  openFromReminder: (id: number) => invoke<void>("open_from_reminder", { id }),
  foldReminder: (folded: boolean) => invoke<void>("fold_reminder", { folded }),
  setPopupsEnabled: (enabled: boolean) => invoke<void>("set_popups_enabled", { enabled }),
  /** Closes the popup only when it shows Teams messages (the Teams page was opened). */
  closeTeamsPopup: () => invoke<void>("close_teams_popup"),
  openTeamsFromPopup: () => invoke<void>("open_teams_from_popup"),
  teamsStatus: () => invoke<TeamsStatus>("teams_status"),
  teamsSetApp: (clientId: string, tenantId: string) => invoke<void>("teams_set_app", { clientId, tenantId }),
  teamsLoginStart: () => invoke<DeviceCode>("teams_login_start"),
  teamsLoginPoll: (deviceCode: string) => invoke<LoginPoll>("teams_login_poll", { deviceCode }),
  teamsLogout: () => invoke<void>("teams_logout"),
  teamsTeams: () => invoke<Named[]>("teams_teams"),
  teamsChannels: (teamId: string) => invoke<Named[]>("teams_channels", { teamId }),
  teamsSelect: (team: Named | null, channel: Named | null) => invoke<void>("teams_select", { team, channel }),
  teamsSetRelay: (relayUrl: string | null) => invoke<void>("teams_set_relay", { relayUrl }),
  /** Asks the shared relay for this student's own key and saves the URL it returns. */
  teamsRequestRelay: () => invoke<void>("teams_request_relay"),
  teamsSetTodo:(enabled: boolean) => invoke<void>("teams_set_todo", { enabled }),
  teamsPosts: () => invoke<TeamsPost[]>("teams_posts"),
  teamsAuto: () => invoke<AutoPick>("teams_auto"),
  teamsPrimaryChannel: (teamId: string) => invoke<Named>("teams_primary_channel", { teamId }),
  openMicrosoftUrl: (url: string) => invoke<void>("open_microsoft_url", { url }),
  /** Latest moulinette run of each project this year, newest first. Read only: no command launches a run. */
  mouliResults: () => invoke<RunSummary[]>("mouli_results"),
  mouliRun: (projectInstanceId: number, runId: number) => invoke<RunDetail>("mouli_run", { projectInstanceId, runId }),
  /** Every run of a project, oldest first. */
  mouliHistory: (year: number, unit: string, slug: string) => invoke<RunSummary[]>("mouli_history", { year, unit, slug }),
  projects: () => invoke<ProjectView[]>("projects"),
  projectDetail: (id: number) => invoke<ProjectDetail>("project_detail", { id }),
  projectFile: (id: number, path: string) => invoke<ProjectFile>("project_file", { id, path }),
  /** Opens a subject PDF in the browser; Rust reads and checks the link itself. */
  openProjectFile: (id: number, path: string) => invoke<void>("open_project_file", { id, path }),
  workspaceConfig: () => invoke<WorkspaceConfig>("workspace_config"),
  /** Checked in Rust: the folder must exist, the archive be a plain name. Returns what was saved. */
  setWorkspaceConfig: (config: WorkspaceConfig) => invoke<WorkspaceConfig>("set_workspace_config", { config }),
  /** My project folders on this computer, matched to the projects by their GitHub remote. */
  workspaceOverview: () => invoke<Overview>("workspace_overview"),
  /** Archives the projects whose defense is over (when set so and nothing is unpushed). */
  /** `force`: "Archiver maintenant" in the settings, even with automatic archiving off. */
  checkArchives: (force = false) => invoke<ArchiveEvent[]>("check_archives", { force }),
  archiveProject: (id: number, allowUnpushed: boolean) => invoke<string>("archive_project", { id, allowUnpushed }),
  /** `git clone` of my group's repository into a folder of the projects folder ("" = its root). */
  cloneProject: (id: number, folder: string, https: boolean) => invoke<string>("clone_project", { id, folder, https }),
  projectGit: (id: number) => invoke<GitState | null>("project_git", { id }),
  openRepo: (id: number) => invoke<void>("open_repo", { id }),
  autostartState: () => invoke<{ supported: boolean; enabled: boolean; hyprland: boolean }>("autostart_state"),
  setAutostart: (enabled: boolean) => invoke<void>("set_autostart", { enabled }),
};
