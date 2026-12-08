import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import { Clock, Layers, TriangleAlert, Users } from "lucide-react";
import { activityKind, KIND_COLORS, moduleColor } from "../lib/colors";
import { hm, longDay } from "../lib/format";
import { reloadedSlot } from "../lib/slots";
import { registeredTwin, twinWarning, weekRange } from "../lib/twins";
import type { ActionResult, Conflict, EventDetail, EventView, WeekItem } from "../lib/types";
import { Attendees } from "./Attendees";
import { Bar, Button, CloseButton, Panel, Pill } from "./ui";

type Props = {
  eventId: number;
  /** Refresh counter of App: the detail is reloaded at each refresh. */
  version: number;
  writes: boolean;
  /** Start the registration check as soon as the activity is loaded (from Propositions). */
  startRegister?: boolean;
  onClose: () => void;
  onChanged: () => void;
  notify: (text: string) => void;
};

/**
 * A checked action waiting for my confirmation. `slot` is the one the check ran with: the one
 * sent on confirm, whatever the selection shows. `overlaps`: registering anyway despite these
 * activities (sent with allowOverlap).
 */
type Pending = { kind: "register" | "unregister"; slot: number | null; result: ActionResult; overlaps?: Conflict[] };

export function statusOf(ev: EventView): { label: string; tone: "ok" | "open" | "closed" | "full" } {
  if (ev.registered) return { label: "Inscrit", tone: "ok" };
  if (!ev.registrationOpen) return { label: "Fermé", tone: "closed" };
  if (ev.seats.full) return { label: "Complet", tone: "full" };
  return { label: "Ouvert", tone: "open" };
}

export function EventDialog({ eventId, version, writes, startRegister, onClose, onChanged, notify }: Props) {
  // Reopening an activity is instant until the next refresh (lib/cache.ts).
  const { data: detail, error: loadError } = useCached<EventDetail>(`event:${eventId}`, version, () =>
    api.eventDetail(eventId),
  );
  // The activity's week (same cache as the Week page), to spot a session of it I already have.
  const week = detail ? weekRange(detail.event.start) : null;
  const { data: weekItems } = useCached<WeekItem[]>(week?.key ?? "week:none", version, () =>
    week ? api.week(week.from, week.to) : Promise.resolve([]),
  );
  const [error, setError] = useState<string | null>(null);
  const [slot, setSlot] = useState<number | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);

  // Preselect the first slot open to booking, and again if the chosen one was taken (or closed)
  // meanwhile. Never during a confirmation: if its slot was taken, the check is void instead.
  useEffect(() => {
    if (!detail) return;
    const next = reloadedSlot(detail.slots, slot, pending);
    if (next.stale) {
      setPending(null);
      setError("Ce créneau vient d'être pris entre-temps : choisis-en un autre.");
    }
    if (next.slot !== slot) setSlot(next.slot);
    // Runs when the detail reloads or a confirmation starts or ends, not on my own clicks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, pending]);

  const check = async (kind: Pending["kind"]) => {
    // The slot is frozen from here: the radios are disabled while busy and while pending.
    const chosen = kind === "register" ? slot : null;
    setBusy(true);
    setError(null);
    try {
      const result =
        kind === "register" ? await api.register(eventId, chosen, true) : await api.unregister(eventId, true);
      const overlaps = result.conflicts ?? [];
      if (kind === "register" && !result.ok && overlaps.length > 0) {
        // Overlap only: check everything else again without it, then let me decide.
        const again = await api.register(eventId, chosen, true, true);
        if (!again.ok) setError(again.error ?? "Action impossible.");
        else setPending({ kind, slot: chosen, result: again, overlaps });
      } else if (!result.ok) setError(result.error ?? "Action impossible.");
      else setPending({ kind, slot: chosen, result });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  // Opened from "S'inscrire" in Propositions: run the check at once, so the overlap question shows directly.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!startRegister || !writes || !detail || autoStarted.current) return;
    autoStarted.current = true;
    void check("register");
    // `check` is a fresh closure each render; this runs once, when the detail arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startRegister, writes, detail]);

  if (!detail) {
    return (
      <Panel label="Activité" onClose={onClose}>
        <div className="flex items-center justify-between gap-3 px-6 pt-5">
          {(error ?? loadError) ? <p className="text-danger-soft-foreground">{error ?? loadError}</p> : <p className="text-muted">Chargement…</p>}
          <CloseButton onClick={onClose} />
        </div>
      </Panel>
    );
  }

  const ev = detail.event;
  const status = statusOf(ev);
  const kind = activityKind(ev, false);
  const mySlot = detail.slots.find((s) => s.mine);
  /** Start of the block open to booking, when the slots fill in order. */
  const openSlot = detail.slots.find((s) => !s.taken && !s.locked);
  const openFrom = openSlot ? hm(openSlot.start) : null;
  const needsSlot = ev.usesSlots && slot === null;
  /** The slot choice is frozen while an action is checked or waits for confirmation. */
  const slotFrozen = busy || pending !== null;
  const pendingSlot = pending?.slot != null ? detail.slots.find((s) => s.id === pending.slot) : undefined;
  const twin = registeredTwin(ev, (weekItems ?? []).map((i) => i.event));
  const fill = ev.seats.max ? Math.min(100, (ev.seats.registered / ev.seats.max) * 100) : 0;

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const result =
        pending.kind === "register"
          ? await api.register(ev.id, pending.slot, false, Boolean(pending.overlaps))
          : await api.unregister(ev.id, false);
      if (!result.ok) {
        setError(result.error ?? "L'action a échoué.");
        setPending(null);
        return;
      }
      notify(pending.kind === "register" ? `Inscrit : ${ev.title}` : `Désinscrit : ${ev.title}`);
      onChanged();
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel label={ev.title} onClose={onClose}>
      <div className="flex items-start justify-between gap-3 px-6 pt-6">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2">
            {kind !== "other" && kind !== "registered" && (
              <span
                className="inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold"
                style={{ background: `color-mix(in srgb, ${KIND_COLORS[kind].fill} 20%, transparent)`, color: KIND_COLORS[kind].text }}
              >
                {KIND_COLORS[kind].label}
              </span>
            )}
            <Pill tone={status.tone}>{status.label}</Pill>
          </div>
          <h2 className="text-xl leading-snug font-bold tracking-tight text-fg">{ev.title}</h2>
        </div>
        <CloseButton onClick={onClose} />
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <div className="space-y-3 rounded-[16px] bg-card-2 p-4 text-fg-2">
          <p className="flex items-center gap-2.5">
            <Clock className="size-4 shrink-0 text-muted" aria-hidden />
            <span className="tnum">
              {longDay(ev.start)} · {hm(ev.start)} – {hm(ev.end)}
            </span>
          </p>
          <div className="flex items-start gap-2.5">
            <Layers className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
            <p className="min-w-0">
              <span className="block text-fg">{ev.module.name}</span>
              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                <span className="size-2 rounded-full" style={{ background: moduleColor(ev.module.code) }} />
                {ev.module.code}
                {detail.moduleRegistered ? ", tu y es inscrit" : ", tu n'y es pas inscrit"}
              </span>
            </p>
          </div>
          {ev.seats.max !== null && (
            <div className="flex items-start gap-2.5">
              <Users className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="tnum">
                  {ev.seats.registered} inscrits sur {ev.seats.max}
                </p>
                <Bar value={fill} tone={ev.seats.full ? "danger" : "info"} label={`${ev.seats.registered} places prises sur ${ev.seats.max}`} />
              </div>
            </div>
          )}
        </div>

        {twin && (
          <p className="flex items-start gap-2 rounded-[14px] bg-warning-soft px-4 py-3 text-[13px] text-warning-soft-foreground">
            <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden />
            {twinWarning(twin)}
          </p>
        )}

        {ev.usesSlots && ev.registered && (
          <p className="text-fg-2">
            {mySlot ? (
              <>
                Ton créneau : <span className="tnum font-semibold text-success-soft-foreground">{hm(mySlot.start)} – {hm(mySlot.end)}</span>
              </>
            ) : (
              "Ton créneau est visible sur myEpitech."
            )}
          </p>
        )}

        {ev.usesSlots && !ev.registered && ev.registrationOpen && (
          <fieldset disabled={slotFrozen}>
            <legend className="mb-3 text-base font-bold text-fg">Choisis un créneau</legend>
            {detail.slots.length === 0 ? (
              <p className="text-[13px] text-muted">Aucun créneau publié pour l'instant.</p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {detail.slots.map((s) => (
                    <label
                      key={s.id}
                      title={s.locked && openFrom ? `Ouvrira quand les créneaux de ${openFrom} seront pris` : undefined}
                      className={`tnum flex h-10 items-center justify-center rounded-[12px] text-[13px] font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus ${
                        slotFrozen ? "cursor-default" : "cursor-pointer"
                      } ${
                        s.mine
                          ? "bg-success-soft text-success-soft-foreground"
                          : s.taken
                            ? "cursor-default bg-card-2/50 text-muted line-through"
                            : s.locked
                              ? "cursor-default border-[1.5px] border-dashed border-line-strong text-muted"
                              : slot === s.id
                                ? "bg-accent text-accent-foreground shadow-[0_6px_16px_var(--accent-shadow)]"
                                : slotFrozen
                                  ? "bg-card-2 text-muted"
                                  : "bg-card-2 text-fg-2 hover:bg-card-3 hover:text-fg"
                      }`}
                    >
                      <input
                        type="radio"
                        name="slot"
                        className="sr-only"
                        disabled={s.taken || s.locked}
                        checked={slot === s.id}
                        onChange={() => setSlot(s.id)}
                      />
                      {hm(s.start)}
                    </label>
                  ))}
                </div>
                {openFrom && detail.slots.some((s) => s.locked) && (
                  <p className="mt-3 text-xs text-muted">
                    Les créneaux se remplissent dans l'ordre : ceux de {openFrom} d'abord. Les suivants (en pointillés)
                    ouvriront ensuite.
                  </p>
                )}
              </>
            )}
          </fieldset>
        )}

        <Attendees eventId={ev.id} count={ev.seats.registered} version={version} />

        {detail.description && (
          <p className="max-w-prose leading-relaxed whitespace-pre-line text-fg-2">{detail.description}</p>
        )}
      </div>

      <div className="shrink-0 border-t border-line px-6 py-4">
        {error && <p className="mb-3 text-[13px] text-danger-soft-foreground">{error}</p>}
        {pending ? (
          <div className="space-y-3">
            {pendingSlot && (
              <p className="text-[13px] text-fg-2">
                Créneau vérifié : {hm(pendingSlot.start)}–{hm(pendingSlot.end)} (annule pour en changer)
              </p>
            )}
            {pending.overlaps ? (
              <div className="text-[13px]">
                <p className="font-semibold text-warning-soft-foreground">Chevauche {pending.overlaps.length > 1 ? "des activités" : "une activité"} où tu es inscrit :</p>
                <ul className="tnum mt-1 space-y-0.5 text-fg-2">
                  {pending.overlaps.map((c) => (
                    <li key={c.id}>
                      {hm(c.start)} · {c.title}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-fg">Le reste est vérifié. T'inscrire quand même ?</p>
              </div>
            ) : (
              <p className="text-[13px] text-fg">
                {pending.kind === "register" && twin && <span className="block text-warning-soft-foreground">{twinWarning(twin)}</span>}
                {pending.kind === "register" ? "Tout est vérifié. Confirmer l'inscription ?" : "Confirmer la désinscription ?"}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPending(null)}>
                Annuler
              </Button>
              <Button variant={pending.kind === "register" ? "primary" : "solid-danger"} disabled={busy} onClick={confirm}>
                {pending.kind === "register" ? (pending.overlaps ? "S'inscrire quand même" : "S'inscrire") : "Se désinscrire"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-40 text-xs text-muted">
              {writes ? "Chaque action est vérifiée avant d'être envoyée." : "Lecture seule : lance avec EPIPLAN_ENABLE_WRITES=1."}
            </p>
            {ev.registered ? (
              <Button variant="danger" disabled={busy || !writes} onClick={() => check("unregister")}>
                Se désinscrire
              </Button>
            ) : (
              ev.registrationOpen &&
              !ev.seats.full && (
                <Button variant="primary" disabled={busy || !writes || needsSlot} onClick={() => check("register")}>
                  {needsSlot ? "Choisis un créneau" : "Vérifier et s'inscrire"}
                </Button>
              )
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
