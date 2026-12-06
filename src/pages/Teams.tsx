import { useEffect, useMemo, useState } from "react";
import { api, type TeamsPost, type TeamsStatus } from "../lib/api";
import { useCached } from "../lib/cache";
import { renderMarkdown } from "../lib/markdown";
import { Avatar, Button, Empty, PageHeader, StaleNotice } from "../components/ui";

type Props = { version: number; onSettings: () => void };

/** When the page was last opened: posts after it are marked "Nouveau". */
const READ_KEY = "planning.teamsReadAt";
/** Longer than this, a message starts folded with a "Lire la suite". */
const FOLD_AT = 360;

export function postDate(iso: string, now = new Date()) {
  const d = new Date(iso);
  const minutes = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 6 * 60) return `il y a ${Math.round(minutes / 60)} h`;
  return d.toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** "Vendredi 4 décembre" for a real UTC instant, in the reader's own timezone. */
function dayTitle(iso: string) {
  const s = new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return s.replace(/^./, (c) => c.toUpperCase());
}
const dayOf = (iso: string) => new Date(iso).toDateString();

const EXTERNAL_ICON = "M13 3h8v8M21 3l-9 9M19 13v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6";
const CHEVRON = "M6 9l6 6 6-6";
const PHOTO_ICON = "M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM12 18a4 4 0 1 0 0-8 4 4 0 0 0 0 8z";

function Icon({ d, className = "size-4" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** Teams' own announcement colour themes map to real hues here; an unknown name still gets a
 * reasonable colour from its name (e.g. "darkTeal" -> teal, darker) rather than nothing. */
const BANNER_HUES: Record<string, string> = {
  red: "#c4314b", orange: "#ca5010", yellow: "#986f0b", green: "#0b6a0b", teal: "#038387",
  blue: "#0078d4", purple: "#5c2e91", pink: "#e3008c", gray: "#5c6269", mulberry: "#a4262c",
};
function bannerColorOf(theme: string | null): string {
  if (!theme) return "var(--accent)";
  const dark = theme.toLowerCase().startsWith("dark");
  const key = Object.keys(BANNER_HUES).find((k) => theme.toLowerCase().includes(k));
  if (!key) return "var(--accent)";
  return dark ? `color-mix(in srgb, ${BANNER_HUES[key]} 80%, black)` : BANNER_HUES[key];
}

function Post({ p, fresh }: { p: TeamsPost; fresh: boolean }) {
  const long = p.text.length > FOLD_AT;
  const [open, setOpen] = useState(!long);
  const openLink = (url: string) => api.openMicrosoftUrl(url);

  return (
    <article className={`relative overflow-hidden rounded-lg transition-colors ${fresh ? "bg-accent/[0.07]" : "hover:bg-line/50"}`}>
      {fresh && <span className="absolute top-4 bottom-4 left-0 w-[3px] rounded-full bg-accent" aria-hidden />}
      {p.bannerImageUrl ? (
        <div className="flex h-24 items-center justify-center gap-2 border-b border-line bg-line/40 text-xs text-faint">
          <Icon d={PHOTO_ICON} className="size-5" />
          Photo jointe — pas affichable sans l'accord admin
        </div>
      ) : (
        p.bannerTitle && (
          <div
            className="flex items-center px-4 py-3 text-[15px] font-semibold text-white"
            style={{ background: `linear-gradient(135deg, ${bannerColorOf(p.bannerColor)}, color-mix(in srgb, ${bannerColorOf(p.bannerColor)} 70%, black))` }}
          >
            {p.bannerTitle}
          </div>
        )
      )}
      <div className="flex gap-3 px-3 py-3.5">
        <Avatar name={p.author} size={34} ring={false} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[13px] font-semibold text-fg">{p.author}</span>
            <span className="text-xs text-faint">{postDate(p.created)}</span>
            {p.channel && <span className="rounded-full border border-line px-1.5 py-0.5 text-[11px] text-faint">{p.channel}</span>}
            {fresh && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
                <span className="size-1.5 rounded-full bg-current" />
                Nouveau
              </span>
            )}
          </p>
          {p.subject && <p className="mt-1 font-medium text-fg">{p.subject}</p>}
          <div
            className={`relative mt-1 max-w-prose space-y-2 overflow-hidden text-[13px] leading-relaxed text-muted [&_a]:break-words [&_li]:marker:text-faint ${open ? "" : "max-h-28"}`}
          >
            {renderMarkdown(p.text, openLink)}
            {!open && <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-card to-transparent" aria-hidden />}
          </div>
          {long && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            {open ? "Replier" : "Lire la suite"}
            <Icon d={CHEVRON} className={`size-3 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        )}
        {(p.replies || p.url) && (
          <div className="mt-2.5 flex items-center gap-4 text-xs text-faint">
            {p.replies ? (
              <span>
                {p.replies} réponse{p.replies > 1 ? "s" : ""}
              </span>
            ) : null}
            {p.url && (
              <button
                type="button"
                onClick={() => api.openMicrosoftUrl(p.url!)}
                className="inline-flex items-center gap-1 font-medium text-muted hover:text-fg hover:underline"
              >
                <Icon d={EXTERNAL_ICON} className="size-3.5" />
                Ouvrir dans Teams
              </button>
            )}
          </div>
        )}
        </div>
      </div>
    </article>
  );
}

export function Teams({ version, onSettings }: Props) {
  const [status, setStatus] = useState<TeamsStatus | null>(null);
  const [readAt, setReadAt] = useState(() => localStorage.getItem(READ_KEY) ?? "");
  // The relay (mail, Cloudflare…) needs no Microsoft sign-in at all: only my.epitech.eu's own
  // token, which Epiplan already has. To Do and direct Graph reading do need a Microsoft account.
  const ready = Boolean(status?.relayConfigured || (status?.signedIn && (status.channel || status.useTodo)));
  const { data: posts, error, savedAt } = useCached<TeamsPost[]>(
    ready ? "teams:posts" : "teams:off",
    version,
    () => (ready ? api.teamsPosts() : Promise.resolve([])),
  );

  useEffect(() => {
    api.teamsStatus().then(setStatus).catch(() => setStatus(null));
  }, [version]);

  const unread = useMemo(() => (posts ?? []).filter((p) => readAt !== "" && p.created > readAt).length, [posts, readAt]);
  // Seen once the page shows them: a tick later, so the "Nouveau" markers still flash on open.
  useEffect(() => {
    if (!posts?.length) return;
    const id = window.setTimeout(() => {
      localStorage.setItem(READ_KEY, posts[0].created);
      setReadAt(posts[0].created);
    }, 2500);
    return () => window.clearTimeout(id);
  }, [posts]);

  const settingsButton = (
    <Button variant="outline" onClick={onSettings} title="Paramètres Teams">
      Paramètres
    </Button>
  );
  const header = (
    <PageHeader
      title="Teams"
      sub={
        status?.team && status.channel
          ? `${status.team.name} › ${status.channel.name}${unread > 0 ? ` · ${unread} nouveau${unread > 1 ? "x" : ""}` : ""}`
          : undefined
      }
    >
      {ready && settingsButton}
    </PageHeader>
  );

  if (!status) return <>{header}<Empty title="Chargement…" /></>;
  if (!ready)
    return (
      <>
        {header}
        <Empty title="Teams n'est pas connecté" text="Renseigne l'URL de ton relais dans Paramètres › Teams." />
        <div className="mt-4 flex justify-center">{settingsButton}</div>
      </>
    );
  if (error && !posts) return <>{header}<Empty title="Les messages n'ont pas pu être chargés" text={`${error} Réessaie avec Ctrl+R.`} /></>;
  if (!posts) return <>{header}<Empty title="Chargement des messages…" /></>;

  // Day-grouped, newest day first, posts within a day in their given (newest-first) order.
  const byDay: { day: string; title: string; posts: TeamsPost[] }[] = [];
  for (const p of posts) {
    const day = dayOf(p.created);
    const group = byDay.at(-1);
    if (group?.day === day) group.posts.push(p);
    else byDay.push({ day, title: dayTitle(p.created), posts: [p] });
  }

  return (
    <div>
      {header}
      <StaleNotice error={error} savedAt={savedAt} />
      {posts.length === 0 ? (
        <Empty title="Aucun message dans ce canal" text="Les nouveaux messages du canal suivi apparaîtront ici." />
      ) : (
        <div className="space-y-6">
          {byDay.map(({ day, title, posts: dayPosts }) => (
            <section key={day}>
              <h2 className="mb-1.5 px-3 text-xs font-semibold tracking-wide text-faint uppercase">{title}</h2>
              <div className="divide-y divide-line rounded-lg border border-line bg-card/50">
                {dayPosts.map((p) => (
                  <Post key={p.id} p={p} fresh={readAt !== "" && p.created > readAt} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
