import { useMemo, useState } from "react";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import { usePeople } from "../lib/followed";
import { hm } from "../lib/format";
import { matchesAll } from "../lib/text";
import type { Person } from "../lib/types";
import { Search } from "lucide-react";
import { Avatar } from "./ui";

const PREVIEW = 8;

const fullName = (p: Person) => `${p.firstname} ${p.lastname}`.trim() || p.login;

/** People registered to the event: the ones you follow first, large and in their colour; then everyone else. */
export function Attendees({ eventId, count, version }: { eventId: number; count: number; version: number }) {
  const { isFollowed, follow, unfollow, focus } = usePeople();
  // Fresh at each refresh, reused in between (lib/cache.ts).
  const { data: people, error } = useCached<Person[]>(`attendees:${eventId}`, version, () => api.eventAttendees(eventId));
  const [all, setAll] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);


  // Followed status comes from the live rules, so a click on "Suivre" moves the person at once.
  const friends = useMemo(() => (people ?? []).filter((p) => !p.me && isFollowed(fullName(p))), [people, isFollowed]);
  const others = useMemo(
    () =>
      (people ?? []).filter(
        (p) => (p.me || !isFollowed(fullName(p))) && (!q.trim() || matchesAll(`${fullName(p)} ${p.login}`, q)),
      ),
    [people, isFollowed, q],
  );

  const toggle = async (p: Person) => {
    const name = fullName(p);
    setBusy(p.login);
    try {
      await (isFollowed(name) ? unfollow(name) : follow(name));
    } finally {
      setBusy(null);
    }
  };

  if (error && !people) return <p className="text-[13px] text-muted">Liste des inscrits indisponible : {error}</p>;
  if (!people) return <p className="text-[13px] text-muted">Chargement des {count || ""} inscrits…</p>;
  if (people.length === 0) return <p className="text-[13px] text-muted">Personne n'est encore inscrit.</p>;

  const shown = all || q ? others : others.slice(0, PREVIEW);

  return (
    <div className="space-y-5">
      <section aria-label="Personnes que tu suis">
        <h3 className="mb-2 text-base font-bold text-fg">
          {friends.length ? `Personnes que tu suis (${friends.length})` : "Personnes que tu suis"}
        </h3>
        {friends.length === 0 ? (
          <p className="text-[13px] text-muted">Aucune n'est inscrite. Clique sur « Suivre » à côté d'un nom pour l'ajouter.</p>
        ) : (
          <ul className="space-y-2">
            {friends.map((p) => (
              <li key={p.login} className="group flex items-center gap-3 rounded-[14px] bg-card-2 px-3 py-2.5">
                <Avatar name={fullName(p)} size={32} ring={false} />
                <button
                  type="button"
                  onClick={() => focus(fullName(p))}
                  title="Voir la semaine avec cette personne"
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate font-semibold text-fg hover:underline">{fullName(p)}</span>
                  <span className="block text-xs text-muted">{p.slot ? `Passe à ${hm(p.slot)}` : p.login}</span>
                </button>
                <button
                  type="button"
                  disabled={busy === p.login}
                  onClick={() => toggle(p)}
                  className="shrink-0 rounded-[10px] px-2.5 py-1.5 text-xs font-semibold text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-card-3 hover:text-fg focus-visible:opacity-100"
                >
                  Ne plus suivre
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Autres inscrits">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h3 className="text-base font-bold text-fg">
            {friends.length ? "Autres inscrits" : "Inscrits"} ({people.length - friends.length})
          </h3>
          {(all || others.length > PREVIEW) && (
            <label className="flex h-9 w-44 items-center gap-2 rounded-[12px] bg-card-2 px-2.5 text-muted focus-within:ring-2 focus-within:ring-focus">
              <Search className="size-3.5 shrink-0" aria-hidden />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Chercher un nom"
                aria-label="Chercher un inscrit"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none focus-visible:outline-none"
              />
            </label>
          )}
        </div>
        <ul className="space-y-0.5">
          {shown.map((p) => (
            <li key={p.login} className="group flex items-center gap-2.5 rounded-[12px] px-2 py-1.5 hover:bg-card-2">
              <span
                aria-hidden
                className="grid size-7 shrink-0 place-items-center rounded-full bg-card-3 text-[11px] font-semibold text-fg-2"
              >
                {((p.firstname[0] ?? "") + (p.lastname[0] ?? "")).toUpperCase() || "?"}
              </span>
              <span className={`min-w-0 flex-1 truncate ${p.me ? "font-semibold text-fg" : "text-fg-2"}`}>
                {fullName(p)}
                {p.me && <span className="ml-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-soft-foreground">toi</span>}
              </span>
              {p.slot && <span className="tnum shrink-0 text-xs text-muted">{hm(p.slot)}</span>}
              {!p.me && (
                <button
                  type="button"
                  disabled={busy === p.login}
                  onClick={() => toggle(p)}
                  aria-label={`Suivre ${fullName(p)}`}
                  className="shrink-0 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-soft-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-accent-soft-hover focus-visible:opacity-100"
                >
                  Suivre
                </button>
              )}
            </li>
          ))}
          {q && shown.length === 0 && <li className="px-2 py-1 text-[13px] text-muted">Personne ne s'appelle « {q} ».</li>}
        </ul>
        {!all && !q && others.length > PREVIEW && (
          <button type="button" onClick={() => setAll(true)} className="mt-2 text-[13px] font-semibold text-accent-soft-foreground hover:underline">
            Afficher les {others.length - PREVIEW} autres
          </button>
        )}
      </section>
    </div>
  );
}
