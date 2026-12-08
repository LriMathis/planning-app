// Week and month grids, drawn by the app (no calendar library).
//
// Week: one column per day, one row of 56 px per hour, the activities placed at their time;
// overlapping ones sit side by side (lib/layout.ts). Activities over several days go in a row
// above the hours. The red line is "now". Month: six weeks of days, one line per activity; a
// day number opens that week. The grid is read-only: a click opens the activity's sheet.

import { useMemo, type CSSProperties } from "react";
import { activityKind, KIND_COLORS, type ActivityKind } from "../lib/colors";
import { addDays, dayKey, hm, minutesOf, mondayOf, sameDay, ymd } from "../lib/format";
import type { FollowedMap } from "../lib/followed";
import { layoutDay } from "../lib/layout";
import { useNow } from "../lib/now";
import type { EventView, WeekItem } from "../lib/types";
import { Faces, PeopleLine } from "./ui";

export type CalendarView = "week" | "month";

/** Height of one hour in the week grid. */
const HOUR = 56;
const DAY_NAMES = ["DIM", "LUN", "MAR", "MER", "JEU", "VEN", "SAM"];

type Props = {
  view: CalendarView;
  /** Monday of the week shown, or the first day of the month shown. */
  date: Date;
  items: WeekItem[];
  people: FollowedMap;
  conflicts: (ev: EventView) => boolean;
  /** First and last hour of the week grid (already widened to fit every activity). */
  hours: [number, number];
  /** Show Saturday and Sunday columns. */
  weekend: boolean;
  onOpen: (id: number) => void;
  /** A day picked in the month view: show its week. */
  onWeek: (monday: Date) => void;
  /** Whose activities these are, when showing a followed person's schedule (null: mine). */
  owner?: string | null;
};

/** How one activity is drawn: its kind (colour), proposal (dashed), faded, who is there. */
type Look = {
  kind: ActivityKind;
  proposal: boolean;
  faded: boolean;
  names: string[];
  conflict: boolean;
  withMe: boolean;
  tooltip: string;
};

function lookOf(item: WeekItem, people: FollowedMap, conflicts: (ev: EventView) => boolean, owner: string | null): Look {
  const { event: ev, rule } = item;
  const names = people[ev.id] ?? [];
  // Someone else's schedule: every activity is theirs, so all are drawn full.
  const full = owner !== null || ev.registered;
  const proposal = owner === null && !ev.registered && rule.recommended && ev.registrationOpen;
  const conflict = owner === null && conflicts(ev);
  const withMe = owner !== null && ev.registered;
  return {
    kind: activityKind({ ...ev, registered: full }, proposal),
    proposal,
    faded: !full && !proposal && names.length === 0,
    names,
    conflict,
    withMe,
    tooltip: `${ev.title}\n${hm(ev.start)}–${hm(ev.end)}, ${ev.module.code}${names.length ? `\nAvec ${names.join(", ")}` : ""}${
      conflict ? "\nChevauche une de tes inscriptions" : ""
    }${withMe ? "\nTu y es inscrit aussi" : ""}`,
  };
}

const colorVars = (kind: ActivityKind) => ({ "--ev": KIND_COLORS[kind].fill, "--ev-text": KIND_COLORS[kind].text }) as CSSProperties;

const lookClass = (l: Look) =>
  `${l.proposal ? "is-proposal" : ""} ${l.kind === "other" ? "is-other" : ""} ${l.faded ? "opacity-65" : ""} ${l.names.length ? "has-people" : ""}`;

export function PlanningCalendar(props: Props) {
  return props.view === "month" ? <MonthGrid {...props} /> : <WeekGrid {...props} />;
}

/* ───────────────────────── Week ───────────────────────── */

function WeekGrid({ date, items, people, conflicts, hours, weekend, onOpen, owner = null }: Props) {
  const now = useNow();
  const days = useMemo(() => Array.from({ length: weekend ? 7 : 5 }, (_, i) => addDays(date, i)), [date, weekend]);
  const [first, last] = hours;
  const height = (last - first) * HOUR;

  // Activities over several days go above the hours, the others in their day's column.
  const { multi, byDay } = useMemo(() => {
    const several: WeekItem[] = [];
    const map = new Map<string, WeekItem[]>();
    for (const item of items) {
      if (dayKey(item.event.start) !== dayKey(item.event.end)) several.push(item);
      else map.set(dayKey(item.event.start), [...(map.get(dayKey(item.event.start)) ?? []), item]);
    }
    return { multi: several, byDay: map };
  }, [items]);

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowTop = nowMin >= first * 60 && nowMin <= last * 60 ? ((nowMin - first * 60) / 60) * HOUR : null;
  const cols = `56px repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="overflow-x-auto pb-1">
      <div className="min-w-[600px]" style={{ "--hour": `${HOUR}px` } as CSSProperties}>
        {/* Day headers */}
        <div className="grid gap-x-1.5" style={{ gridTemplateColumns: cols }}>
          <div />
          {days.map((d) => {
            const today = sameDay(d, now);
            return (
              <div key={ymd(d)} className="flex flex-col items-center gap-0.5 pb-3">
                <span className={`text-xs ${today ? "font-semibold text-accent-soft-foreground" : "font-medium text-muted"}`}>{DAY_NAMES[d.getDay()]}</span>
                <span
                  className={`tnum grid size-9 place-items-center rounded-full text-xl ${today ? "bg-accent font-bold text-accent-foreground" : "font-semibold text-fg"}`}
                  aria-label={d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}
                >
                  {d.getDate()}
                </span>
              </div>
            );
          })}
        </div>

        {/* Activities over several days */}
        {multi.length > 0 && (
          <div className="mb-2 grid gap-x-1.5 gap-y-1" style={{ gridTemplateColumns: cols }}>
            {multi.map((item) => {
              const startCol = Math.max(0, days.findIndex((d) => ymd(d) >= dayKey(item.event.start)));
              const end = days.reduce((found, d, i) => (ymd(d) <= dayKey(item.event.end) ? i : found), days.length - 1);
              const l = lookOf(item, people, conflicts, owner);
              return (
                <button
                  key={item.event.id}
                  type="button"
                  onClick={() => onOpen(item.event.id)}
                  title={l.tooltip}
                  className={`ev flex h-7 min-w-0 items-center gap-2 rounded-[8px] px-2.5 text-left text-xs ${lookClass(l)}`}
                  style={{ ...colorVars(l.kind), gridColumn: `${startCol + 2} / ${Math.max(startCol, end) + 3}` }}
                >
                  <span className="ev-time tnum shrink-0 font-semibold">{hm(item.event.start)}</span>
                  <span className="truncate font-semibold text-fg">{item.event.title}</span>
                  {l.names.length > 0 && <Faces names={l.names} max={3} size={16} />}
                </button>
              );
            })}
          </div>
        )}

        {/* Hours and day columns */}
        <div className="grid gap-x-1.5" style={{ gridTemplateColumns: cols }}>
          <div className="relative" style={{ height }} aria-hidden>
            {Array.from({ length: last - first }, (_, i) => (
              <span key={i} className="tnum absolute right-2 text-[11px] text-muted" style={{ top: i * HOUR - 8 }}>
                {String(first + i).padStart(2, "0")}:00
              </span>
            ))}
          </div>
          {days.map((d) => {
            const today = sameDay(d, now);
            return (
              <div key={ymd(d)} className={`week-col relative rounded-[12px] ${today ? "is-today" : ""}`} style={{ height }}>
                {layoutDay(byDay.get(ymd(d)) ?? []).map((p) => {
                  const top = ((minutesOf(p.event.start) - first * 60) / 60) * HOUR;
                  const h = Math.max(22, ((minutesOf(p.event.end) - minutesOf(p.event.start)) / 60) * HOUR);
                  const l = lookOf(p, people, conflicts, owner);
                  return (
                    <div
                      key={p.event.id}
                      className="absolute px-[3px] pb-[2px]"
                      style={{ top, height: h, left: `${(p.col / p.cols) * 100}%`, width: `${100 / p.cols}%` }}
                    >
                      <EventBlock item={p} look={l} onOpen={onOpen} />
                    </div>
                  );
                })}
                {today && nowTop !== null && (
                  <div aria-hidden className="pointer-events-none absolute right-0 -left-1 z-10 h-0.5 rounded-full bg-danger" style={{ top: nowTop }}>
                    <span className="absolute -top-1 -left-0.5 size-2.5 rounded-full bg-danger shadow-[0_0_0_3px_color-mix(in_srgb,var(--danger)_30%,transparent)]" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** One activity in the week: title, hours, overlap, followed people. */
function EventBlock({ item, look: l, onOpen }: { item: WeekItem; look: Look; onOpen: (id: number) => void }) {
  const ev = item.event;
  return (
    <button
      type="button"
      onClick={() => onOpen(ev.id)}
      title={l.tooltip}
      className={`ev ev-box flex size-full flex-col gap-0.5 overflow-hidden rounded-[12px] px-2.5 py-1.5 text-left transition-[filter] ${lookClass(l)}`}
      style={colorVars(l.kind)}
    >
      <span className="truncate text-[13px] leading-snug font-semibold text-fg">
        {ev.isExam && <span className="mr-1 text-danger-soft-foreground">Examen</span>}
        {ev.title}
      </span>
      <span className="ev-time tnum truncate text-xs">
        {hm(ev.start)} – {hm(ev.end)}
        {l.conflict && <span className="text-warning-soft-foreground"> · chevauchement</span>}
        {l.withMe && <span className="text-accent-soft-foreground"> · avec toi</span>}
      </span>
      {l.names.length > 0 ? (
        <>
          <PeopleLine names={l.names} max={3} size={16} className="ev-people mt-auto text-[11px] font-medium text-fg" />
          <span className="ev-faces absolute right-1.5 bottom-1.5">
            <Faces names={l.names} max={3} size={16} />
          </span>
        </>
      ) : (
        <span className="ev-sub truncate text-xs text-fg-2">{l.proposal ? "Proposé" : ev.module.code}</span>
      )}
    </button>
  );
}

/* ───────────────────────── Month ───────────────────────── */

const PER_DAY = 3;

function MonthGrid({ date, items, people, conflicts, onOpen, onWeek, owner = null }: Props) {
  const now = useNow();
  const first = mondayOf(date);
  const weeks = Array.from({ length: 6 }, (_w, w) => Array.from({ length: 7 }, (_d, d) => addDays(first, w * 7 + d)));
  const byDay = useMemo(() => {
    const map = new Map<string, WeekItem[]>();
    for (const item of items) map.set(dayKey(item.event.start), [...(map.get(dayKey(item.event.start)) ?? []), item]);
    for (const list of map.values()) list.sort((a, b) => a.event.start.localeCompare(b.event.start));
    return map;
  }, [items]);

  return (
    <div className="overflow-x-auto pb-1">
      <div className="min-w-[540px]">
        <div className="grid grid-cols-7 gap-1.5 pb-2">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <span key={d} className="text-center text-xs font-medium text-muted">
              {DAY_NAMES[d]}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {weeks.flat().map((d) => {
            const list = byDay.get(ymd(d)) ?? [];
            const out = d.getMonth() !== date.getMonth();
            const today = sameDay(d, now);
            return (
              <div
                key={ymd(d)}
                className={`flex min-h-[112px] min-w-0 flex-col gap-1 rounded-[12px] p-1.5 ${today ? "bg-accent-soft/60" : "bg-fg/[0.03]"} ${out ? "opacity-55" : ""}`}
              >
                <button
                  type="button"
                  onClick={() => onWeek(mondayOf(d))}
                  title="Voir cette semaine"
                  aria-label={`Voir la semaine du ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`}
                  className={`tnum grid size-7 place-items-center self-start rounded-full text-[13px] transition-colors ${
                    today ? "bg-accent font-bold text-accent-foreground" : "font-semibold text-fg hover:bg-card-3"
                  }`}
                >
                  {d.getDate()}
                </button>
                {list.slice(0, PER_DAY).map((item) => {
                  const l = lookOf(item, people, conflicts, owner);
                  return (
                    <button
                      key={item.event.id}
                      type="button"
                      onClick={() => onOpen(item.event.id)}
                      title={l.tooltip}
                      className={`ev flex h-6 min-w-0 items-center gap-1.5 rounded-[7px] px-1.5 text-left text-[11px] ${lookClass(l)}`}
                      style={colorVars(l.kind)}
                    >
                      <span className="ev-time tnum shrink-0 font-semibold">{hm(item.event.start)}</span>
                      <span className="min-w-0 flex-1 truncate font-medium text-fg">{item.event.title}</span>
                      {l.names.length > 0 && <Faces names={l.names} max={2} size={14} />}
                    </button>
                  );
                })}
                {list.length > PER_DAY && (
                  <button type="button" onClick={() => onWeek(mondayOf(d))} className="px-1.5 text-left text-[11px] font-semibold text-muted hover:text-fg">
                    + {list.length - PER_DAY} autre{list.length - PER_DAY > 1 ? "s" : ""}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Colour key under the grid. */
export function CalendarLegend({ anyFollowed }: { anyFollowed: boolean }) {
  const kinds: ActivityKind[] = ["registered", "proposed", "defense", "exam"];
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-4 text-xs text-muted sm:pl-[62px]">
      {kinds.map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span
            className="size-2.5 rounded-[4px]"
            style={k === "proposed" ? { border: `1.5px dashed ${KIND_COLORS[k].fill}` } : { background: KIND_COLORS[k].fill }}
          />
          {KIND_COLORS[k].label}
        </span>
      ))}
      {anyFollowed && (
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[4px] ring-[1.5px] ring-fg-2 ring-inset" />
          Avec des personnes que tu suis
        </span>
      )}
    </div>
  );
}
