// Mirrors the camelCase JSON of planning-core (crates/planning-core/src).

export interface ModuleRef {
  unitInstanceId: number;
  code: string;
  name: string;
}

export interface Seats {
  registered: number;
  max: number | null;
  full: boolean;
}

export interface EventView {
  id: number;
  title: string;
  module: ModuleRef;
  start: string; // local ISO, e.g. 2026-10-27T13:00+01:00
  end: string;
  registered: boolean;
  registrationClosesAt: string;
  registrationOpen: boolean;
  seats: Seats;
  usesSlots: boolean;
  slotsCount: number;
  isExam: boolean;
}

export interface Classification {
  hidden: boolean;
  reason: string;
  recommended: boolean;
  people: string[];
}

/** An activity of the week with what the rules say about it. */
export interface WeekItem {
  event: EventView;
  rule: Classification;
}

export interface ModuleView {
  unitInstanceId: number;
  unitCode: string;
  name: string;
  registered: boolean;
  registrationClosesAt: string;
  registrationOpen: boolean;
}

export interface SlotView {
  id: number;
  start: string;
  end: string;
  taken: boolean;
  mine: boolean;
  /** Free but not open yet: slots fill in order and an earlier block still has room. */
  locked: boolean;
}

export interface EventDetail {
  event: EventView;
  description: string;
  slots: SlotView[];
  moduleRegistered: boolean;
}

export interface Conflict {
  id: number;
  title: string;
  start: string;
}

export interface ActionResult {
  ok: boolean;
  dryRun: boolean;
  error: string | null;
  conflicts: Conflict[] | null;
  would: Record<string, unknown> | null;
  done: Record<string, unknown> | null;
}

export interface Pick {
  ev: EventView;
  score: number;
  reasons: string[];
  recommended: boolean;
}

export interface SkipCount {
  reason: string;
  count: number;
}

export interface ModuleAdvice {
  module: ModuleView;
  days: number;
  matches: number;
  urgent: boolean;
}

export interface Advice {
  picks: Pick[];
  skipped: SkipCount[];
  modules: ModuleAdvice[];
}

export interface Settings {
  always: string[];
  people: string[];
  never: string[];
  noWeekends: boolean;
  earliestHour: number;
  latestHour: number;
  maxOptionalPerDay: number;
  avoidOverlaps: boolean;
  alertDays: number;
  /** Followed people whose schedule can be shown in Semaine (app only, not in rules.md). */
  schedules: string[];
  /** Promotions whose planning can be shown in Semaine, as "cursusCode:promotion". */
  promotions: string[];
}

export interface Profile {
  login: string;
  firstname: string;
  lastname: string;
  cursus: string;
  semester: number;
  cursusSchoolYear: number;
}

/** Someone registered to an event (shown in the app only, never sent to the agent). */
export interface Person {
  firstname: string;
  lastname: string;
  login: string;
  slot: string | null;
  me: boolean;
  followed: boolean;
}

/* ───────────── Moulinette and projects (planning-core mouli.rs, projects.rs) ───────────── */

export interface TestCounts {
  passed: number;
  total: number;
  /** One decimal; null when the run has no test (delivery error…). */
  percent: number | null;
  crashed: number;
  mandatoryFailed: number;
}

export interface CodingStyle {
  /** Errors by severity, lowercased API names: `major`, `minor`, `info`. */
  counts: Record<string, number>;
  penalty: number | null;
  tooManyErrors: boolean;
}

export interface Coverage {
  linesPercent: number | null;
  branchesPercent: number | null;
  linesCovered: number | null;
  linesTotal: number | null;
  branchesCovered: number | null;
  branchesTotal: number | null;
}

/** One moulinette run as listed. Only the size of my group, never who is in it. */
export interface RunSummary {
  runId: number;
  projectInstanceId: number | null;
  project: string;
  slug: string;
  unit: string;
  year: number | null;
  date: string | null;
  kind: string | null;
  commit: string | null;
  groupSize: number | null;
  tests: TestCounts;
  prerequisitesMark: number | null;
  failureFlags: string[];
  codingStyle: CodingStyle | null;
  coverage: Coverage | null;
}

export interface TestView {
  name: string;
  passed: boolean;
  crashed: boolean;
  skipped: boolean;
  mandatory: boolean;
  comment: string | null;
}

export interface SkillView {
  name: string;
  passed: number;
  total: number;
  crashed: number;
  mandatoryFailed: number;
  /** Empty when the API only gives the counts. */
  tests: TestView[];
}

export interface StyleRule {
  severity: string;
  rule: string;
  count: number;
}

export interface RunDetail {
  run: RunSummary;
  skills: SkillView[];
  styleRules: StyleRule[];
  deliveryError: string | null;
  bannedFunctions: string[];
  poolTrace: string | null;
  staticTrace: string | null;
}

export interface ProjectView {
  id: number;
  name: string;
  unitCode: string;
  unitName: string | null;
  start: string | null;
  end: string | null;
  registrationCloses: string | null;
  group: { size: number | null; min: number | null; max: number | null };
  repoEnabled: boolean;
  lastRun: RunSummary | null;
  /** My group's repository (from `repoLink`); may name whoever created it: never saved to disk. */
  repo: RepoLinks | null;
}

export interface RepoLinks {
  /** https://github.com/Org/repo */
  web: string;
  /** git@github.com:Org/repo.git */
  ssh: string;
  https: string;
  name: string;
}

export interface ActivityView {
  name: string;
  start: string | null;
  end: string | null;
  mandatory: boolean;
  status: string | null;
  eventId: number | null;
}

export interface FileEntry {
  path: string;
  mime: string | null;
  size: number | null;
}

export interface Quota {
  remaining: number | null;
  total: number | null;
  consumed: number | null;
  lastDelivery: { commit: string | null; branch: string | null; pushed: string | null } | null;
}

export interface ProjectDetail {
  project: ProjectView;
  slug: string | null;
  year: number | null;
  description: string | null;
  iAmLeader: boolean | null;
  activities: ActivityView[];
  files: FileEntry[];
  quota: Quota | null;
  /** Start of the defense, if the project has one. */
  defense: string | null;
  /** 18:00 (Paris) on the defense day: from then on the folder can go to the archive. */
  archivableAt: string | null;
}

/** A subject file: its text, or `openable` for a PDF opened in the browser. */
export interface ProjectFile {
  path: string;
  text: string | null;
  truncated: boolean;
  mime: string | null;
  openable: boolean;
  reason: string | null;
}

/* ───────────── Project folders on this computer (planning-core workspace.rs) ───────────── */

export interface WorkspaceConfig {
  /** As typed, e.g. "~/Documents/epitech"; null until chosen. */
  root: string | null;
  archive: string;
  autoArchive: boolean;
}

export interface LocalProject {
  projectId: number | null;
  path: string;
  /** Relative to the projects folder, or to the archive folder when archived. */
  rel: string;
  remote: string | null;
  archived: boolean;
}

export interface Overview {
  config: WorkspaceConfig;
  /** The projects folder, expanded; null when not chosen or missing. */
  root: string | null;
  local: LocalProject[];
  /** Where a project can be cloned ("" = the projects folder itself). */
  folders: string[];
}

export interface GitState {
  dirty: boolean;
  upstream: boolean;
  unpushed: number | null;
}

export interface ArchiveEvent {
  projectId: number;
  name: string;
  rel: string;
  defense: string;
  /** archived: moved now; blocked: something is not pushed; due: automatic archiving is off. */
  state: "archived" | "blocked" | "due";
  git: GitState | null;
  to: string | null;
  error: string | null;
}
