import { Layers, TriangleAlert } from "lucide-react";
import { RETRY } from "../lib/platform";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import { moduleColor } from "../lib/colors";
import { longDay } from "../lib/format";
import type { ModuleView, Settings } from "../lib/types";
import { Empty, PageHeader, Pill, Section, StaleNotice } from "../components/ui";

const DAY_MS = 86_400_000;

function daysLeft(iso: string) {
  return Math.floor((Date.parse(iso) - Date.now()) / DAY_MS);
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

type Props = { settings: Settings; version: number };

export function Modules({ settings, version }: Props) {
  const { data: modules, error, savedAt } = useCached<ModuleView[]>("modules", version, api.modules);

  const header = (
    <PageHeader
      title="Modules"
      sub={
        modules
          ? `Inscrit à ${plural(modules.filter((m) => m.registered).length, "module")} sur ${modules.length}.`
          : undefined
      }
    />
  );

  if (error && !modules)
    return (
      <>
        {header}
        <Empty icon={<TriangleAlert className="size-5" />} title="Les modules n'ont pas pu être chargés" text={`${error} ${RETRY}`} />
      </>
    );
  if (!modules) return <>{header}<Empty icon={<Layers className="size-5" />} title="Chargement des modules…" /></>;

  const todo = modules.filter((m) => !m.registered).map((m) => ({ m, left: daysLeft(m.registrationClosesAt) }));
  const urgent = todo
    .filter((x) => x.m.registrationOpen && x.left <= settings.alertDays)
    .sort((a, b) => a.left - b.left);
  const open = todo.filter((x) => x.m.registrationOpen && x.left > settings.alertDays).sort((a, b) => a.left - b.left);
  const closed = todo.filter((x) => !x.m.registrationOpen);
  const mine = modules.filter((m) => m.registered).sort((a, b) => a.unitCode.localeCompare(b.unitCode));

  return (
    <div className="space-y-4 pb-6">
      {header}
      <StaleNotice error={error} savedAt={savedAt} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
        <Stat label="Inscrit" value={mine.length} tone="text-success-soft-foreground" />
        <Stat label="Pas encore inscrit" value={todo.length} tone="text-accent-soft-foreground" />
        <Stat label="Ferment bientôt" value={urgent.length} tone={urgent.length ? "text-danger-soft-foreground" : "text-fg"} />
      </div>

      {urgent.length > 0 && (
        <Section title="Ferment bientôt" hint={`Dans ${plural(settings.alertDays, "jour")} ou moins`}>
          {urgent.map(({ m, left }) => (
            <Row key={m.unitInstanceId} m={m}>
              <span className="flex flex-col items-end gap-1 text-right">
                <Pill tone="full">{left <= 0 ? "Ferme aujourd'hui" : `Ferme dans ${plural(left, "jour")}`}</Pill>
                <span className="text-xs text-muted">{longDay(m.registrationClosesAt)}</span>
              </span>
            </Row>
          ))}
        </Section>
      )}

      <Section title="Pas encore inscrit" hint={todo.length ? plural(todo.length, "module") : undefined}>
        {todo.length === 0 && <p className="px-4 py-3 text-[13px] text-muted">Tu es inscrit à tous les modules proposés.</p>}
        {open.map(({ m, left }) => (
          <Row key={m.unitInstanceId} m={m}>
            <span className="flex flex-col items-end gap-1 text-right">
              <Pill tone="open">{plural(left, "jour")}</Pill>
              <span className="text-xs text-muted">Jusqu'au {longDay(m.registrationClosesAt).toLowerCase()}</span>
            </span>
          </Row>
        ))}
        {closed.map(({ m }) => (
          <Row key={m.unitInstanceId} m={m}>
            <Pill tone="closed">Inscriptions fermées</Pill>
          </Row>
        ))}
      </Section>

      <Section title="Mes modules" hint={plural(mine.length, "module")}>
        {mine.length === 0 && <p className="px-4 py-3 text-[13px] text-muted">Aucun module pour l'instant.</p>}
        {mine.map((m) => (
          <Row key={m.unitInstanceId} m={m}>
            <Pill tone="ok">Inscrit</Pill>
          </Row>
        ))}
      </Section>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-[20px] bg-card p-5">
      <p className={`tnum text-[28px] leading-none font-bold tracking-tight ${tone}`}>{value}</p>
      <p className="mt-1.5 text-[13px] text-muted">{label}</p>
    </div>
  );
}

function Row({ m, children }: { m: ModuleView; children: React.ReactNode }) {
  const color = moduleColor(m.unitCode);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-[12px]" style={{ background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}>
        <Layers className="size-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate font-semibold text-fg">{m.name.replace(/^[A-Z]\d+ - /, "")}</p>
        <p className="truncate text-xs text-muted">{m.unitCode}</p>
      </div>
      {children}
    </div>
  );
}
