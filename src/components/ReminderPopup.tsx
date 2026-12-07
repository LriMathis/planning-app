// The popup window (index.html#reminder): island, card or centred card, for an activity reminder
// or new Teams messages (TeamsPopup). Its data comes from the Rust side (show_reminder), its
// look from the app's saved theme.

import { useEffect, useState } from "react";
import { api, type Popup, type Reminder } from "../lib/api";
import { applyTheme, knownTheme, loadPrefs } from "../lib/prefs";
import { moduleColor } from "../lib/colors";
import { hm } from "../lib/format";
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
          <div className="popup-in w-[440px] rounded-[26px] border border-line-strong bg-card px-5 pt-4 pb-3.5 text-fg">
            <div className="flex items-center gap-3.5">
              <div
                className="grid size-[52px] shrink-0 place-items-center rounded-full border-[3px] leading-none"
                style={{ borderColor: color }}
              >
                <span className="text-center">
                  <span className="block text-[17px] font-semibold">{minutes}</span>
                  <span className="text-[10px] text-muted">min</span>
                </span>
              </div>
              <div className="min-w-0 flex-1">
                {r.leave && <p className="text-xs font-semibold text-yellow">C'est l'heure d'y aller</p>}
                <p className="truncate text-base font-semibold">{r.title}</p>
                <p className="mt-0.5 text-[13px] text-muted">{when}</p>
              </div>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={close} className="h-9 rounded-full border border-line-strong px-3.5 text-[13px] text-muted hover:text-fg">
                Masquer
              </button>
              <button type="button" onClick={view} className="h-9 rounded-full px-4 text-[13px] font-semibold text-bg" style={{ background: color }}>
                Ouvrir dans Epiplan
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`${r.title} ${left(minutes)}. Déplier`}
            className="popup-in flex h-10 w-[360px] items-center gap-2.5 rounded-full border border-line-strong bg-card pr-2 pl-3.5 text-fg"
          >
            <span className="size-2 shrink-0 rounded-[3px]" style={{ background: color }} />
            <span className="min-w-0 flex-1 truncate text-left text-[13px] font-medium">{r.title}</span>
            <span className="rounded-full px-2.5 py-1 text-[13px] font-semibold" style={{ color, background: `color-mix(in srgb, ${color} 16%, transparent)` }}>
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
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="text-yellow" aria-hidden>
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2.5 2.5M9 2h6" />
        </svg>
        <p className="mt-2 text-[13px] font-semibold tracking-wide text-yellow">{r.leave ? "PARS MAINTENANT" : "RAPPEL"}</p>
        <p className="mt-0.5 max-w-full truncate text-xl font-semibold">{r.title}</p>
        <p className="mt-1 text-sm text-muted">
          Commence {left(minutes)} · {r.slot ? `ton créneau ${hours}` : hours}
        </p>
        <div className="mt-5 flex w-full gap-2">
          <button type="button" onClick={close} className="h-10 flex-1 rounded-[10px] border border-line-strong text-sm text-muted hover:text-fg">
            Fermer
          </button>
          <button type="button" onClick={view} className="h-10 flex-1 rounded-[10px] bg-yellow text-sm font-semibold text-bg">
            Voir l'activité
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="popup-in flex h-full flex-col overflow-hidden rounded-[14px] border border-line-strong bg-card text-fg">
      <div className="h-1 shrink-0" style={{ background: color }} />
      <div className="flex flex-1 flex-col gap-2 px-4 pt-3">
        <div className="flex items-center justify-between">
          <span className="text-xs tracking-wide text-faint">EPIPLAN · {r.leave ? "PARS MAINTENANT" : "RAPPEL"}</span>
          <button type="button" onClick={close} aria-label="Fermer" className="grid size-7 place-items-center rounded-md text-faint hover:bg-line hover:text-fg">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <path d="M3 3l8 8M11 3l-8 8" />
            </svg>
          </button>
        </div>
        <p className="text-[15px] leading-snug">
          Tu as <strong className="font-semibold">{r.title}</strong>{" "}
          <span className="font-semibold" style={{ color }}>
            {left(minutes)}
          </span>
        </p>
        <p className="text-[13px] text-muted">{when}</p>
        <div className="mt-auto mb-3 flex gap-2">
          <button type="button" onClick={close} className="h-[34px] flex-1 rounded-lg border border-line-strong text-[13px] text-muted hover:text-fg">
            OK
          </button>
          <button type="button" onClick={view} className="h-[34px] flex-1 rounded-lg bg-accent text-[13px] font-semibold text-bg">
            Voir l'activité
          </button>
        </div>
      </div>
      <div className="h-[3px] bg-line" aria-hidden>
        <div className="popup-countdown h-full bg-faint" style={{ animationDuration: `${CARD_MS}ms` }} />
      </div>
    </div>
  );
}
