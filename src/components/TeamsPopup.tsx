// New Teams posts in the popup window, in the style chosen in Paramètres › Teams: island (folds
// into a pill), card (closes by itself) or centred card (stays until a click). Several posts at
// once share one popup, one row each. Same codes as the activity reminder (ReminderPopup).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type TeamsAlert, type TeamsMessage } from "../lib/api";
import { colorFor, firstName, PeopleContext, usePeople } from "../lib/followed";
import { bannerColorOf, postDate } from "../lib/teams";
import { MessageCircle, X } from "lucide-react";
import { Avatar } from "./ui";

/** The card closes by itself after this long (paused while the pointer is on it). */
const CARD_MS = 20_000;
/** The island folds into its pill after this long; the pill goes after PILL_MS. */
const ISLAND_OPEN_MS = 8_000;
const PILL_MS = 5 * 60_000;
/** Rows listed when several posts arrive at once (src-tauri/src/reminder.rs sizes the window for it). */
const MAX_ROWS = 4;

const close = () => api.closeReminder();
const open = () => api.openTeamsFromPopup();

/** The popup's own window has no App: the avatar colours come from the followed list here. */
export function TeamsPopup({ alert }: { alert: TeamsAlert }) {
  const base = usePeople();
  const [followed, setFollowed] = useState<string[]>([]);
  useEffect(() => {
    api
      .getSettings()
      .then((s) => setFollowed(s.people))
      .catch(() => undefined);
  }, []);
  const people = { ...base, followed, colorOf: (name: string) => colorFor(name, followed) };
  return (
    <PeopleContext.Provider value={people}>
      <Body alert={alert} />
    </PeopleContext.Provider>
  );
}

function Body({ alert }: { alert: TeamsAlert }) {
  const { messages, style } = alert;
  if (style === "island") return <Island messages={messages} />;
  if (style === "center") return <Center messages={messages} />;
  return <Card messages={messages} />;
}

/** The message's colour: its Teams banner when it has one, else its author's. */
function useTint() {
  const { colorOf } = usePeople();
  return (m: TeamsMessage) => (m.bannerColor ? bannerColorOf(m.bannerColor) : colorOf(m.author));
}

const lighter = (c: string) => `color-mix(in srgb, ${c} 75%, white)`;

function BannerLine({ m }: { m: TeamsMessage }) {
  if (!m.bannerColor || !m.bannerTitle) return null;
  const c = bannerColorOf(m.bannerColor);
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg">
      <span className="size-2 shrink-0 rounded-full" style={{ background: lighter(c), boxShadow: `0 0 0 2px color-mix(in srgb, ${c} 40%, transparent)` }} aria-hidden />
      <span className="truncate">{m.bannerTitle}</span>
    </p>
  );
}

function ChatIcon({ className = "size-3" }: { className?: string }) {
  return <MessageCircle className={className} strokeWidth={2.4} aria-hidden />;
}

/** Avatar with a small chat badge: this is a message, not an activity. */
function Face({ name, size, badge = "border-card" }: { name: string; size: number; badge?: string }) {
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }}>
      <Avatar name={name} size={size} ring={false} />
      <span className={`absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border-2 bg-accent text-accent-foreground ${badge}`}>
        <ChatIcon className="size-2.5" />
      </span>
    </span>
  );
}

function Rows({ messages, hover = "hover:bg-card-2" }: { messages: TeamsMessage[]; hover?: string }) {
  const tint = useTint();
  const rest = messages.length - MAX_ROWS;
  return (
    <>
      {messages.slice(0, MAX_ROWS).map((m) => (
        <div key={m.id} className={`flex items-start gap-3 rounded-[14px] px-3 py-2 ${hover}`}>
          <Avatar name={m.author} size={32} ring={false} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[13px]">
              <span className="truncate font-semibold">{m.author}</span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
                {m.bannerColor && <span className="size-1.5 rounded-full" style={{ background: lighter(tint(m)) }} aria-hidden />}
                {m.channel}
              </span>
              <span className="ml-auto shrink-0 text-xs text-muted">{postDate(m.created)}</span>
            </p>
            <p className="truncate text-[13px] text-fg-2">
              {m.bannerTitle && <span className="font-semibold text-fg">{m.bannerTitle} · </span>}
              {m.preview}
            </p>
          </div>
        </div>
      ))}
      {rest > 0 && (
        <p className="px-3 text-xs text-muted">
          et {rest} autre{rest > 1 ? "s" : ""} message{rest > 1 ? "s" : ""}
        </p>
      )}
    </>
  );
}

const count = (n: number) => `${n} nouveaux messages`;
const channels = (messages: TeamsMessage[]) => [...new Set(messages.map((m) => m.channel))].join(" · ");

/* ───────────── A · Island, folding into a pill ───────────── */

function Island({ messages }: { messages: TeamsMessage[] }) {
  const [unfolded, setUnfolded] = useState(true);
  const tint = useTint();
  useEffect(() => {
    const id = window.setTimeout(() => (unfolded ? setUnfolded(false) : close()), unfolded ? ISLAND_OPEN_MS : PILL_MS);
    return () => window.clearTimeout(id);
  }, [unfolded]);
  // The window follows the pill: on X11 its transparent part would still take the clicks.
  useEffect(() => {
    api.foldReminder(!unfolded).catch(() => undefined);
  }, [unfolded]);

  const m = messages[0];
  const many = messages.length > 1;
  const buttons = (label: string) => (
    <div className="mt-3 flex justify-end gap-2">
      <button type="button" onClick={close} className="h-9 rounded-full bg-card-2 px-4 text-[13px] font-semibold text-fg-2 hover:bg-card-3 hover:text-fg">
        Masquer
      </button>
      <button type="button" onClick={open} className="h-9 rounded-full bg-accent px-4 text-[13px] font-semibold text-accent-foreground shadow-[0_6px_16px_var(--accent-shadow)]">
        {label}
      </button>
    </div>
  );

  if (!unfolded) {
    const chip = many ? "var(--border)" : tint(m);
    const banner = messages.some((x) => x.bannerColor);
    return (
      <div className="flex h-full items-start justify-center pt-1">
        <button
          type="button"
          onClick={() => setUnfolded(true)}
          aria-label={many ? `${count(messages.length)} Teams. Déplier` : `${m.author} dans ${m.channel}. Déplier`}
          className="popup-in flex h-10 w-[380px] items-center gap-2.5 rounded-full border border-line-strong bg-card pr-1.5 pl-2 text-fg"
        >
          {many ? (
            <span className="inline-flex shrink-0 -space-x-2" aria-hidden>
              {messages.slice(0, 3).map((x) => (
                <span key={x.id} className="rounded-full border-2 border-card">
                  <Avatar name={x.author} size={24} ring={false} />
                </span>
              ))}
            </span>
          ) : (
            <span className="popup-ping shrink-0 rounded-full">
              <Avatar name={m.author} size={26} ring={false} />
            </span>
          )}
          <span className="shrink-0 text-[13px] font-semibold">{many ? count(messages.length) : firstName(m.author)}</span>
          {!many && <span className="min-w-0 flex-1 truncate text-left text-[13px] text-muted">{m.preview}</span>}
          <span
            className={`inline-flex h-7 max-w-[55%] shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ${many ? "ml-auto text-muted" : ""}`}
            style={many ? { background: "var(--surface-secondary)" } : { color: lighter(chip), background: `color-mix(in srgb, ${chip} 20%, transparent)` }}
          >
            {banner && <span className="size-1.5 shrink-0 rounded-full" style={{ background: lighter(bannerColorOf(messages.find((x) => x.bannerColor)!.bannerColor)) }} aria-hidden />}
            <span className="truncate">{many ? channels(messages) : m.channel}</span>
          </span>
        </button>
      </div>
    );
  }

  if (many)
    return (
      <div className="flex h-full items-start justify-center pt-1">
        <div className="popup-island w-[460px] rounded-[28px] border border-line-strong bg-card px-2 pt-3.5 pb-3 text-fg">
          <div className="flex items-center justify-between px-3 pb-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.04em] text-muted">
              <ChatIcon />
              TEAMS · {messages.length} NOUVEAUX
            </span>
            <span className="text-xs text-muted">{channels(messages)}</span>
          </div>
          <Rows messages={messages} hover="hover:bg-card-2" />
          <div className="px-3">{buttons("Ouvrir l'onglet Teams")}</div>
        </div>
      </div>
    );

  return (
    <div className="flex h-full items-start justify-center pt-1">
      <div className="popup-island w-[440px] rounded-[28px] border border-line-strong bg-card px-5 pt-4 pb-3.5 text-fg">
        <div className="flex items-start gap-3.5">
          <Face name={m.author} size={48} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2">
              <span className="truncate text-[15px] font-bold">{m.author}</span>
              <span className="shrink-0 rounded-full bg-card-2 px-2.5 py-0.5 text-xs font-semibold text-fg-2">{m.channel}</span>
              <span className="ml-auto shrink-0 text-xs text-muted">{postDate(m.created)}</span>
            </p>
            <div className="mt-1.5">
              <BannerLine m={m} />
            </div>
            <p className="mt-1 line-clamp-2 text-[13.5px] leading-snug text-fg-2">{m.preview}</p>
          </div>
        </div>
        {buttons("Ouvrir dans Epiplan")}
      </div>
    </div>
  );
}

/* ───────────── B · Card that slides in and closes by itself ───────────── */

function Card({ messages }: { messages: TeamsMessage[] }) {
  const tint = useTint();
  const [paused, setPaused] = useState(false);
  const left = useRef(CARD_MS);
  useEffect(() => {
    if (paused) return;
    const since = Date.now();
    const id = window.setTimeout(close, left.current);
    return () => {
      window.clearTimeout(id);
      left.current -= Date.now() - since;
    };
  }, [paused]);

  const m = messages[0];
  const many = messages.length > 1;
  return (
    <div
      className="popup-slide flex h-full flex-col overflow-hidden rounded-[20px] border border-line-strong bg-card text-fg"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="h-1 shrink-0" style={{ background: many ? "var(--accent)" : tint(m) }} />
      <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pt-2">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-[0.04em] text-muted">
            <ChatIcon />
            EPIPLAN · TEAMS{many ? ` · ${messages.length} NOUVEAUX` : ""}
          </span>
          <button type="button" onClick={close} aria-label="Fermer" className="grid size-7 place-items-center rounded-full bg-card-2 text-muted hover:bg-card-3 hover:text-fg">
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
        {many ? (
          <div className="-mx-3 flex flex-col">
            <Rows messages={messages} hover="hover:bg-card-2" />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2.5">
              <Avatar name={m.author} size={36} ring={false} />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{m.author}</p>
                <p className="text-xs text-muted">
                  {m.channel} · {postDate(m.created)}
                </p>
              </div>
            </div>
            {m.bannerColor && m.bannerTitle && (
              <span
                className="inline-flex h-6 max-w-full items-center gap-1.5 self-start rounded-full border px-2.5 text-xs font-semibold"
                style={{ background: `color-mix(in srgb, ${tint(m)} 20%, transparent)`, borderColor: `color-mix(in srgb, ${tint(m)} 55%, transparent)` }}
              >
                <span className="size-2 shrink-0 rounded-full" style={{ background: lighter(tint(m)) }} aria-hidden />
                <span className="truncate">{m.bannerTitle}</span>
              </span>
            )}
            <p className="line-clamp-2 text-[13.5px] leading-snug text-fg-2">{m.preview}</p>
          </>
        )}
        <div className="mt-auto mb-3 flex gap-2">
          <button type="button" onClick={close} className="h-9 flex-1 rounded-[12px] bg-card-2 text-[13px] font-semibold text-fg-2 hover:bg-card-3 hover:text-fg">
            OK
          </button>
          <button type="button" onClick={open} className="h-9 flex-1 rounded-[12px] bg-accent text-[13px] font-semibold text-accent-foreground shadow-[0_6px_16px_var(--accent-shadow)]">
            {many ? "Voir les messages" : "Voir le message"}
          </button>
        </div>
      </div>
      <div className="h-[3px] shrink-0 bg-card-2" aria-hidden>
        <div className="popup-countdown h-full bg-accent" style={{ animationDuration: `${CARD_MS}ms`, animationPlayState: paused ? "paused" : "running" }} />
      </div>
    </div>
  );
}

/* ───────────── C · Centred card, stays until a click ───────────── */

function Center({ messages }: { messages: TeamsMessage[] }) {
  const m = messages[0];
  const many = messages.length > 1;
  const banner = !many && m.bannerColor ? bannerColorOf(m.bannerColor) : null;

  let top: ReactNode;
  if (many)
    top = (
      <div className="flex items-center gap-3 px-6 pt-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-accent-soft text-accent-soft-foreground">
          <ChatIcon className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-[0.04em] text-accent-soft-foreground">NOUVEAUX MESSAGES</p>
          <p className="truncate text-base font-bold">
            {messages.length} messages dans {channels(messages)}
          </p>
        </div>
      </div>
    );
  else if (banner)
    top = (
      <>
        <div
          className="flex h-[84px] shrink-0 flex-col justify-between px-5 py-3 text-white"
          style={{ background: `linear-gradient(135deg, ${banner}, color-mix(in srgb, ${banner} 70%, black))` }}
        >
          <span className="text-[11px] font-semibold tracking-widest text-white/85">ANNONCE · {m.channel.toUpperCase()}</span>
          <span className="truncate text-[17px] font-semibold">{m.bannerTitle}</span>
        </div>
        <div className="-mt-6 flex flex-col items-center px-7 text-center">
          <span className="rounded-full border-[3px] border-card">
            <Avatar name={m.author} size={46} ring={false} />
          </span>
          <p className="mt-1 max-w-full truncate text-[17px] font-bold">{m.author}</p>
          <p className="text-[13px] text-fg-2">
            dans {m.channel} · {postDate(m.created)}
          </p>
        </div>
      </>
    );
  else
    top = (
      <div className="flex flex-col items-center px-7 pt-6 text-center">
        <Face name={m.author} size={52} badge="border-card" />
        <p className="mt-2.5 text-xs font-semibold tracking-[0.04em] text-accent-soft-foreground">NOUVEAU MESSAGE</p>
        <p className="mt-0.5 max-w-full truncate text-[17px] font-bold">{m.author}</p>
        <p className="text-[13px] text-fg-2">
          dans {m.channel} · {postDate(m.created)}
        </p>
      </div>
    );

  return (
    <div className="popup-in flex h-full flex-col overflow-hidden rounded-[20px] border border-line-strong bg-card text-fg">
      {top}
      <div className="flex min-h-0 flex-1 flex-col px-6 pb-5">
        {many ? (
          <div className="mt-3 flex flex-col rounded-[16px] bg-card-2 py-1">
            <Rows messages={messages} hover="hover:bg-card-3" />
          </div>
        ) : (
          <div className="mt-3 rounded-[14px] bg-card-2 px-3.5 py-2.5">
            {/* The clamp on the text itself: on the padded box, the next line shows in its padding. */}
            <p className="line-clamp-3 text-[13.5px] leading-normal">{m.preview}</p>
          </div>
        )}
        <div className="mt-auto flex w-full gap-2 pt-4">
          <button type="button" onClick={close} className="h-10 flex-1 rounded-[12px] bg-card-2 text-[13px] font-semibold text-fg-2 hover:bg-card-3 hover:text-fg">
            Plus tard
          </button>
          <button type="button" onClick={open} className="h-10 flex-1 rounded-[12px] bg-accent text-[13px] font-semibold text-accent-foreground shadow-[0_6px_16px_var(--accent-shadow)]">
            Lire dans Epiplan
          </button>
        </div>
      </div>
    </div>
  );
}
