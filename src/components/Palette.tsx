import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { moduleColor } from "../lib/colors";
import { hm, shortDay } from "../lib/format";
import { SHORTCUTS } from "../lib/shortcuts";
import { fold } from "../lib/text";
import { isAndroid, useBackClose } from "../lib/platform";
import type { WeekItem } from "../lib/types";
import { CornerDownLeft, Search } from "lucide-react";
import { Kbd, useDialogFocus } from "./ui";

export type Command = { id: string; label: string; hint?: string; group: string; run: () => void; color?: string };


function Overlay({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, onClose);
  useBackClose(onClose);
  return (
    <div
      role="presentation"
      className={
        isAndroid
          ? "fixed inset-0 z-50 flex bg-background"
          : "fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-[2px]"
      }
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={label}
        className={
          isAndroid
            ? "dialog-in flex h-full w-full flex-col overflow-y-auto bg-card outline-none"
            : "dialog-in w-full max-w-xl overflow-hidden rounded-[20px] bg-card shadow-overlay outline-none"
        }
      >
        {children}
      </div>
    </div>
  );
}

export function Palette({
  commands,
  items,
  onOpenEvent,
  onClose,
}: {
  commands: Command[];
  items: WeekItem[];
  onOpenEvent: (id: number) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const results = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const match = (text: string) => words.every((w) => fold(text).includes(w));
    const events: Command[] = items
      .filter(({ event: e }) => !words.length || match(`${e.title} ${e.module.code} ${e.module.name} ${shortDay(e.start)}`))
      .sort((a, b) => a.event.start.localeCompare(b.event.start))
      .slice(0, words.length ? 12 : 6)
      .map(({ event: e }) => ({
        id: `ev${e.id}`,
        group: words.length ? "Activités" : "Prochaines activités",
        label: e.title,
        hint: `${shortDay(e.start)}, ${hm(e.start)}${e.registered ? ", inscrit" : ""}`,
        color: moduleColor(e.module.code),
        run: () => onOpenEvent(e.id),
      }));
    const cmds = commands.filter((c) => !words.length || match(`${c.label} ${c.hint ?? ""} ${c.group}`));
    return [...events, ...cmds];
  }, [q, items, commands, onOpenEvent]);


  // Keep the option chosen with ↑ / ↓ visible in long lists.
  useEffect(() => {
    document.getElementById(`palette-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  let lastGroup = "";
  return (
    <Overlay label="Recherche" onClose={onClose}>
      <div className="flex items-center gap-3 border-b border-line px-5">
      <Search className="size-[18px] shrink-0 text-muted" aria-hidden />
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(results.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter") run(results[active]);
        }}
        placeholder="Chercher une activité, un module, une page…"
        aria-label="Chercher"
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        aria-controls="palette-results"
        aria-activedescendant={results[active] ? `palette-opt-${active}` : undefined}
        className="h-14 min-w-0 flex-1 bg-transparent text-base text-fg outline-none focus-visible:outline-none"
      />
      {isAndroid ? (
        <button type="button" onClick={onClose} className="-mr-2 h-11 shrink-0 rounded-[12px] px-3 text-[14px] font-semibold text-accent-soft-foreground">
          Fermer
        </button>
      ) : (
        <Kbd>Échap</Kbd>
      )}
      </div>
      {/* WAI-ARIA combobox: focus stays in the input, which points at the active option. */}
      <div id="palette-results" role="listbox" aria-label="Résultats" className={isAndroid ? "min-h-0 flex-1 overflow-y-auto p-2" : "max-h-[50vh] overflow-y-auto p-2"}>
        {results.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-muted">Aucun résultat pour « {q} ».</p>}
        {results.map((c, i) => {
          const header = c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          return (
            <div key={c.id} role="presentation">
              {header && (
                <p role="presentation" className="px-3 pt-3 pb-1.5 text-[11px] font-semibold tracking-[0.04em] text-muted uppercase">
                  {header}
                </p>
              )}
              <div
                id={`palette-opt-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => run(c)}
                onKeyDown={(e) => e.key === "Enter" && run(c)}
                className={`flex h-11 cursor-pointer items-center gap-3 rounded-[12px] px-3 ${i === active ? "bg-accent text-accent-foreground" : "text-fg-2"}`}
              >
                {c.color && <span className="size-2 shrink-0 rounded-full" style={{ background: c.color }} />}
                <span className="min-w-0 flex-1 truncate font-medium">{c.label}</span>
                {c.hint && <span className={`shrink-0 text-xs ${i === active ? "opacity-85" : "text-muted"}`}>{c.hint}</span>}
                {i === active && <CornerDownLeft className="size-3.5 shrink-0" aria-hidden />}
              </div>
            </div>
          );
        })}
      </div>
      <p className={`gap-4 border-t border-line px-5 py-3 text-xs text-muted ${isAndroid ? "hidden" : "flex"}`}>
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> choisir
        </span>
        <span className="flex items-center gap-1">
          <Kbd>Entrée</Kbd> ouvrir
        </span>
        <span className="flex items-center gap-1">
          <Kbd>Échap</Kbd> fermer
        </span>
      </p>
    </Overlay>
  );
}

export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  return (
    <Overlay label="Raccourcis clavier" onClose={onClose}>
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="text-lg font-bold text-fg">Raccourcis clavier</h2>
        <Kbd>Échap</Kbd>
      </div>
      <ul className="max-h-[60vh] overflow-y-auto p-2">
        {SHORTCUTS.map((s) => (
          <li key={s.label + s.keys.join()} className="flex items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-[13px] hover:bg-card-2">
            <span className="text-fg-2">
              {s.label}
              {s.where && <span className="text-muted"> ({s.where})</span>}
            </span>
            <span className="flex gap-1">
              {s.keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Overlay>
  );
}
