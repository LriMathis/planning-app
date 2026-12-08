// The popup window (index.html#reminder): island, card or centred card, for an activity reminder
// or new Teams messages (TeamsPopup). Its data comes from the Rust side (show_reminder), its
// look from the app's saved theme.

import { useEffect, useState } from "react";
import { api, type Popup, type Reminder } from "../lib/api";
import { applyTheme, knownTheme, loadPrefs } from "../lib/prefs";
import { moduleColor } from "../lib/colors";
import { hm } from "../lib/format";
import { Clock, X } from "lucide-react";
import { TeamsPopup } from "./TeamsPopup";

/** The card closes by itself after this long; the island folds into its pill. */
const CARD_MS = 20_000;
const ISLAND_OPEN_MS = 8_000;

function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const left = (n: number) => (n <= 0 ? "maintenant" : `dans ${n} min`);

export function ReminderPopup() {
  const [popup, setPopup] = useState<Popup | null>(null);

  useEffect(() => {
    api
      .reminderData()
      .then((p) => {
        if (!p) return api.closeReminder();
        // Same theme as the app at the time of the popup (else the saved one, already applied).
        if (p.theme) applyTheme({ ...loadPrefs(), theme: knownTheme(p.theme) });
        setPopup(p);
      })
      .catch(() => api.closeReminder());
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && api.closeReminder();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!popup) return null;
  return popup.kind === "teams" ? <TeamsPopup alert={popup} /> : <ActivityPopup r={popup} />;
}

function ActivityPopup({ r }: { r: Reminder }) {
  const [open, setOpen] = useState(true);
  const now = useClock();
  const minutes = Math.max(0, Math.ceil((Date.parse(r.start) - now) / 60_000));

  // Island: folds after a few seconds and stays as a pill until the activity starts.
  // Card: goes away by itself. Centre: stays until a click.
  useEffect(() => {
    if (r.style === "card") {
      const id = window.setTimeout(() => api.closeReminder(), CARD_MS);
      return () => window.clearTimeout(id);
    }
    if (r.style === "island" && open) {
      const id = window.setTimeout(() => setOpen(false), ISLAND_OPEN_MS);
      return () => window.clearTimeout(id);
    }
  }, [r, open]);
  // Folded, the window shrinks to the pill: a transparent window still takes clicks on X11.
  useEffect(() => {
    if (r?.style === "island") api.foldReminder(!open).catch(() => undefined);
  }, [r, open]);
  // The pill goes once the activity has started.
  const started = now > Date.parse(r.start) + 60_000;
  useEffect(() => {
    if (r.style === "island" && started) api.closeReminder();
  }, [r, started]);

  const color = moduleColor(r.module);
  const hours = `${hm(r.start)}–${hm(r.end)}`;
  const when = r.slot ? `Ton créneau : ${hours}` : hours;
  const close = () => api.closeReminder();
  const view = () => api.openFromReminder(r.id);

  if (r.style === "island") {
    return (
      <div className="flex h-full items-start justify-center pt-1">
        {open ? (
          <div className="popup-in w-[440px] rounded-[28px] border border-line-strong bg-card px-5 pt-4 pb-3.5 text-fg">
            <div className="flex items-center gap-3.5">
              <div className="grid size-[52px] shrink-0 place-items-center rounded-full border-[3px] border-accent leading-none">
                <span className="text-center">
                  <span className="tnum block text-[17px] font-bold">{minutes}</span>
                  <span className="text-[10px] font-medium text-muted">min</span>
                </span>
              </div>
              <div className="min-w-0 flex-1">
                {r.leave && <p className="text-xs font-semibold text-warning-soft-foreground">C'est l'heure d'y aller</p>}
                <p className="truncate text-base font-bold">{r.title}</p>
                <p className="tnum mt-0.5 text-[13px] text-fg-2">{when}</p>
              </div>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={close} className="h-9 rounded-full bg-card-2 px-4 text-[13px] font-semibold text-fg-2 hover:bg-card-3 hover:text-fg">
                Masquer
              </button>
              <button type="button" onClick={view} className="h-9 rounded-full bg-accent px-4 text-[13px] font-semibold text-accent-foreground shadow-[0_6px_16px_var(--accent-shadow)]">
                Ouvrir dans Epiplan
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`${r.title} ${left(minutes)}. Déplier`}
            className="popup-in flex h-10 w-[360px] items-center gap-2.5 rounded-full border border-line-strong bg-card pr-1.5 pl-3.5 text-fg"
          >
            <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
            <span className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold">{r.title}</span>
            <span className="tnum rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent-soft-foreground">
              {minutes <= 0 ? "maintenant" : `${minutes} min`}
            </span>
          </button>
        )}
      </div>
    );
  }

  if (r.style === "center") {
    return (
      <div className="popup-in flex h-full flex-col items-center justify-center rounded-[20px] border border-line-strong bg-card px-7 text-center text-fg">
        <span className="grid size-12 place-items-center rounded-[14px] bg-warning-soft text-warning-soft-foreground">
          <Clock className="size-6" aria-hidden />
        </span>
        <p className="mt-2.5 text-xs font-semibold tracking-[0.04em] text-warning-soft-foreground">{r.leave ? "PARS MAINTENANT" : "RAPPEL"}</p>
        <p className="mt-0.5 max-w-full truncate text-xl font-bold">{r.title}</p>
        <p className="tnum mt-1 text-sm text-fg-2">
          Commence {left(minutes)} · {r.slot ? `ton créneau ${hours}` : hours}
        </p>
        <div className="mt-5 flex w-full gap-2">
          <button type="button" onClick={close} className="h-11 flex-1 rounded-[12px] bg-card-2 text-[13px] font-semibold text-fg-2 hover:bg-card-3 hover:text-fg">
            Fermer
          </button>
          <button type="button" onClick={view} className="h-11 flex-1 rounded-[12px] bg-warning text-sm font-semibold text-warning-foreground">
            Voir l'activité
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="popup-in flex h-full flex-col overflow-hidden rounded-[20px] border border-line-strong bg-card text-fg">
      <div className="flex flex-1 flex-col gap-1.5 px-4 pt-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-[0.04em] text-muted">EPIPLAN · {r.leave ? "PARS MAINTENANT" : "RAPPEL"}</span>
          <button type="button" onClick={close} aria-label="Fermer" className="grid size-7 place-items-center rounded-full bg-card-2 text-muted hover:bg-card-3 hover:text-fg">
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
        <p className="text-[15px] leading-snug">
          Tu as <strong className="font-bold">{r.title}</strong>{" "}
          <span className="font-semibold text-accent-soft-foreground">{left(minutes)}</span>
        </p>
        <p className="tnum text-[13px] text-fg-2">{when}</p>
        <div className="mt-auto mb-3 flex gap-2">
          <button type="button" onClick={close} className="h-9 flex-1 rounded-[12px] bg-card-2 text-[13px] font-semibold text-fg-2 hover:bg-card-3 hover:text-fg">
            OK
          </button>
          <button type="button" onClick={view} className="h-9 flex-1 rounded-[12px] bg-accent text-[13px] font-semibold text-accent-foreground shadow-[0_6px_16px_var(--accent-shadow)]">
            Voir l'activité
          </button>
        </div>
      </div>
      <div className="h-[3px] shrink-0 bg-card-2" aria-hidden>
        <div className="popup-countdown h-full bg-accent" style={{ animationDuration: `${CARD_MS}ms` }} />
      </div>
    </div>
  );
}
