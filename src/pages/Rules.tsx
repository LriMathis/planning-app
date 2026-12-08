import { useState, type KeyboardEvent } from "react";
import { api } from "../lib/api";
import { sameName } from "../lib/followed";
import { parsePromotion, promotionLabel } from "../lib/promotions";
import type { Settings } from "../lib/types";
import { X } from "lucide-react";
import { Avatar, Button, FieldRow, PageHeader, Section, Switch, TextInput } from "../components/ui";

type Props = {
  settings: Settings;
  /** My cursus code, for "2029" typed in the promotions. */
  myCursus: string | null;
  notify: (text: string) => void;
  onSaved: (s: Settings) => void;
};

const LISTS = [
  { key: "always", title: "Toujours proposer", hint: "Les activités dont le titre contient un de ces mots passent en tête.", placeholder: "Mot-clé, puis Entrée" },
  { key: "people", title: "Personnes à suivre", hint: "Les activités ouvertes où ces personnes sont inscrites te sont proposées et ressortent dans Semaine. Écris le prénom et le nom comme sur l'intranet, majuscules et accents sans importance.", placeholder: "Nom complet, puis Entrée" },
  { key: "never", title: "Ne jamais proposer", hint: "Ces activités sont masquées dans Semaine quand « Masquer ce que mes règles excluent » est coché, et jamais proposées.", placeholder: "Mot-clé, puis Entrée" },
] as const;

type ListKey = (typeof LISTS)[number]["key"];

function Chips({ words, tone, onRemove, avatars }: { words: string[]; tone: "accent" | "red"; onRemove: (w: string) => void; avatars?: boolean }) {
  if (words.length === 0) return <p className="text-[13px] text-muted">Aucun pour l'instant.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {words.map((w) => (
        <span
          key={w}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full pr-1 text-[13px] font-semibold ${avatars ? "pl-1" : "pl-3"} ${
            tone === "accent" ? "bg-accent-soft text-accent-soft-foreground" : "bg-danger-soft text-danger-soft-foreground"
          }`}
        >
          {avatars && <Avatar name={w} size={24} ring={false} />}
          {w}
          <button type="button" onClick={() => onRemove(w)} className="grid size-6 place-items-center rounded-full opacity-80 hover:bg-white/10 hover:opacity-100" aria-label={`Retirer ${w}`}>
            <X className="size-3.5" aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <FieldRow label={label}>
      <Switch label={label} checked={checked} onChange={onChange} />
    </FieldRow>
  );
}

function NumberField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="font-medium text-fg">{label}</span>
      <TextInput
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))}
        className="tnum w-24! text-right"
      />
    </label>
  );
}

export function Rules({ settings, myCursus, notify, onSaved }: Props) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [input, setInput] = useState<Partial<Record<ListKey, string>>>({});
  const [saving, setSaving] = useState(false);
  const [promoInput, setPromoInput] = useState("");

  const addPromotion = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || !promoInput.trim()) return;
    const pair = parsePromotion(promoInput, myCursus);
    if (!pair) {
      notify("Écris l'année de la promotion (2029), ou cursus:année (MSC:2027).");
      return;
    }
    const list = draft.promotions ?? [];
    if (!list.includes(pair)) patch({ promotions: [...list, pair] });
    setPromoInput("");
  };
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  const patch = (p: Partial<Settings>) => setDraft((d) => ({ ...d, ...p }));

  const add = (key: ListKey) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const raw = (input[key] ?? "").trim().replace(/\s+/g, " ");
    // Names keep their spelling ("Sovann DUFRESNE"); keywords are stored in lower case.
    const word = key === "people" ? raw : raw.toLowerCase();
    const exists = draft[key].some((w) => (key === "people" ? sameName(w, word) : w === word));
    if (word && !exists) patch({ [key]: [...draft[key], word] } as Partial<Settings>);
    setInput((i) => ({ ...i, [key]: "" }));
  };

  const remove = (key: ListKey, word: string) =>
    patch({
      [key]: draft[key].filter((w) => w !== word),
      // Someone no longer followed loses their shown schedule too.
      ...(key === "people" ? { schedules: (draft.schedules ?? []).filter((w) => !sameName(w, word)) } : {}),
    } as Partial<Settings>);

  const showsSchedule = (name: string) => (draft.schedules ?? []).some((w) => sameName(w, name));
  const setSchedule = (name: string, on: boolean) =>
    patch({
      schedules: on
        ? [...(draft.schedules ?? []), name]
        : (draft.schedules ?? []).filter((w) => !sameName(w, name)),
    });

  const save = async () => {
    setSaving(true);
    try {
      await api.saveSettings(draft);
      onSaved(draft);
      notify("Règles enregistrées dans rules.md");
    } catch (e) {
      notify(`Échec : ${String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 pb-16">
      <PageHeader title="Règles" sub="Ce qui t'est proposé et ce qui est masqué. Elles sont enregistrées dans rules.md." />
      {LISTS.map((list) => (
        <Section key={list.key} title={list.title} hint={list.hint}>
          <div className="space-y-3 px-4 py-3">
            <Chips
              words={draft[list.key]}
              tone={list.key === "never" ? "red" : "accent"}
              avatars={list.key === "people"}
              onRemove={(w) => remove(list.key, w)}
            />
            <TextInput
              value={input[list.key] ?? ""}
              onChange={(e) => setInput((i) => ({ ...i, [list.key]: e.target.value }))}
              onKeyDown={add(list.key)}
              placeholder={list.placeholder}
              aria-label={list.title}
            />
          </div>
        </Section>
      ))}

      <Section
        title="Emplois du temps visibles"
        hint="Choisis les personnes suivies dont tu veux voir le planning dans Semaine. Il est reconstitué à partir des listes d'inscrits : seulement les activités de ton cursus et semestre, l'intranet refuse les autres. Reste dans l'app, n'est pas écrit dans rules.md."
      >
        {draft.people.length === 0 ? (
          <p className="px-4 py-3 text-[13px] text-muted">Ajoute d'abord des personnes à suivre.</p>
        ) : (
          draft.people.map((name) => (
            <FieldRow key={name} label={name}>
              <Switch label={`Voir l'emploi du temps de ${name}`} checked={showsSchedule(name)} onChange={(v) => setSchedule(name, v)} />
            </FieldRow>
          ))
        )}
      </Section>

      <Section
        title="Promotions suivies"
        hint="Leur planning s'affiche dans Semaine : toutes les activités des modules de cette promotion. L'intranet ne dit pas qui y est inscrit hors de ton cursus."
      >
        <div className="space-y-3 px-4 py-3">
          {(draft.promotions ?? []).length === 0 ? (
            <p className="text-[13px] text-muted">Aucune pour l'instant.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(draft.promotions ?? []).map((p) => (
                <span key={p} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-soft pr-1 pl-3 text-[13px] font-semibold text-accent-soft-foreground">
                  {promotionLabel(p, myCursus)}
                  <button
                    type="button"
                    onClick={() => patch({ promotions: (draft.promotions ?? []).filter((x) => x !== p) })}
                    className="grid size-6 place-items-center rounded-full opacity-80 hover:bg-white/10 hover:opacity-100"
                    aria-label={`Retirer ${promotionLabel(p, myCursus)}`}
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </span>
              ))}
            </div>
          )}
          <TextInput
            value={promoInput}
            onChange={(e) => setPromoInput(e.target.value)}
            onKeyDown={addPromotion}
            placeholder="Année de promotion (2029), puis Entrée"
            aria-label="Ajouter une promotion"
          />
        </div>
      </Section>

      <Section title="Horaires et week-end">
        <Toggle label="Pas le week-end" checked={draft.noWeekends} onChange={(v) => patch({ noWeekends: v })} />
        <NumberField label="Pas avant (heure)" value={draft.earliestHour} min={0} max={23} onChange={(v) => patch({ earliestHour: v })} />
        <NumberField label="Pas après (heure, 24 = pas de limite)" value={draft.latestHour} min={1} max={24} onChange={(v) => patch({ latestHour: v })} />
      </Section>

      <Section title="Préférences">
        <NumberField label="Activités optionnelles max. par jour" value={draft.maxOptionalPerDay} min={0} max={10} onChange={(v) => patch({ maxOptionalPerDay: v })} />
        <Toggle label="Éviter les chevauchements" checked={draft.avoidOverlaps} onChange={(v) => patch({ avoidOverlaps: v })} />
        <NumberField label="Alerte si un module ferme dans (jours)" value={draft.alertDays} min={1} max={60} onChange={(v) => patch({ alertDays: v })} />
      </Section>

      {dirty && (
        <div className="popup-in sticky bottom-4 flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-card-2/95 px-5 py-3 shadow-overlay backdrop-blur-md">
          <p className="font-semibold text-fg">Modifications non enregistrées</p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setDraft(settings)}>
              Annuler
            </Button>
            <Button variant="primary" disabled={saving} onClick={save}>
              Enregistrer
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
