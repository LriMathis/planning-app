import { useState } from "react";
import { addDays, mondayOf, monthYear, sameDay } from "../lib/format";
import { sameName, usePeople } from "../lib/followed";
import { useNow } from "../lib/now";
import { Avatar } from "./ui";
import type { Profile } from "../lib/types";

export type Page = "inbox" | "week" | "modules" | "teams" | "mouli" | "projects" | "rules" | "settings";

export const NAV: { key: Page; label: string; short: string; hint: string; icon: string }[] = [
  { key: "inbox", label: "Propositions", short: "Propos.", hint: "Ce que tes règles te suggèrent (1)", icon: "M4 6h16M4 12h10M4 18h6" },
  { key: "week", label: "Semaine", short: "Semaine", hint: "Ton planning heure par heure (2)", icon: "M4 6h16v14H4zM4 10h16M9 4v4M15 4v4" },
  { key: "modules", label: "Modules", short: "Modules", hint: "Inscriptions aux unités (3)", icon: "M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v6H4zM13 14h7v6h-7z" },
  { key: "teams", label: "Teams", short: "Teams", hint: "Derniers messages du canal suivi (4)", icon: "M4 5h16v11H9l-5 4z" },
  { key: "mouli", label: "Mouli", short: "Mouli", hint: "Résultats de la moulinette (5)", icon: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3M7.5 14h9" },
  { key: "projects", label: "Projets", short: "Projets", hint: "Projets, échéances et dossiers (6)", icon: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" },
  { key: "rules", label: "Règles", short: "Règles", hint: "Ce qui est proposé ou masqué (7)", icon: "M5 7h14M5 12h14M5 17h9" },
  { key: "settings", label: "Paramètres", short: "Réglages", hint: "Apparence, notifications (8)", icon: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4" },
];

export function Icon({ d, className = "size-4" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={d} />
    </svg>
  );
}

type Props = {
  page: Page;
  onPage: (p: Page) => void;
  profile: Profile | null;
  weekStart: Date;
  onPickDay: (d: Date) => void;
  writes: boolean;
  onRefresh: () => void;
  onSearch: () => void;
  /** Followed people with how many activities of the next 4 weeks they share with you. */
  friends: { name: string; count: number }[];
};

export function Sidebar({ page, onPage, profile, weekStart, onPickDay, writes, onRefresh, onSearch, friends }: Props) {
  return (
    <aside className="hidden w-52 shrink-0 md:flex lg:w-56 flex-col border-r border-line bg-bg-deep/60">
      <div className="px-4 pt-5 pb-4">
        <p className="text-[15px] font-semibold text-fg">Epiplan</p>
        {profile && (
          <p className="truncate text-xs text-faint">
            {profile.firstname} {profile.lastname}, semestre {profile.semester}
          </p>
        )}
      </div>

      <div className="px-2 pb-3">
        <button
          type="button"
          onClick={onSearch}
          className="flex h-8 w-full items-center gap-2 rounded-md border border-line px-2.5 text-left text-[13px] text-faint transition-colors hover:border-line-strong hover:text-muted"
        >
          <Icon d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />
          <span className="flex-1">Rechercher</span>
          <kbd className="font-sans text-[11px]">Ctrl K</kbd>
        </button>
      </div>

      <nav className="space-y-0.5 px-2" aria-label="Pages">
        {NAV.map((n) => (
          <button
            key={n.key}
            type="button"
            title={n.hint}
            aria-current={page === n.key ? "page" : undefined}
            onClick={() => onPage(n.key)}
            className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition-colors ${
              page === n.key ? "bg-line-strong/70 font-medium text-fg" : "text-muted hover:bg-line hover:text-fg"
            }`}
          >
            <Icon d={n.icon} className="size-4 opacity-70" />
            {n.label}
          </button>
        ))}
      </nav>

      <MiniMonth
        weekStart={weekStart}
        onPick={(d) => {
          onPickDay(d);
          onPage("week");
        }}
      />

      <Friends friends={friends} onAdd={() => onPage("rules")} />

      <div className="mt-auto space-y-2 border-t border-line px-4 py-3">
        <p className="flex items-center gap-2 text-xs text-muted">
          <span className={`size-1.5 rounded-full ${writes ? "bg-green" : "bg-yellow"}`} />
          {writes ? "Inscriptions activées" : "Lecture seule"}
        </p>
        <button
          type="button"
          onClick={onRefresh}
          className="flex w-full items-center justify-between text-xs text-faint hover:text-fg"
        >
          Actualiser
          <kbd className="font-sans text-[11px]">Ctrl R</kbd>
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
    <div className="mt-6 px-3">
      <div className="mb-1 flex items-center justify-between px-1">
        <p className="text-xs font-medium text-fg">{monthYear(month)}</p>
        <div className="flex">
          <button type="button" aria-label="Mois précédent" onClick={() => shift(-1)} className="size-6 rounded text-faint hover:bg-line hover:text-fg">
            ‹
          </button>
          <button type="button" aria-label="Mois suivant" onClick={() => shift(1)} className="size-6 rounded text-faint hover:bg-line hover:text-fg">
            ›
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] text-faint">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
          <span key={i} className="py-1">
            {d}
          </span>
        ))}
      </div>
      {weeks.map((week, i) => (
        <div key={i} className={`grid grid-cols-7 rounded ${shown(week[0]) ? "bg-line-strong/50" : ""}`}>
          {week.map((d) => {
            const isToday = sameDay(d, today);
            const out = d.getMonth() !== month.getMonth();
            return (
              <button
                key={d.toISOString()}
                type="button"
                onClick={() => onPick(d)}
                aria-label={d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}
                className={`mx-auto my-0.5 grid size-6 place-items-center rounded-full text-[11px] transition-colors ${
                  isToday ? "bg-accent font-semibold text-bg-deep" : out ? "text-faint/60 hover:text-fg" : "text-muted hover:bg-line hover:text-fg"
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
    // 8 pages: 45 px each on a 360 px phone, hence the short labels, truncated if a font is wider.
    <nav aria-label="Pages" className="grid shrink-0 grid-cols-8 border-t border-line bg-bg-deep/90 backdrop-blur-md md:hidden">
      {NAV.map((n) => (
        <button
          key={n.key}
          type="button"
          aria-current={page === n.key ? "page" : undefined}
          onClick={() => onPage(n.key)}
          title={n.label}
          className={`flex min-w-0 flex-col items-center gap-0.5 px-0.5 py-2 text-[10px] ${page === n.key ? "text-accent" : "text-faint"}`}
        >
          <Icon d={n.icon} className="size-5" />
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
    <section className="mt-6 min-h-0 overflow-y-auto px-2" aria-label="Personnes suivies">
      <h2 className="mb-1 px-2.5 text-xs font-medium text-fg">Personnes suivies</h2>
      {friends.length === 0 ? (
        <button type="button" onClick={onAdd} className="px-2.5 text-left text-xs text-faint hover:text-accent">
          Suis des camarades pour voir vos activités communes.
        </button>
      ) : (
        <ul>
          {friends.map((f) => (
            <li key={f.name}>
              <button
                type="button"
                onClick={() => focus(f.name)}
                aria-pressed={isFocused(f.name)}
                title={isFocused(f.name) ? "Retirer le filtre" : `Voir la semaine avec ${f.name}`}
                className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition-colors ${
                  isFocused(f.name) ? "bg-line-strong/70 font-medium text-fg" : "text-muted hover:bg-line hover:text-fg"
                }`}
              >
                <Avatar name={f.name} size={20} ring={false} />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                {f.count > 0 && (
                  <span className="shrink-0 text-xs text-faint" title={`${f.count} activité(s) ensemble sur 4 semaines`}>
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
