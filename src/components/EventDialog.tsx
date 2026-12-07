import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import { EXAM_COLOR, moduleColor } from "../lib/colors";
import { hm, longDay } from "../lib/format";
import { reloadedSlot } from "../lib/slots";
import { registeredTwin, twinWarning, weekRange } from "../lib/twins";
import type { ActionResult, Conflict, EventDetail, EventView, WeekItem } from "../lib/types";
import { Attendees } from "./Attendees";
import { Button, Panel, Pill } from "./ui";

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
        <div className="p-6 text-[13px]">
          {(error ?? loadError) ? <p className="text-red">{error ?? loadError}</p> : <p className="text-muted">Chargement…</p>}
        </div>
      </Panel>
    );
  }

  const ev = detail.event;
  const status = statusOf(ev);
  const color = ev.isExam ? EXAM_COLOR : moduleColor(ev.module.code);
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
      <div className="h-1 shrink-0" style={{ background: color }} />
      <div className="flex items-start justify-between gap-3 px-6 pt-5">
        <div className="min-w-0">
          {ev.isExam && <p className="mb-1 text-xs font-medium text-red">Examen</p>}
          <h2 className="text-lg leading-snug font-medium text-fg">{ev.title}</h2>
        </div>
        <Button title="Fermer (Échap)" onClick={onClose}>
          ✕
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
        <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-2.5 text-[13px]">
          <dt className="text-faint">Quand</dt>
          <dd className="text-fg">
            {longDay(ev.start)}, {hm(ev.start)}–{hm(ev.end)}
          </dd>
          <dt className="text-faint">Module</dt>
          <dd className="text-fg">
            <span className="mr-2 inline-block size-2 rounded-[3px]" style={{ background: moduleColor(ev.module.code) }} />
            {ev.module.name}
            <span className="block text-xs text-faint">
              {ev.module.code}
              {detail.moduleRegistered ? ", tu y es inscrit" : ", tu n'y es pas inscrit"}
            </span>
          </dd>
          <dt className="text-faint">Statut</dt>
          <dd>
            <Pill tone={status.tone}>{status.label}</Pill>
          </dd>
          {ev.seats.max !== null && (
            <>
              <dt className="text-faint">Places</dt>
              <dd>
                <span className="text-fg">
                  {ev.seats.registered} sur {ev.seats.max}
                </span>
                <span className="mt-1.5 block h-1 rounded-full bg-line">
                  <span
                    className={`block h-1 rounded-full ${ev.seats.full ? "bg-red" : "bg-blue"}`}
                    style={{ width: `${fill}%` }}
                  />
                </span>
              </dd>
            </>
          )}
        </dl>

        {twin && <p className="rounded-md bg-yellow/10 px-3 py-2 text-[13px] text-yellow">{twinWarning(twin)}</p>}

        {ev.usesSlots && ev.registered && (
          <p className="text-[13px] text-muted">
            {mySlot ? (
              <>
                Ton créneau : <span className="text-green">{hm(mySlot.start)}–{hm(mySlot.end)}</span>
              </>
            ) : (
              "Ton créneau est visible sur myEpitech."
            )}
          </p>
        )}

        {ev.usesSlots && !ev.registered && ev.registrationOpen && (
          <fieldset disabled={slotFrozen}>
            <legend className="mb-2 text-[13px] font-medium text-fg">Choisis un créneau</legend>
            {detail.slots.length === 0 ? (
              <p className="text-[13px] text-muted">Aucun créneau publié pour l'instant.</p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  {detail.slots.map((s) => (
                    <label
                      key={s.id}
                      title={s.locked && openFrom ? `Ouvrira quand les créneaux de ${openFrom} seront pris` : undefined}
                      className={`flex h-8 items-center justify-center rounded-md border text-[13px] transition-colors ${
                        slotFrozen ? "cursor-default" : "cursor-pointer"
                      } ${
                        s.mine
                          ? "border-green/60 text-green"
                          : s.taken
                            ? "cursor-default border-line text-faint line-through"
                            : s.locked
                              ? "cursor-default border-dashed border-line text-faint"
                              : slot === s.id
                                ? "border-accent bg-accent/15 text-fg"
                                : slotFrozen
                                  ? "border-line text-faint"
                                  : "border-line text-muted hover:border-line-strong hover:text-fg"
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
                  <p className="mt-2 text-xs text-muted">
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
          <p className="max-w-prose text-[13px] leading-relaxed whitespace-pre-line text-muted">{detail.description}</p>
        )}
      </div>

      <div className="shrink-0 border-t border-line px-6 py-4">
        {error && <p className="mb-3 text-[13px] text-red">{error}</p>}
        {pending ? (
          <div className="space-y-3">
            {pendingSlot && (
              <p className="text-[13px] text-muted">
                Créneau vérifié : {hm(pendingSlot.start)}–{hm(pendingSlot.end)} (annule pour en changer)
              </p>
            )}
            {pending.overlaps ? (
              <div className="text-[13px]">
                <p className="text-yellow">Chevauche {pending.overlaps.length > 1 ? "des activités" : "une activité"} où tu es inscrit :</p>
                <ul className="mt-1 space-y-0.5 text-muted">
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
                {pending.kind === "register" && twin && <span className="block text-yellow">{twinWarning(twin)}</span>}
                {pending.kind === "register" ? "Tout est vérifié. Confirmer l'inscription ?" : "Confirmer la désinscription ?"}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setPending(null)}>Annuler</Button>
              <Button variant={pending.kind === "register" ? "primary" : "danger"} disabled={busy} onClick={confirm}>
                {pending.kind === "register" ? (pending.overlaps ? "S'inscrire quand même" : "S'inscrire") : "Se désinscrire"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-faint">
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
