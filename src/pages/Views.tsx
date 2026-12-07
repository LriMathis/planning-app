import { PageHeader } from "../components/ui";
import type { MouliView } from "../lib/mouli";
import { HistoryPage, Results, RunPage } from "./Mouli";
import { ProjectList, ProjectPage } from "./Projects";

type Props = {
  /** The page's own list: the latest results (Mouli) or the projects (Projets). */
  root: "results" | "projects";
  version: number;
  /** Views opened so far, the current one last (kept by App). */
  stack: MouliView[];
  onStack: (stack: MouliView[]) => void;
  onOpenEvent: (id: number) => void;
  onSettings: () => void;
  onChanged: () => void;
  notify: (text: string) => void;
};

/**
 * The Mouli and Projets pages: a list, then the views opened from it (a run, a history, a
 * project), each with "Retour". Both pages can open the same views, so a run opened from a
 * project stays in Projets.
 */
export function Views({ root, version, stack, onStack, onOpenEvent, onSettings, onChanged, notify }: Props) {
  const view = stack.at(-1) ?? { kind: root };
  const open = (v: MouliView | null) => v && onStack([...stack, v]);
  const back = () => onStack(stack.length > 1 ? stack.slice(0, -1) : [{ kind: root }]);

  switch (view.kind) {
    case "run":
      return <RunPage key={`${view.projectInstanceId}:${view.runId}`} view={view} open={open} back={back} />;
    case "history":
      return <HistoryPage view={view} version={version} open={open} back={back} />;
    case "project":
      return (
        <ProjectPage key={view.id} view={view} version={version} open={open} back={back} onOpenEvent={onOpenEvent} onSettings={onSettings} onChanged={onChanged} notify={notify} />
      );
    case "projects":
      return <ProjectList version={version} open={open} onSettings={onSettings} />;
    default:
      return (
        <div>
          <PageHeader title="Mouli" sub="Dernier passage de la moulinette sur chaque projet." />
          <Results version={version} open={open} />
        </div>
      );
  }
}
