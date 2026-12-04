import { useEffect, useState } from "react";
import { api, type TeamsPost, type TeamsStatus } from "../lib/api";
import { useCached } from "../lib/cache";
import { Button, Empty, PageHeader, StaleNotice } from "../components/ui";

type Props = { version: number; onSettings: () => void };

/** When the page was last opened: posts after it are marked "Nouveau". */
const READ_KEY = "planning.teamsReadAt";

export function postDate(iso: string, now = new Date()) {
  const d = new Date(iso);
  const minutes = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 6 * 60) return `il y a ${Math.round(minutes / 60)} h`;
  return d.toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function Teams({ version, onSettings }: Props) {
  const [status, setStatus] = useState<TeamsStatus | null>(null);
  const [readAt] = useState(() => localStorage.getItem(READ_KEY) ?? "");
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
  // Seen once the page shows them.
  useEffect(() => {
    if (posts?.length) localStorage.setItem(READ_KEY, posts[0].created);
  }, [posts]);

  const header = (
    <PageHeader
      title="Teams"
      sub={status?.team && status.channel ? `${status.team.name} › ${status.channel.name}` : undefined}
    />
  );

  if (!status) return <>{header}<Empty title="Chargement…" /></>;
  if (!ready)
    return (
      <>
        {header}
        <Empty
          title={status.signedIn ? "Aucun canal suivi" : "Teams n'est pas connecté"}
          text="Dans Paramètres › Teams : connecte ton compte Microsoft, puis choisis l'équipe et le canal à suivre."
        />
        <div className="mt-4 flex justify-center">
          <Button variant="outline" onClick={onSettings}>
            Ouvrir Paramètres
          </Button>
        </div>
      </>
    );
  if (error && !posts) return <>{header}<Empty title="Les messages n'ont pas pu être chargés" text={`${error} Réessaie avec Ctrl+R.`} /></>;
  if (!posts) return <>{header}<Empty title="Chargement des messages…" /></>;

  return (
    <div>
      {header}
      <StaleNotice error={error} savedAt={savedAt} />
      {posts.length === 0 ? (
        <Empty title="Aucun message dans ce canal" />
      ) : (
        <div className="divide-y divide-line border-y border-line">
          {posts.map((p) => {
            const fresh = readAt !== "" && p.created > readAt;
            return (
              <article key={p.id} className={`py-4 ${fresh ? "-mx-2 rounded-md bg-accent/[0.07] px-2" : ""}`}>
                <p className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                  <span className="font-medium text-fg">{p.author}</span>
                  <span className="text-faint">{postDate(p.created)}</span>
                  {fresh && <span className="text-xs font-medium text-accent">Nouveau</span>}
                </p>
                {p.subject && <p className="mt-1 font-medium text-fg">{p.subject}</p>}
                <p className="mt-1 max-w-prose text-[13px] leading-relaxed whitespace-pre-line text-muted">{p.text}</p>
                <div className="mt-2 flex items-center gap-3 text-xs text-faint">
                  {p.replies ? <span>{p.replies} réponse{p.replies > 1 ? "s" : ""}</span> : null}
                  {p.url && (
                    <button type="button" onClick={() => api.openMicrosoftUrl(p.url!)} className="hover:text-fg hover:underline">
                      Ouvrir dans Teams
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
