import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAndroid, RETRY } from "../lib/platform";
import { ChevronLeft, ChevronRight, Clock, Layers, RefreshCw, Search, SlidersHorizontal, Sparkles, Users, X } from "lucide-react";
import { api } from "../lib/api";
import { prefetch, useCached, usePeek } from "../lib/cache";
import { activityKind, moduleColor } from "../lib/colors";
import {
  addDays,
  dayKey,
  hm,
  isoWeek,
  longDay,
  minutesOf,
  upcomingMonday,
  rangeLabel,
  ymd,
} from "../lib/format";
import { sameName, useFollowed, type FollowedMap } from "../lib/followed";
import { newestFirst, runTone, viewOfRun, type MouliView } from "../lib/mouli";
import { useNow } from "../lib/now";
import { useMySlots, withMySlot } from "../lib/slots";
import { usePrefs } from "../lib/prefs";
import { matchesAll } from "../lib/text";
import type { Advice, EventView, ModuleRef, RunSummary, Settings, WeekItem } from "../lib/types";
import { statusOf } from "../components/EventDialog";
import { CalendarLegend, PlanningCalendar, type CalendarView } from "../components/PlanningCalendar";
import type { Page } from "../components/Sidebar";
import { periodOf } from "../lib/period";
import { promotionLabel } from "../lib/promotions";
import {
  Avatar,
  Button,
  Empty,
  Eyebrow,
  IconTile,
  Kbd,
  ModuleTag,
  PeopleLine,
  Pill,
  Ring,
  SecondaryChip,
  Segmented,
  Select,
  StaleNotice,
  Switch,
} from "../components/ui";

/** One period of the planning, as stored in the page cache. */
function weekQuery(start: Date, span: number) {
  const from = ymd(start);
  const to = ymd(addDays(start, span));
  return { key: `week:${from}:${to}`, load: () => api.week(from, to) };
}

/** Longer periods are not preloaded: 3 months is several API windows. */
const PREFETCH_MAX_SPAN = 30;

const SPANS = [
  { value: 7, label: "Semaine" },
  { value: 14, label: "2 sem." },
  { value: 30, label: "Mois" },
  { value: 92, label: "3 mois" },
];

const STATUS = [
  { value: "all", label: "Tout" },
  { value: "mine", label: "Inscrites" },
  { value: "open", label: "Ouvertes" },
  { value: "reco", label: "Proposées" },
] as const;
type Status = (typeof STATUS)[number]["value"];

const MOMENTS = [
  { key: "morning", label: "Matin", test: (m: number) => m < 12 * 60 },
  { key: "afternoon", label: "Après-midi", test: (m: number) => m >= 12 * 60 && m < 18 * 60 },
  { key: "evening", label: "Soir", test: (m: number) => m >= 18 * 60 },
] as const;

type Advanced = { modules: string[]; moments: string[]; examsOnly: boolean; freeSeats: boolean; withFollowed: boolean; hideExcluded: boolean };
const NO_FILTERS: Advanced = { modules: [], moments: [], examsOnly: false, freeSeats: false, withFollowed: false, hideExcluded: true };

type Props = {
  settings: Settings;
  /** My cursus code, to name the promotions of my cursus "Promotion 2029". */
  myCursus: string | null;
  version: number;
  start: Date;
  onStart: (d: Date) => void;
  span: number;
  onSpan: (days: number) => void;
  onOpen: (id: number) => void;
  /** Show only the activities shared with this followed person (set from the sidebar or a panel). */
  focusPerson: string | null;
  onFocusPerson: (name: string | null) => void;
  onRefresh: () => void;
  /** My activities of the next 4 weeks (from the watcher), for "Prochaine activité". */
  upcoming: WeekItem[];
  onPage: (p: Page) => void;
  /** Opens a moulinette run in the Mouli page (null: its list). */
  onMouli: (view: MouliView | null) => void;
};

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) =>
  Date.parse(a.start) < Date.parse(b.end) && Date.parse(a.end) > Date.parse(b.start);


function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return match;
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function Week({ settings, myCursus, version, start, onStart, span, onSpan, onOpen, focusPerson, onFocusPerson, onRefresh, upcoming, onPage, onMouli }: Props) {
  const phone = useMedia("(max-width: 767px)");
  const period = periodOf(start, span, phone);

  // Whose planning is shown: mine, a followed person ticked in Règles, or a followed promotion.
  // Selector values: "" (mine), "person:<name>", "promo:<cursus:year>".
  const shown = (settings.schedules ?? []).filter((n) => settings.people.some((p) => sameName(p, n)));
  const promos = settings.promotions ?? [];
  const [selected, setSelected] = useState("");
  const who = selected.startsWith("person:") && shown.some((n) => sameName(n, selected.slice(7))) ? selected.slice(7) : null;
  const promo = selected.startsWith("promo:") && promos.includes(selected.slice(6)) ? selected.slice(6) : null;
  /** Whose activities the grid draws (null: mine). */
  const owner = who ?? (promo ? promotionLabel(promo, myCursus) : null);
  // Rebuilding someone's schedule reads every activity of the period: a month at most.
  const tooLong = who !== null && span > 30;

  // Weeks already seen come back without any call until the next refresh (lib/cache.ts).
  // A person's schedule is cached in memory only ("person:" is never saved to disk).
  const [from, to] = [ymd(period.from), ymd(addDays(period.from, period.days))];
  const current =
    who && !tooLong
      ? { key: `person:${who}:${from}:${to}`, load: () => api.personWeek(who, from, to) }
      : promo
        ? { key: `promo:${promo}:${from}:${to}`, load: () => api.promotionWeek(promo, from, to) }
        : weekQuery(period.from, period.days);
  const { data: loaded, error, loading, savedAt } = useCached<WeekItem[]>(current.key, version, current.load);
  // Where I have a slot, the grid and the list show my slot only, not the whole activity.
  // Not on someone else's schedule: their activity keeps its own hours, not my slot.
  const slots = useMySlots(owner === null ? loaded : undefined, version);
  const items = useMemo(() => (loaded && owner === null ? withMySlot(loaded, slots) : loaded), [loaded, slots, owner]);

  // Once this period is up to date, load the one before and the one after in the background,
  // so ← / → are instant too. Short delay: a click right after the page shows goes first.
  useEffect(() => {
    if (loading || error || span > PREFETCH_MAX_SPAN || owner) return;
    const id = window.setTimeout(() => {
      for (const n of [1, -1]) {
        const p = periodOf(period.step(n), span, phone);
        const q = weekQuery(p.from, p.days);
        prefetch(q.key, version, q.load);
      }
    }, 500);
    return () => window.clearTimeout(id);
    // `period` is derived from start, span and phone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, span, phone, version, loading, error, owner]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [adv, setAdv] = useState<Advanced>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  // ← / → change period, T today, / search, F filters (ignored while typing or with a panel open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if ((t instanceof HTMLInputElement && !["checkbox", "radio"].includes(t.type)) || t instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
      // Arrows move between tabs (period, status); a select's open list takes every key.
      if (t instanceof Element && t.closest('[role="listbox"], [role="menu"]')) return;
      if (t instanceof Element && t.closest('[role="tablist"]') && e.key.startsWith("Arrow")) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "ArrowLeft") onStart(period.step(-1));
      else if (e.key === "ArrowRight") onStart(period.step(1));
      else if (e.key.toLowerCase() === "t") onStart(upcomingMonday());
      else if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key.toLowerCase() === "f") setShowFilters((s) => !s);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, span, phone, onStart]);

  const mine = useMemo(() => (items ?? []).filter((i) => i.event.registered).map((i) => i.event), [items]);
  const followed = useFollowed((items ?? []).map((i) => i.event.id), version);
  // On someone's schedule, they are in every activity: only the others are worth showing.
  const people = useMemo(() => {
    if (!who) return followed;
    const out: typeof followed = {};
    for (const [id, names] of Object.entries(followed)) {
      const others = names.filter((n) => !sameName(n, who));
      if (others.length) out[Number(id)] = others;
    }
    return out;
  }, [followed, who]);

  const modules = useMemo(
    () =>
      [...new Map((items ?? []).map((i) => [i.event.module.code, i.event.module])).values()].sort((a, b) =>
        a.code.localeCompare(b.code),
      ),
    [items],
  );

  const visible = useMemo(() => {
    if (!items) return [];
    return items.filter(({ event: ev, rule }) => {
      if (adv.hideExcluded && rule.hidden && !ev.registered) return false;
      if (query.trim() && !matchesAll(`${ev.title} ${ev.module.code} ${ev.module.name}`, query)) return false;
      if (status === "open" && (ev.registered || !ev.registrationOpen)) return false;
      if (status === "mine" && !ev.registered) return false;
      if (status === "reco" && !rule.recommended) return false;
      if (adv.modules.length && !adv.modules.includes(ev.module.code)) return false;
      if (adv.moments.length && !MOMENTS.some((m) => adv.moments.includes(m.key) && m.test(minutesOf(ev.start)))) return false;
      if (adv.examsOnly && !ev.isExam) return false;
      if (adv.freeSeats && (ev.seats.full || !ev.registrationOpen)) return false;
      if (adv.withFollowed && !people[ev.id]) return false;
      if (focusPerson && !people[ev.id]?.some((n) => sameName(n, focusPerson))) return false;
      return true;
    });
  }, [items, query, status, adv, people, focusPerson]);

  const activeFilters =
    adv.modules.length + adv.moments.length + Number(adv.examsOnly) + Number(adv.freeSeats) + Number(adv.withFollowed) + Number(!adv.hideExcluded);
  // Overlaps with my registrations: meaningless on someone else's schedule.
  const conflicts = useCallback((ev: EventView) => !owner && !ev.registered && mine.some((m) => overlaps(m, ev)), [mine, owner]);
  const proposals = visible.filter((i) => !i.event.registered && i.rule.recommended).length;
  const withFollowedCount = visible.filter((i) => people[i.event.id]).length;

  const title = span === 7 ? `Semaine ${isoWeek(start)}` : period.label;
  const range = span === 7 ? rangeLabel(start, span) : span === 30 ? "Tout le mois" : rangeLabel(start, span);

  return (
    <div className="flex flex-col gap-4 px-4 py-4 md:px-1 md:py-1">
      <header className="flex flex-wrap items-center gap-3 px-1">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-[28px] leading-tight font-bold tracking-tight text-fg">{title}</h1>
          <p className="text-muted">
            <span className="first-letter:uppercase">{range}</span>
            {who
              ? items && !tooLong && ` · ${items.length} activité${items.length > 1 ? "s" : ""} de ${who} dans ton cursus, dont ${mine.length} avec toi`
              : promo
                ? items && ` · ${owner} : ${items.length} activité${items.length > 1 ? "s" : ""}, dont ${mine.length} avec toi`
                : items && (
                    <>
                      {` · ${mine.length} inscription${mine.length > 1 ? "s" : ""}, ${proposals} proposée${proposals > 1 ? "s" : ""}`}
                      {withFollowedCount > 0 && `, ${withFollowedCount} avec des personnes que tu suis`}
                    </>
                  )}
          </p>
          {focusPerson && (
            <p className="mt-2 inline-flex h-8 items-center gap-2 rounded-full bg-accent-soft py-0.5 pr-1 pl-1 text-[13px] font-semibold text-fg">
              <Avatar name={focusPerson} size={24} ring={false} />
              Avec {focusPerson}
              <button
                type="button"
                onClick={() => onFocusPerson(null)}
                aria-label={`Ne plus filtrer sur ${focusPerson}`}
                className="grid size-6 place-items-center rounded-full text-fg-2 hover:bg-card-3 hover:text-fg"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </p>
          )}
        </div>
        <Segmented label="Période" value={span} options={SPANS} onChange={onSpan} />
        <div className="flex items-center gap-2">
          <Button variant="outline" iconOnly title="Période précédente (←)" onClick={() => onStart(period.step(-1))}>
            <ChevronLeft className="size-[18px]" />
          </Button>
          <Button variant="outline" onClick={() => onStart(upcomingMonday())} title="Semaine en cours, ou la suivante le week-end (T)">
            Aujourd'hui
          </Button>
          <Button variant="outline" iconOnly title="Période suivante (→)" onClick={() => onStart(period.step(1))}>
            <ChevronRight className="size-[18px]" />
          </Button>
        </div>
        <Button variant="primary" onClick={onRefresh} title="Actualiser (Ctrl R)">
          <RefreshCw className="size-4" />
          Actualiser
        </Button>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-1">
        <label className="flex h-11 min-w-0 flex-1 basis-56 items-center gap-2 rounded-[14px] bg-card-2 px-3 text-muted focus-within:ring-2 focus-within:ring-focus">
          <Search className="size-4 shrink-0" aria-hidden />
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (e.currentTarget.blur(), setQuery(""))}
            placeholder="Rechercher une activité ou un module…"
            aria-label="Rechercher dans la période"
            className="min-w-0 flex-1 bg-transparent text-fg outline-none focus-visible:outline-none"
          />
          {!isAndroid && <Kbd>/</Kbd>}
        </label>
        {shown.length + promos.length > 0 && (
          <Select
            label="Planning affiché"
            value={who ? `person:${who}` : promo ? `promo:${promo}` : ""}
            options={[
              { value: "", label: "Mon planning" },
              ...shown.map((n) => ({ value: `person:${n}`, label: `Planning de ${n}` })),
              ...promos.map((p) => ({ value: `promo:${p}`, label: promotionLabel(p, myCursus) })),
            ]}
            onChange={setSelected}
          />
        )}
        <Segmented label="Statut" value={status} options={[...STATUS]} onChange={setStatus} />
        <Button variant={activeFilters ? "accent" : "neutral"} onClick={() => setShowFilters((s) => !s)} title="Filtres avancés (F)">
          <SlidersHorizontal className="size-4" />
          Filtres{activeFilters ? ` (${activeFilters})` : ""}
        </Button>
      </div>

      {showFilters && (
        <div className="grid gap-5 rounded-[20px] bg-card p-5 sm:grid-cols-[2fr_1fr]">
          <fieldset>
            <legend className="mb-3 text-base font-bold text-fg">Modules</legend>
            {modules.length === 0 && <p className="text-muted">Aucune activité sur cette période.</p>}
            <div className="flex flex-wrap gap-2">
              {modules.map((m: ModuleRef) => {
                const on = adv.modules.includes(m.code);
                return (
                  <button
                    key={m.code}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setAdv((a) => ({ ...a, modules: toggle(a.modules, m.code) }))}
                    className={`inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium transition-colors ${
                      on ? "bg-accent text-accent-foreground" : "bg-card-2 text-fg-2 hover:bg-card-3"
                    }`}
                    title={m.name}
                  >
                    <span className="size-2 rounded-full" style={{ background: moduleColor(m.code) }} />
                    {m.name.replace(/^[A-Z]\d+ - /, "")}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="space-y-4">
            <fieldset>
              <legend className="mb-3 text-base font-bold text-fg">Moment</legend>
              <div className="flex flex-wrap gap-2">
                {MOMENTS.map((m) => {
                  const on = adv.moments.includes(m.key);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setAdv((a) => ({ ...a, moments: toggle(a.moments, m.key) }))}
                      className={`h-8 rounded-full px-3 text-[13px] font-medium transition-colors ${
                        on ? "bg-accent text-accent-foreground" : "bg-card-2 text-fg-2 hover:bg-card-3"
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            {(
              [
                ["withFollowed", "Avec des personnes que je suis"],
                ["examsOnly", "Examens seulement"],
                ["freeSeats", "Places disponibles"],
                ["hideExcluded", "Masquer ce que mes règles excluent"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between gap-3 text-fg-2">
                <span aria-hidden>{label}</span>
                <Switch label={label} checked={adv[key]} onChange={(v) => setAdv((a) => ({ ...a, [key]: v }))} />
              </div>
            ))}
            {activeFilters > 0 && (
              <button type="button" onClick={() => setAdv(NO_FILTERS)} className="text-[13px] font-semibold text-accent-soft-foreground hover:underline">
                Réinitialiser les filtres
              </button>
            )}
          </div>
        </div>
      )}

      {items && error && <StaleNotice error={error} savedAt={savedAt} />}

      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="Calendrier" className="min-w-0 flex-[999_1_640px] rounded-[20px] bg-card p-4">
          {tooLong && <Empty title={`Le planning de ${who} se lit au plus sur un mois`} text="Choisis Semaine, 2 sem. ou Mois." />}
          {!tooLong && error && !items && <Empty title="Le planning n'a pas pu être chargé" text={`${error} ${RETRY}`} />}
          {!tooLong && !error && !items && (
            <Empty
              title={who ? `Reconstitution du planning de ${who}…` : promo ? `Chargement : ${owner}…` : "Chargement du planning…"}
              text={who ? "Lecture des listes d'inscrits : quelques secondes la première fois." : undefined}
            />
          )}
          {items &&
            !tooLong &&
            (period.view === "list" ? (
              <Agenda items={visible} people={people} conflicts={conflicts} onOpen={onOpen} />
            ) : (
              <Grid
                view={period.view}
                date={period.date}
                items={visible}
                settings={settings}
                people={people}
                conflicts={conflicts}
                onOpen={onOpen}
                owner={owner}
                onWeek={(monday) => {
                  onSpan(7);
                  onStart(monday);
                }}
              />
            ))}
          {items && !tooLong && <CalendarLegend anyFollowed={withFollowedCount > 0} />}
        </section>

        <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          <NextActivity upcoming={upcoming} onOpen={onOpen} />
          <Proposals version={version} onOpen={onOpen} onAll={() => onPage("inbox")} />
          <LastRun onMouli={onMouli} />
        </aside>
      </div>
    </div>
  );
}

/* ───────────────────────── Week and month grids ───────────────────────── */

function Grid({
  view,
  date,
  items,
  settings,
  people,
  conflicts,
  onOpen,
  onWeek,
  owner,
}: {
  owner: string | null;
  view: CalendarView;
  date: Date;
  items: WeekItem[];
  settings: Settings;
  people: FollowedMap;
  conflicts: (ev: EventView) => boolean;
  onOpen: (id: number) => void;
  onWeek: (monday: Date) => void;
}) {
  const { prefs } = usePrefs();
  // The hours of the settings, widened to fit every activity of the period.
  const first = Math.min(prefs.hourStart, ...items.map((i) => Math.floor(minutesOf(i.event.start) / 60)));
  const last = Math.max(prefs.hourEnd, ...items.map((i) => Math.ceil(minutesOf(i.event.end) / 60)));
  // Weekend columns only when something happens then, or when the rules allow weekends.
  const weekend = !settings.noWeekends || items.some((i) => [0, 6].includes(new Date(i.event.start).getDay()));

  return (
    <PlanningCalendar
      view={view}
      date={date}
      items={items}
      people={people}
      conflicts={conflicts}
      hours={[first, Math.min(24, last)]}
      weekend={weekend}
      onOpen={onOpen}
      onWeek={onWeek}
      owner={owner}
    />
  );
}

/* ───────────────────────── Agenda (longer periods) ───────────────────────── */

function Agenda({
  items,
  people,
  conflicts,
  onOpen,
}: {
  items: WeekItem[];
  people: FollowedMap;
  conflicts: (ev: EventView) => boolean;
  onOpen: (id: number) => void;
}) {
  const days = useMemo(() => {
    const map = new Map<string, WeekItem[]>();
    for (const item of items) map.set(dayKey(item.event.start), [...(map.get(dayKey(item.event.start)) ?? []), item]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [items]);

  if (days.length === 0) return <Empty title="Rien sur cette période" text="Change de filtre ou avance d'une période avec →." />;

  return (
    <div className="divide-y divide-line">
      {days.map(([day, list]) => (
        <section key={day} className="grid grid-cols-[4.5rem_1fr] gap-3 py-3 first:pt-0 last:pb-0 sm:grid-cols-[6rem_1fr] sm:gap-4">
          <div className="pt-2">
            <p className="font-semibold text-fg">{longDay(day + "T12:00").split(" ").slice(0, 2).join(" ")}</p>
            <p className="text-xs text-muted">{longDay(day + "T12:00").split(" ").slice(2).join(" ")}</p>
          </div>
          <div className="space-y-1">
            {list
              .sort((a, b) => a.event.start.localeCompare(b.event.start))
              .map(({ event: ev, rule }) => {
                const status = statusOf(ev);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onOpen(ev.id)}
                    className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 rounded-[12px] px-3 py-2 text-left transition-colors hover:bg-card-2 sm:grid-cols-[7rem_1fr_auto]"
                  >
                    <span className="tnum col-span-2 text-[13px] text-muted sm:col-span-1">
                      {hm(ev.start)} – {hm(ev.end)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-fg">
                        {ev.isExam && <span className="mr-1 text-danger-soft-foreground">Examen</span>}
                        {ev.title}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <ModuleTag code={ev.module.code} />
                        {rule.recommended && !ev.registered && <span className="text-xs font-semibold text-secondary-soft-foreground">proposée</span>}
                        {conflicts(ev) && <span className="text-xs font-semibold text-warning-soft-foreground">chevauche une inscription</span>}
                        {people[ev.id] && <PeopleLine names={people[ev.id]} size={16} className="text-xs font-medium text-fg" />}
                      </span>
                    </span>
                    <Pill tone={status.tone}>{status.label}</Pill>
                  </button>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ───────────────────────── Side cards ───────────────────────── */

/** "dans 25 min", "dans 3 h", "demain", "en cours". */
function untilLabel(start: string, end: string, now: Date) {
  const s = Date.parse(start);
  if (s <= now.getTime()) return Date.parse(end) > now.getTime() ? "en cours" : "terminée";
  const min = Math.round((s - now.getTime()) / 60_000);
  if (min < 60) return `dans ${min} min`;
  if (min < 24 * 60 && dayKey(start) === ymd(now)) return `dans ${Math.round(min / 60)} h`;
  const days = Math.round((Date.parse(`${dayKey(start)}T12:00`) - Date.parse(`${ymd(now)}T12:00`)) / 86_400_000);
  return days === 1 ? "demain" : `dans ${days} jours`;
}

/** My next registered activity (from the watcher's 4 weeks). */
function NextActivity({ upcoming, onOpen }: { upcoming: WeekItem[]; onOpen: (id: number) => void }) {
  const now = useNow();
  const next = useMemo(
    () =>
      upcoming
        .filter((i) => i.event.registered && Date.parse(i.event.end) > now.getTime())
        .sort((a, b) => a.event.start.localeCompare(b.event.start))[0]?.event,
    [upcoming, now],
  );
  if (!next) return null;
  const label = untilLabel(next.start, next.end, now);
  const soon = label === "en cours" || label.endsWith("min");
  return (
    <section aria-label="Prochaine activité" className="flex flex-col gap-3 rounded-[20px] bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <Eyebrow>Prochaine activité</Eyebrow>
        <Pill tone={label === "en cours" ? "ok" : soon ? "warn" : "open"}>{label}</Pill>
      </div>
      <h2 className="text-xl leading-snug font-bold tracking-tight text-fg">
        {next.isExam && <span className="mr-1.5 text-danger-soft-foreground">Examen</span>}
        {next.title}
      </h2>
      <div className="flex flex-col gap-1.5 text-fg-2">
        <span className="flex items-center gap-2">
          <Clock className="size-4 shrink-0 text-muted" aria-hidden />
          <span className="tnum">
            {longDay(next.start)} · {hm(next.start)} – {hm(next.end)}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <Layers className="size-4 shrink-0 text-muted" aria-hidden />
          <span className="truncate">{next.module.name.replace(/^[A-Z]\d+ - /, "")}</span>
        </span>
        {next.seats.max !== null && (
          <span className="flex items-center gap-2">
            <Users className="size-4 shrink-0 text-muted" aria-hidden />
            <span className="tnum">
              {next.seats.registered} inscrits sur {next.seats.max}
            </span>
          </span>
        )}
      </div>
      <Button variant="neutral" onClick={() => onOpen(next.id)} className="w-full">
        Détails
      </Button>
    </section>
  );
}

/** The first proposals of my rules (already loaded by the watcher or Propositions). */
function Proposals({ version, onOpen, onAll }: { version: number; onOpen: (id: number) => void; onAll: () => void }) {
  const advice = usePeek<Advice>(`advice:${ymd(useNow())}`);
  const [refused, setRefused] = useState<number[]>([]);
  useEffect(() => {
    api.getRefused().then(setRefused).catch(() => setRefused([]));
  }, [version]);
  const picks = (advice?.picks ?? []).filter((p) => !refused.includes(p.ev.id));
  if (!advice) return null;
  return (
    <section aria-label="Propositions" className="flex flex-col rounded-[20px] bg-card p-5">
      <div className="flex items-center justify-between pb-2">
        <h2 className="text-base font-bold text-fg">Propositions</h2>
        <button type="button" onClick={onAll} className="text-[13px] font-semibold text-accent-soft-foreground hover:underline">
          Tout voir
        </button>
      </div>
      {picks.length === 0 ? (
        <p className="py-2 text-[13px] text-muted">Rien à proposer pour l'instant.</p>
      ) : (
        <div className="divide-y divide-line">
          {picks.slice(0, 3).map((p) => {
            const kind = activityKind(p.ev, true);
            return (
              <button key={p.ev.id} type="button" onClick={() => onOpen(p.ev.id)} className="flex w-full items-center gap-3 py-2.5 text-left">
                <IconTile tone={kind === "exam" ? "danger" : kind === "defense" ? "warning" : "secondary"}>
                  <Sparkles />
                </IconTile>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-fg hover:underline">{p.ev.title}</span>
                  <span className="tnum block text-xs text-muted">
                    {longDay(p.ev.start).split(" ").slice(0, 2).join(" ")} · {hm(p.ev.start)}
                  </span>
                </span>
                {p.reasons[0] && <SecondaryChip>{p.reasons[0].length > 18 ? `${p.reasons[0].slice(0, 17)}…` : p.reasons[0]}</SecondaryChip>}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** The newest moulinette run, as a ring. */
function LastRun({ onMouli }: { onMouli: (view: MouliView | null) => void }) {
  const runs = usePeek<RunSummary[]>("mouli:results");
  const run = runs && newestFirst(runs)[0];
  if (!run) return null;
  const tone = runTone(run);
  const pct = run.tests.percent;
  return (
    <button type="button" onClick={() => onMouli(viewOfRun(run))} className="flex items-center gap-4 rounded-[20px] bg-card p-5 text-left transition-colors hover:bg-card-2">
      <Ring
        percent={pct}
        tone={tone === "ok" ? "success" : tone === "partial" ? "warning" : "danger"}
        label={pct === null ? "Aucun test" : `${Math.round(pct)} % des tests réussis`}
        center={pct === null ? "—" : `${Math.round(pct)}%`}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <Eyebrow>Dernière mouli</Eyebrow>
        <span className="truncate text-base font-bold text-fg">{run.project}</span>
        <span className="tnum text-[13px] text-fg-2">
          {run.tests.total > 0 ? `${run.tests.passed} / ${run.tests.total} tests` : "aucun test"}
          {run.date && ` · ${longDay(run.date).split(" ").slice(0, 3).join(" ").toLowerCase()}`}
        </span>
      </span>
    </button>
  );
}
