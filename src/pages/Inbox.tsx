import { useEffect, useMemo, useState } from "react";
import { RETRY } from "../lib/platform";
import { api } from "../lib/api";
import { addDays, dayKey, hm, longDay, mondayOf, toDate, WEEKDAYS_SHORT, ymd } from "../lib/format";
import { useCached } from "../lib/cache";
import { useNow } from "../lib/now";
import { useFollowed } from "../lib/followed";
import { registeredTwin, twinWarning } from "../lib/twins";
import type { Advice, Pick, WeekItem } from "../lib/types";
import { ChevronDown, Inbox as InboxIcon, Sparkles, TriangleAlert, Users } from "lucide-react";
import { activityKind } from "../lib/colors";
import { Button, Empty, IconTile, ModuleTag, PageHeader, PeopleLine, SecondaryChip, StaleNotice } from "../components/ui";

type Props = {
  writes: boolean;
  version: number;
  notify: (text: string) => void;
  /** `register`: the sheet starts the registration check by itself (overlap to confirm). */
  onOpen: (id: number, register?: boolean) => void;
  onChanged: () => void;
  /** Activities of the next 4 weeks (from the watcher), to find those with followed people. */
  upcoming: WeekItem[];
};

export function Inbox({ writes, version, notify, onOpen, onChanged, upcoming }: Props) {
  const today = ymd(useNow());
  // Shared with the watcher, which asks for the same advice at each refresh.
  const { data: advice, error, savedAt } = useCached<Advice>(`advice:${today}`, version, () => api.advice(today));
  // `upcoming` starts today: the days already past this week come from the Week page's cache.
  const [monday, nextMonday] = [ymd(mondayOf(new Date(today + "T12:00"))), ymd(addDays(mondayOf(new Date(today + "T12:00")), 7))];
  const { data: thisWeek } = useCached<WeekItem[]>(`week:${monday}:${nextMonday}`, version, () => api.week(monday, nextMonday));
  const known = useMemo(() => [...(thisWeek ?? []), ...upcoming].map((i) => i.event), [thisWeek, upcoming]);
  const [refused, setRefused] = useState<number[]>([]);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    api.getRefused().then(setRefused).catch(() => setRefused([]));
  }, []);

  const refuse = async (id: number, title: string) => {
    const next = [...refused, id];
    setRefused(next);
    await api.setRefused(next);
    notify(`Ignorée : ${title}`);
  };

  const restore = async () => {
    setRefused([]);
    await api.setRefused([]);
  };

  const accept = async (p: Pick) => {
    if (!writes) {
      notify("Lecture seule : relance avec EPIPLAN_ENABLE_WRITES=1 pour t'inscrire.");
      return;
    }
    if (p.ev.usesSlots) {
      onOpen(p.ev.id); // a slot must be chosen
      return;
    }
    setBusy(p.ev.id);
    try {
      const check = await api.register(p.ev.id, null, true);
      if (!check.ok && check.conflicts?.length) {
        // Overlap: the activity sheet lists the clashes and asks before registering anyway.
        onOpen(p.ev.id, true);
        return;
      }
      if (!check.ok) {
        notify(`Inscription impossible : ${check.error}`);
        return;
      }
      const done = await api.register(p.ev.id, null, false);
      if (!done.ok) {
        notify(`L'inscription a échoué : ${done.error}`);
        return;
      }
      notify(`Inscrit : ${p.ev.title}`);
      onChanged();
    } catch (e) {
      notify(`L'inscription a échoué : ${String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  // Open activities the rules did not pick: candidates for "with people you follow".
  const candidates = useMemo(
    () =>
      upcoming.filter(
        ({ event: e, rule }) =>
          !e.registered && e.registrationOpen && !e.seats.full && !e.isExam && !rule.hidden && !refused.includes(e.id),
      ),
    [upcoming, refused],
  );
  const people = useFollowed([...(advice?.picks ?? []).map((p) => p.ev.id), ...candidates.map((c) => c.event.id)], version);

  const picks = useMemo(() => {
    const ruled = (advice?.picks ?? []).filter((p) => !refused.includes(p.ev.id));
    const taken = new Set(ruled.map((p) => p.ev.id));
    const social: Pick[] = candidates
      .filter((c) => people[c.event.id] && !taken.has(c.event.id))
      .map((c) => ({ ev: c.event, score: 1, reasons: [], recommended: false }));
    return [...ruled, ...social];
  }, [advice, refused, candidates, people]);
  const withFollowed = picks.filter((p) => people[p.ev.id]).length;
  const byDay = useMemo(() => {
    const map = new Map<string, Pick[]>();
    for (const p of picks) map.set(dayKey(p.ev.start), [...(map.get(dayKey(p.ev.start)) ?? []), p]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [picks]);

  const header = (
    <PageHeader
      title="Propositions"
      sub={
        advice
          ? picks.length
            ? `${picks.length} activité${picks.length > 1 ? "s" : ""} pour les 4 prochaines semaines${
                withFollowed ? `, dont ${withFollowed} avec des personnes que tu suis` : ""
              }.`
            : "Tes 4 prochaines semaines sont à jour."
          : undefined
      }
    />
  );

  if (error && !advice)
    return (
      <>
        {header}
        <Empty icon={<TriangleAlert className="size-5" />} title="Les propositions n'ont pas pu être chargées" text={`${error} ${RETRY}`} />
      </>
    );
  if (!advice) return <>{header}<Empty icon={<Sparkles className="size-5" />} title="Recherche dans tes 4 prochaines semaines…" /></>;

  const skippedTotal = advice.skipped.reduce((n, s) => n + s.count, 0);

  return (
    <div>
      {header}
      <StaleNotice error={error} savedAt={savedAt} />

      {byDay.length === 0 ? (
        <Empty
          icon={<InboxIcon className="size-5" />}
          title="Rien à proposer"
          text="Aucune activité ouverte ne correspond à tes règles. Ajoute des mots-clés ou des personnes à suivre dans Règles."
        />
      ) : (
        <div className="space-y-4">
          {byDay.map(([day, list]) => {
            const d = toDate(day + "T12:00");
            return (
              <section key={day} aria-label={longDay(day + "T12:00")} className="rounded-[20px] bg-card p-5">
                <header className="mb-2 flex items-baseline gap-2">
                  <span className="tnum text-[28px] leading-none font-bold tracking-tight text-fg">{d.getDate()}</span>
                  <span className="font-semibold text-fg-2 first-letter:uppercase">{WEEKDAYS_SHORT[d.getDay()].replace(".", "")}</span>
                  <span className="text-muted">{longDay(day + "T12:00").split(" ").slice(2).join(" ")}</span>
                </header>
                <div className="divide-y divide-line">
                  {list.map((p) => {
                    const kind = activityKind(p.ev, true);
                    const twin = registeredTwin(p.ev, known);
                    return (
                      <article
                        key={p.ev.id}
                        className={`flex flex-wrap items-center gap-x-4 gap-y-3 py-3 ${people[p.ev.id] ? "-mx-3 rounded-[14px] border-none bg-accent-soft/50 px-3" : ""}`}
                      >
                        <IconTile tone={kind === "exam" ? "danger" : kind === "defense" ? "warning" : people[p.ev.id] && !p.recommended ? "accent" : "secondary"}>
                          {people[p.ev.id] && !p.recommended ? <Users aria-hidden /> : <Sparkles aria-hidden />}
                        </IconTile>
                        <button type="button" onClick={() => onOpen(p.ev.id)} className="min-w-0 flex-1 basis-56 text-left">
                          <p className="truncate font-semibold text-fg hover:underline">
                            {p.ev.isExam && <span className="mr-1.5 text-danger-soft-foreground">Examen</span>}
                            {p.ev.title}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="tnum text-[13px] text-fg-2">
                              {hm(p.ev.start)} – {hm(p.ev.end)}
                            </span>
                            <ModuleTag code={p.ev.module.code} />
                            {p.reasons.map((r) => (
                              <SecondaryChip key={r}>{r}</SecondaryChip>
                            ))}
                          </p>
                          {twin && (
                            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-warning-soft-foreground">
                              <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                              {twinWarning(twin)}
                            </p>
                          )}
                          {people[p.ev.id] && (
                            <p className="mt-1.5">
                              <PeopleLine names={people[p.ev.id]} size={22} className="text-xs font-semibold text-fg" />
                            </p>
                          )}
                        </button>
                        <div className="flex shrink-0 items-center gap-2">
                          <Button size="sm" variant="neutral" title={`Ignorer ${p.ev.title}`} onClick={() => refuse(p.ev.id, p.ev.title)}>
                            Ignorer
                          </Button>
                          <Button size="sm" variant="primary" disabled={busy === p.ev.id} onClick={() => accept(p)} title={writes ? undefined : "Lecture seule"}>
                            {p.ev.usesSlots ? "Choisir un créneau" : "S'inscrire"}
                          </Button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        {skippedTotal > 0 && (
          <details className="group min-w-64 flex-1 rounded-[20px] bg-card">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
              {skippedTotal} activité{skippedTotal > 1 ? "s" : ""} écartée{skippedTotal > 1 ? "s" : ""} par tes règles
              <ChevronDown className="size-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <ul className="divide-y divide-line px-5 pb-3">
              {advice.skipped.map((s) => (
                <li key={s.reason} className="flex justify-between gap-4 py-2 text-[13px] text-fg-2">
                  <span>{s.reason}</span>
                  <span className="tnum font-semibold text-muted">{s.count}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {refused.length > 0 && (
          <Button variant="neutral" onClick={restore}>
            Réafficher {refused.length} activité{refused.length > 1 ? "s" : ""} ignorée{refused.length > 1 ? "s" : ""}
          </Button>
        )}
      </div>
    </div>
  );
}
