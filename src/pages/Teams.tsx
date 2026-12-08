import { useEffect, useMemo, useState } from "react";
import { RETRY } from "../lib/platform";
import { api, type TeamsPost, type TeamsStatus } from "../lib/api";
import { useCached } from "../lib/cache";
import { renderMarkdown } from "../lib/markdown";
import { bannerColorOf, postDate, teamsReady } from "../lib/teams";
import { ChevronDown, ExternalLink, MessageSquare, MessageSquareOff, Settings, TriangleAlert } from "lucide-react";
import { Avatar, Button, Empty, PageHeader, Pill, StaleNotice } from "../components/ui";

type Props = { version: number; onSettings: () => void };

/** When the page was last opened: posts after it are marked "Nouveau". */
const READ_KEY = "planning.teamsReadAt";
/** Longer than this, a message starts folded with a "Lire la suite". */
const FOLD_AT = 360;

/** "Vendredi 4 décembre" for a real UTC instant, in the reader's own timezone. */
function dayTitle(iso: string) {
  const s = new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return s.replace(/^./, (c) => c.toUpperCase());
}
const dayOf = (iso: string) => new Date(iso).toDateString();

function Post({ p, fresh }: { p: TeamsPost; fresh: boolean }) {
  const long = p.text.length > FOLD_AT;
  const [open, setOpen] = useState(!long);
  const openLink = (url: string) => api.openMicrosoftUrl(url);

  return (
    <article className={`relative overflow-hidden transition-colors ${fresh ? "bg-accent-soft/40" : ""}`}>
      {fresh && <span className="absolute top-5 bottom-5 left-0 w-[3px] rounded-full bg-accent" aria-hidden />}
      {/* Only Teams' own pre-generated colour banners (e.g. the Bingo one): a real uploaded photo
          can't be shown (needs admin-gated Graph access), so a message with one gets no banner at
          all rather than a placeholder — see bannerImageUrl in lib/api.ts for why. */}
      {p.bannerColor && (
        <div
          className="mx-4 mt-4 flex items-center rounded-[14px] px-4 py-3 text-[15px] font-bold text-white"
          style={{ background: `linear-gradient(135deg, ${bannerColorOf(p.bannerColor)}, color-mix(in srgb, ${bannerColorOf(p.bannerColor)} 70%, black))` }}
        >
          {p.bannerTitle}
        </div>
      )}
      <div className="flex gap-3 px-4 py-4">
        <Avatar name={p.author} size={40} ring={false} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-fg">{p.author}</span>
            <span className="text-xs text-muted">{postDate(p.created)}</span>
            {p.channel && <Pill tone="closed">{p.channel}</Pill>}
            {fresh && <Pill tone="open">Nouveau</Pill>}
          </p>
          {p.subject && <p className="mt-1.5 text-base font-bold text-fg">{p.subject}</p>}
          <div
            className={`mt-1.5 max-w-prose space-y-2 overflow-hidden leading-relaxed text-fg-2 [&_a]:break-words [&_a]:text-accent-soft-foreground [&_li]:marker:text-muted ${open ? "" : "max-h-28"}`}
            style={open ? undefined : { maskImage: "linear-gradient(to bottom, black 65%, transparent)", WebkitMaskImage: "linear-gradient(to bottom, black 65%, transparent)" }}
          >
            {renderMarkdown(p.text, openLink)}
          </div>
          {long && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="mt-1.5 inline-flex items-center gap-1 text-[13px] font-semibold text-accent-soft-foreground hover:underline"
            >
              {open ? "Replier" : "Lire la suite"}
              <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            </button>
          )}
          {(p.replies || p.url) && (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted">
              {p.replies ? (
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquare className="size-3.5" aria-hidden />
                  {p.replies} réponse{p.replies > 1 ? "s" : ""}
                </span>
              ) : null}
              {p.url && (
                <Button size="sm" variant="neutral" onClick={() => api.openMicrosoftUrl(p.url!)}>
                  <ExternalLink className="size-3.5" />
                  Ouvrir dans Teams
                </Button>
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
  const ready = teamsReady(status);
  const { data: posts, error, savedAt } = useCached<TeamsPost[]>(
    ready ? "teams:posts" : "teams:off",
    version,
    () => (ready ? api.teamsPosts() : Promise.resolve([])),
  );

  useEffect(() => {
    api.teamsStatus().then(setStatus).catch(() => setStatus(null));
  }, [version]);

  // The messages are on screen now: a Teams popup still open has nothing more to say.
  useEffect(() => {
    api.closeTeamsPopup().catch(() => undefined);
  }, []);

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
      <Settings className="size-4" />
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

  if (!status) return <>{header}<Empty icon={<MessageSquare className="size-5" />} title="Chargement…" /></>;
  if (!ready)
    return (
      <>
        {header}
        <div className="rounded-[20px] bg-card pb-6">
          <Empty icon={<MessageSquareOff className="size-5" />} title="Teams n'est pas connecté" text="Demande une URL au relais dans Paramètres › Teams." />
          <div className="-mt-8 flex justify-center">{settingsButton}</div>
        </div>
      </>
    );
  if (error && !posts)
    return (
      <>
        {header}
        <Empty icon={<TriangleAlert className="size-5" />} title="Les messages n'ont pas pu être chargés" text={`${error} ${RETRY}`} />
      </>
    );
  if (!posts) return <>{header}<Empty icon={<MessageSquare className="size-5" />} title="Chargement des messages…" /></>;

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
        <Empty icon={<MessageSquare className="size-5" />} title="Aucun message dans ce canal" text="Les nouveaux messages du canal suivi apparaîtront ici." />
      ) : (
        <div className="space-y-5">
          {byDay.map(({ day, title, posts: dayPosts }) => (
            <section key={day}>
              <h2 className="mb-2 px-1 text-xs font-semibold tracking-[0.04em] text-muted uppercase">{title}</h2>
              <div className="divide-y divide-line overflow-hidden rounded-[20px] bg-card">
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
