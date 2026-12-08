import { useEffect, useState, type ComponentType } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Folder,
  Inbox,
  Layers,
  MessageSquare,
  RefreshCw,
  Search,
  Settings,
  SlidersVertical,
  SquareCheckBig,
  type LucideProps,
} from "lucide-react";
import { api } from "../lib/api";
import { usePeek } from "../lib/cache";
import { addDays, mondayOf, monthYear, sameDay, ymd } from "../lib/format";
import { sameName, usePeople } from "../lib/followed";
import { useNow } from "../lib/now";
import type { TeamsPost } from "../lib/api";
import type { Advice, Profile } from "../lib/types";
import { Avatar, Kbd } from "./ui";

export type Page = "inbox" | "week" | "modules" | "teams" | "mouli" | "projects" | "rules" | "settings";

export const NAV: { key: Page; label: string; short: string; hint: string; icon: ComponentType<LucideProps> }[] = [
  { key: "inbox", label: "Propositions", short: "Propos.", hint: "Ce que tes règles te suggèrent (1)", icon: Inbox },
  { key: "week", label: "Semaine", short: "Semaine", hint: "Ton planning heure par heure (2)", icon: CalendarDays },
  { key: "modules", label: "Modules", short: "Modules", hint: "Inscriptions aux unités (3)", icon: Layers },
  { key: "teams", label: "Teams", short: "Teams", hint: "Derniers messages du canal suivi (4)", icon: MessageSquare },
  { key: "mouli", label: "Mouli", short: "Mouli", hint: "Résultats de la moulinette (5)", icon: SquareCheckBig },
  { key: "projects", label: "Projets", short: "Projets", hint: "Projets, échéances et dossiers (6)", icon: Folder },
  { key: "rules", label: "Règles", short: "Règles", hint: "Ce qui est proposé ou masqué (7)", icon: SlidersVertical },
  { key: "settings", label: "Paramètres", short: "Réglages", hint: "Apparence, notifications (8)", icon: Settings },
];

/** Same key as the Teams page: posts after it are new. */
const TEAMS_READ_KEY = "planning.teamsReadAt";

/**
 * Counters of the menu, from what is already loaded (nothing is fetched for them): the proposals
 * of the rules not ignored, and the Teams posts not seen yet.
 */
function useBadges(page: Page, version: number) {
  const advice = usePeek<Advice>(`advice:${ymd(useNow())}`);
  const posts = usePeek<TeamsPost[]>("teams:posts");
  const [refused, setRefused] = useState<number[]>([]);
  const [readAt, setReadAt] = useState("");
  useEffect(() => {
    api.getRefused().then(setRefused).catch(() => setRefused([]));
    try {
      setReadAt(localStorage.getItem(TEAMS_READ_KEY) ?? "");
    } catch {
      setReadAt("");
    }
  }, [page, version]);
  return {
    inbox: (advice?.picks ?? []).filter((p) => !refused.includes(p.ev.id)).length,
    teams: readAt ? (posts ?? []).filter((p) => p.created > readAt).length : 0,
  };
}

type Props = {
  page: Page;
  onPage: (p: Page) => void;
  profile: Profile | null;
  weekStart: Date;
  onPickDay: (d: Date) => void;
  writes: boolean;
  version: number;
  onRefresh: () => void;
  onSearch: () => void;
  /** Followed people with how many activities of the next 4 weeks they share with you. */
  friends: { name: string; count: number }[];
};

export function Sidebar({ page, onPage, profile, weekStart, onPickDay, writes, version, onRefresh, onSearch, friends }: Props) {
  const badges = useBadges(page, version);
  return (
    <aside className="hidden w-[248px] shrink-0 flex-col gap-1 overflow-y-auto rounded-[20px] bg-card p-4 md:flex">
      <div className="flex items-center gap-3 px-2 pt-1 pb-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-accent text-accent-foreground shadow-[0_8px_24px_var(--accent-shadow)]">
          <CalendarDays className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-[17px] leading-tight font-bold tracking-tight text-fg">Epiplan</p>
          {profile && (
            <p className="truncate text-xs text-muted">
              {profile.cursus} · semestre {profile.semester}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onSearch}
        className="mb-3 flex h-11 w-full shrink-0 items-center gap-2 rounded-[14px] bg-card-2 px-3 text-left text-muted transition-colors hover:text-fg-2"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1">Rechercher…</span>
        <Kbd>Ctrl K</Kbd>
      </button>

      <nav className="flex flex-col gap-1" aria-label="Pages">
        {NAV.map((n) => {
          const active = page === n.key;
          const count = n.key === "inbox" ? badges.inbox : n.key === "teams" ? badges.teams : 0;
          return (
            <button
              key={n.key}
              type="button"
              title={n.hint}
              aria-current={active ? "page" : undefined}
              onClick={() => onPage(n.key)}
              className={`flex h-11 w-full shrink-0 items-center gap-3 rounded-[12px] px-3 text-left transition-colors ${
                active ? "bg-accent font-semibold text-accent-foreground shadow-[0_6px_20px_var(--accent-shadow)]" : "font-medium text-fg-2 hover:bg-card-2 hover:text-fg"
              }`}
            >
              <n.icon className="size-[18px] shrink-0" aria-hidden />
              <span className="flex-1">{n.label}</span>
              {count > 0 && (
                <span
                  className={`tnum grid h-[22px] min-w-[22px] place-items-center rounded-full px-[7px] text-xs font-semibold ${
                    active ? "bg-accent-foreground/20 text-accent-foreground" : n.key === "teams" ? "bg-danger text-danger-foreground" : "bg-accent-soft text-accent-soft-foreground"
                  }`}
                  aria-label={n.key === "teams" ? `${count} nouveaux messages` : `${count} propositions`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <MiniMonth
        weekStart={weekStart}
        onPick={(d) => {
          onPickDay(d);
          onPage("week");
        }}
      />

      <Friends friends={friends} onAdd={() => onPage("rules")} />

      <div className="min-h-4 flex-1" />
      <div className="flex shrink-0 items-center gap-3 rounded-[16px] bg-card-2 p-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card-3 text-sm font-semibold text-fg shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--accent)]">
          {profile ? `${profile.firstname[0] ?? ""}${profile.lastname[0] ?? ""}`.toUpperCase() : "·"}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-fg">{profile ? `${profile.firstname} ${profile.lastname[0] ?? ""}.` : "Epiplan"}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <span className={`size-1.5 shrink-0 rounded-full ${writes ? "bg-success" : "bg-warning"}`} aria-hidden />
            {writes ? "Inscriptions activées" : "Lecture seule"}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          title="Actualiser (Ctrl R)"
          aria-label="Actualiser"
          className="grid size-9 shrink-0 place-items-center rounded-[10px] text-muted transition-colors hover:bg-card-3 hover:text-fg"
        >
          <RefreshCw className="size-4" aria-hidden />
        </button>
      </div>
    </aside>
  );
}

/** Month at a glance; the displayed week is highlighted, a click jumps to that week. */
function MiniMonth({ weekStart, onPick }: { weekStart: Date; onPick: (d: Date) => void }) {
  const [month, setMonth] = useState(() => new Date(weekStart.getFullYear(), weekStart.getMonth(), 1));
  const today = useNow();
  const first = mondayOf(month);
  const weeks = Array.from({ length: 6 }, (_w, w) => Array.from({ length: 7 }, (_d, d) => addDays(first, w * 7 + d)));
  const shown = (d: Date) => d >= weekStart && d < addDays(weekStart, 7);
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  return (
    <div className="mt-4 shrink-0 rounded-[16px] bg-card-2/60 px-2 pt-2 pb-1.5">
      <div className="mb-1 flex items-center justify-between pl-2">
        <p className="text-[13px] font-semibold text-fg">{monthYear(month)}</p>
        <div className="flex">
          <button type="button" aria-label="Mois précédent" onClick={() => shift(-1)} className="grid size-7 place-items-center rounded-[8px] text-muted hover:bg-card-3 hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button type="button" aria-label="Mois suivant" onClick={() => shift(1)} className="grid size-7 place-items-center rounded-[8px] text-muted hover:bg-card-3 hover:text-fg">
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] font-medium text-muted">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      {weeks.map((week, i) => (
        <div key={i} className={`grid grid-cols-7 rounded-full ${shown(week[0]) ? "bg-accent-soft" : ""}`}>
          {week.map((d) => {
            const isToday = sameDay(d, today);
            const out = d.getMonth() !== month.getMonth();
            return (
              <button
                key={d.toISOString()}
                type="button"
                onClick={() => onPick(d)}
                aria-label={d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}
                className={`tnum mx-auto my-0.5 grid size-6 place-items-center rounded-full text-[11px] transition-colors ${
                  isToday
                    ? "bg-accent font-bold text-accent-foreground"
                    : out
                      ? "text-muted/70 hover:text-fg"
                      : shown(d)
                        ? "font-semibold text-accent-soft-foreground hover:bg-card-3"
                        : "text-fg-2 hover:bg-card-3 hover:text-fg"
                }`}
              >
                {d.getDate()}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Phone layout: tabs at the bottom of the screen instead of the sidebar. */
export function BottomNav({ page, onPage }: { page: Page; onPage: (p: Page) => void }) {
  return (
    // 8 pages: 42 px each on a 360 px window, hence the short labels, truncated if a font is wider.
    <nav aria-label="Pages" className="mx-2 mb-2 grid shrink-0 grid-cols-8 rounded-[20px] bg-card p-1 md:hidden">
      {NAV.map((n) => (
        <button
          key={n.key}
          type="button"
          aria-current={page === n.key ? "page" : undefined}
          onClick={() => onPage(n.key)}
          title={n.label}
          className={`flex min-w-0 flex-col items-center gap-0.5 rounded-[14px] px-0.5 py-1.5 text-[10px] font-medium transition-colors ${
            page === n.key ? "bg-accent text-accent-foreground" : "text-muted hover:text-fg"
          }`}
        >
          <n.icon className="size-5" aria-hidden />
          <span className="max-w-full truncate">{n.short}</span>
        </button>
      ))}
    </nav>
  );
}

/** The people you follow, each in their colour; a click shows the week with that person. */
function Friends({ friends, onAdd }: { friends: Props["friends"]; onAdd: () => void }) {
  const { focus, focused } = usePeople();
  const isFocused = (name: string) => focused !== null && sameName(focused, name);
  return (
    <section className="mt-4 shrink-0" aria-label="Personnes suivies">
      <h2 className="mb-1 px-2 text-xs font-semibold tracking-[0.04em] text-muted uppercase">Personnes suivies</h2>
      {friends.length === 0 ? (
        <button type="button" onClick={onAdd} className="px-2 text-left text-xs text-muted hover:text-accent-soft-foreground">
          Suis des camarades pour voir vos activités communes.
        </button>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {friends.map((f) => (
            <li key={f.name}>
              <button
                type="button"
                onClick={() => focus(f.name)}
                aria-pressed={isFocused(f.name)}
                title={isFocused(f.name) ? "Retirer le filtre" : `Voir la semaine avec ${f.name}`}
                className={`flex h-10 w-full items-center gap-2.5 rounded-[12px] px-2 text-left text-[13px] transition-colors ${
                  isFocused(f.name) ? "bg-accent-soft font-semibold text-fg" : "text-fg-2 hover:bg-card-2 hover:text-fg"
                }`}
              >
                <Avatar name={f.name} size={24} ring={false} />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                {f.count > 0 && (
                  <span className="tnum shrink-0 rounded-full bg-card-2 px-2 text-xs font-semibold text-fg-2" title={`${f.count} activité(s) ensemble sur 4 semaines`}>
                    {f.count}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
