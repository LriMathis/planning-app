// The app's building blocks, drawn with HeroUI (@heroui/react) in the look of the mockup:
// cards of radius 20, buttons and fields of 44 px with radius 14, pill chips, segmented tabs.

import { useEffect, useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import {
  Button as HButton,
  Chip,
  Input as HInput,
  Kbd as HKbd,
  ListBox,
  ProgressBar,
  Select as HSelect,
  Switch as HSwitch,
  Tabs,
} from "@heroui/react";
import { CircleAlert, X } from "lucide-react";
import { moduleColor } from "../lib/colors";
import { initials, usePeople, withPeople } from "../lib/followed";
import { longDay, ymd } from "../lib/format";

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  /** primary: filled accent · accent: flat accent · neutral: grey · outline · ghost · danger: flat red. */
  variant?: "primary" | "accent" | "neutral" | "ghost" | "outline" | "danger" | "solid-danger";
  disabled?: boolean;
  title?: string;
  className?: string;
  size?: "sm" | "md";
  /** Square button holding an icon: `title` becomes its accessible name. */
  iconOnly?: boolean;
};

const VARIANTS = {
  primary: "primary",
  accent: "secondary",
  neutral: "tertiary",
  ghost: "ghost",
  outline: "outline",
  danger: "danger-soft",
  "solid-danger": "danger",
} as const;

export function Button({ children, onClick, variant = "ghost", disabled, title, className = "", size = "md", iconOnly }: ButtonProps) {
  return (
    <HButton
      variant={VARIANTS[variant]}
      size={size}
      isIconOnly={iconOnly}
      isDisabled={disabled}
      onPress={onClick}
      aria-label={iconOnly ? title : undefined}
      // React Aria drops `title`: the native tooltip is set on the rendered <button>.
      render={title ? (props) => <button {...props} title={title} /> : undefined}
      className={`shrink-0 ${className}`}
    >
      {children}
    </HButton>
  );
}

const PILL = {
  ok: "success",
  open: "accent",
  closed: "default",
  full: "danger",
  warn: "warning",
} as const;

/** A status as a flat chip (pill). */
export function Pill({ tone, children, className = "" }: { tone: keyof typeof PILL; children: ReactNode; className?: string }) {
  return (
    <Chip color={PILL[tone]} variant="soft" className={className}>
      {children}
    </Chip>
  );
}

/** Flat chip in the secondary colour (violet), for what the rules propose. */
export function SecondaryChip({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-secondary-soft px-2.5 text-xs font-semibold whitespace-nowrap text-secondary-soft-foreground">{children}</span>;
}

/** Module code with its family colour. */
export function ModuleTag({ code }: { code: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted">
      <span className="size-2 rounded-full" style={{ background: moduleColor(code) }} />
      {code}
    </span>
  );
}

export function PageHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-center gap-3 px-1">
      <div className="min-w-0 flex-1 basis-60">
        <h1 className="text-[28px] leading-tight font-bold tracking-tight text-fg">{title}</h1>
        {sub && <p className="mt-0.5 text-muted">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

/** Small capitals above a card's content ("PROCHAINE ACTIVITÉ"). */
export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-xs font-semibold tracking-[0.04em] text-muted uppercase ${className}`}>{children}</p>;
}

/** A surface card: radius 20, padding 20. */
export function Card({ children, className = "", label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <section aria-label={label} className={`rounded-[20px] bg-card p-5 ${className}`}>
      {children}
    </section>
  );
}

/** A titled card of rows separated by hairlines. */
export function Section({ title, hint, action, children }: { title?: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-[20px] bg-card">
      {title && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-5 pt-5 pb-2">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-fg">{title}</h2>
            {hint && <p className="mt-0.5 max-w-prose text-[13px] text-muted">{hint}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={`divide-y divide-line px-1 ${title ? "pb-2" : "py-2"}`}>{children}</div>
    </section>
  );
}

export function Empty({ title, text, icon }: { title: string; text?: string; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      {icon && <span className="mb-3 grid size-12 place-items-center rounded-[14px] bg-card-2 text-muted">{icon}</span>}
      <p className="font-semibold text-fg">{title}</p>
      {text && <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">{text}</p>}
    </div>
  );
}

/** "aujourd'hui à 14:32", "lundi 2 novembre à 18:05" */
export function savedLabel(at: number, now = new Date()) {
  const d = new Date(at);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return ymd(d) === ymd(now) ? `aujourd'hui à ${time}` : `${longDay(`${ymd(d)}T12:00`).toLowerCase()} à ${time}`;
}

/** Shown above data that could not be refreshed (offline, session expired): what you see and why. */
export function StaleNotice({ error, savedAt }: { error?: string; savedAt?: number }) {
  if (!error) return null;
  return (
    <p role="status" className="my-3 flex items-start gap-2.5 rounded-[14px] bg-warning-soft px-4 py-3 text-[13px] text-fg-2">
      <CircleAlert className="mt-px size-4 shrink-0 text-warning-soft-foreground" aria-hidden />
      <span>
        <span className="font-semibold text-warning-soft-foreground">Pas à jour{savedAt ? ` (chargé ${savedLabel(savedAt)})` : ""}.</span> {error}
      </span>
    </p>
  );
}

/** Segmented tabs (Semaine / Mois…): HeroUI Tabs without panels, the chosen one raised. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className = "",
}: {
  value: T;
  options: { value: T; label: string; count?: number; countTone?: "danger" | "default" }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <Tabs
      className={`w-fit max-w-full ${className}`}
      selectedKey={`k:${value}`}
      onSelectionChange={(k) => {
        const o = options.find((x) => `k:${x.value}` === String(k));
        if (o) onChange(o.value);
      }}
    >
      <Tabs.ListContainer>
        <Tabs.List aria-label={label}>
          {options.map((o) => (
            <Tabs.Tab key={String(o.value)} id={`k:${o.value}`}>
              <span className="flex items-center gap-2">
                {o.label}
                {o.count !== undefined && (
                  <span
                    className={`tnum rounded-full px-[7px] text-xs leading-5 font-semibold ${
                      o.countTone === "danger" && o.count > 0 ? "bg-danger-soft text-danger-soft-foreground" : "bg-card-3 text-fg-2"
                    }`}
                  >
                    {o.count}
                  </span>
                )}
              </span>
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
    </Tabs>
  );
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * Modal focus handling: focus moves into the dialog when it opens, Tab cycles inside it,
 * Esc closes it, and focus returns to what was focused before.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, onClose: () => void, autoFocus = true) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (autoFocus) (el?.querySelector<HTMLElement>(FOCUSABLE) ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      // A select's list open inside the dialog closes first.
      if (e.key === "Escape" && !(e.target instanceof Element && e.target.closest('[role="listbox"]'))) {
        e.stopPropagation();
        close.current();
      } else if (e.key === "Tab" && el) {
        const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [ref, autoFocus]);
}

/** Side sheet floating on the right (Esc or click outside closes it). */
export function Panel({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useDialogFocus(ref, onClose);

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-40 flex justify-end bg-black/60 p-0 backdrop-blur-[2px] sm:p-3"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={label}
        className="panel-in flex h-full w-full max-w-[460px] flex-col overflow-hidden bg-card shadow-overlay outline-none sm:rounded-[20px]"
      >
        {children}
      </aside>
    </div>
  );
}

/** Round close button of panels and dialogs. */
export function CloseButton({ onClick, title = "Fermer (Échap)" }: { onClick: () => void; title?: string }) {
  return (
    <Button variant="neutral" size="sm" iconOnly title={title} onClick={onClick} className="rounded-full">
      <X className="size-4" />
    </Button>
  );
}

/** `onOpen`: the toast is a button leading to what it announces (a new moulinette result). */
export function Toast({ text, onOpen }: { text: string; onOpen?: () => void }) {
  const style =
    "popup-in fixed bottom-24 left-1/2 z-50 md:bottom-6 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-[14px] bg-card-2 px-4 py-3 text-[13px] font-medium text-fg shadow-overlay";
  if (onOpen)
    return (
      <div role="status" className={style}>
        <button type="button" onClick={onOpen} className="text-left">
          {text} <span className="ml-1 font-semibold text-accent-soft-foreground">Voir</span>
        </button>
      </div>
    );
  return (
    <div role="status" className={style}>
      {text}
    </div>
  );
}

/** A labelled setting: text on the left, control on the right (below it in a narrow window). */
export function FieldRow({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-4 py-3.5">
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium text-fg">{label}</p>
        {hint && <p className="mt-0.5 text-[13px] text-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <HSwitch isSelected={checked} onChange={onChange} isDisabled={disabled} aria-label={label}>
      <HSwitch.Content>
        <HSwitch.Control>
          <HSwitch.Thumb />
        </HSwitch.Control>
      </HSwitch.Content>
    </HSwitch>
  );
}

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className = "",
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <HSelect
      aria-label={label}
      value={`k:${value}`}
      onChange={(k) => {
        const o = options.find((x) => `k:${x.value}` === String(k));
        if (o) onChange(o.value);
      }}
      className={`min-w-0 ${className}`}
    >
      <HSelect.Trigger className="min-w-36">
        <HSelect.Value className="truncate" />
        <HSelect.Indicator />
      </HSelect.Trigger>
      <HSelect.Popover className="min-w-(--trigger-width)">
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={String(o.value)} id={`k:${o.value}`} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </HSelect.Popover>
    </HSelect>
  );
}

/** A text field (HeroUI Input): 44 px, radius 14. */
export function TextInput({ className = "", ...props }: ComponentProps<"input">) {
  return <HInput {...props} className={`w-full ${className}`} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <HKbd>
      <HKbd.Content>{children}</HKbd.Content>
    </HKbd>
  );
}

/** 8 px progress bar (HeroUI ProgressBar). */
export function Bar({ value, tone = "accent", label }: { value: number; tone?: "accent" | "success" | "warning" | "danger" | "info"; label: string }) {
  return (
    <ProgressBar
      aria-label={label}
      value={Math.max(0, Math.min(100, value))}
      color={tone === "info" ? "accent" : tone}
      className={tone === "info" ? "progress-bar--info" : undefined}
    >
      <ProgressBar.Track>
        <ProgressBar.Fill />
      </ProgressBar.Track>
    </ProgressBar>
  );
}

const RING_TONE = { success: "var(--success)", warning: "var(--warning)", danger: "var(--danger)", accent: "var(--accent)", default: "var(--surface-tertiary)" };

/** Progress ring with the value in its middle (and an optional second line). */
export function Ring({
  percent,
  size = 64,
  stroke = 7,
  tone,
  label,
  center,
  sub,
}: {
  percent: number | null;
  size?: number;
  stroke?: number;
  tone: keyof typeof RING_TONE;
  label: string;
  center: string;
  sub?: string;
}) {
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent ?? 0));
  const big = size >= 100;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-secondary)" strokeWidth={stroke} />
      {p > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={RING_TONE[tone]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(p / 100) * c} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
      <text
        x={size / 2}
        y={sub ? size / 2 + 2 : size / 2 + (big ? 10 : 5)}
        textAnchor="middle"
        className="tnum fill-fg font-bold"
        style={{ fontSize: big ? 28 : Math.round(size * 0.23) }}
      >
        {center}
      </text>
      {sub && (
        <text x={size / 2} y={size / 2 + 22} textAnchor="middle" className="fill-muted" style={{ fontSize: 12 }}>
          {sub}
        </text>
      )}
    </svg>
  );
}

/** 40 px tinted square holding an icon (list rows of the mockup). */
export function IconTile({ children, tone = "accent" }: { children: ReactNode; tone?: "accent" | "success" | "warning" | "danger" | "secondary" | "default" }) {
  const tones = {
    accent: "bg-accent-soft text-accent-soft-foreground",
    success: "bg-success-soft text-success-soft-foreground",
    warning: "bg-warning-soft text-warning-soft-foreground",
    danger: "bg-danger-soft text-danger-soft-foreground",
    secondary: "bg-secondary-soft text-secondary-soft-foreground",
    default: "bg-card-2 text-fg-2",
  };
  return <span className={`grid size-10 shrink-0 place-items-center rounded-[12px] [&_svg]:size-[18px] ${tones[tone]}`}>{children}</span>;
}

/** A person's initials on their own colour (the same everywhere in the app). */
export function Avatar({ name, size = 18, ring = true }: { name: string; size?: number; ring?: boolean }) {
  const { colorOf } = usePeople();
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-semibold text-black ${ring ? "border-2 border-card" : ""}`}
      style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.4)), background: colorOf(name) }}
    >
      {initials(name)}
    </span>
  );
}

/** Overlapping avatars of followed people; full names in the tooltip and for screen readers. */
export function Faces({ names, max = 3, size = 18 }: { names: string[]; max?: number; size?: number }) {
  if (names.length === 0) return null;
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <span className="inline-flex shrink-0 items-center -space-x-1.5" title={names.join(", ")} aria-label={`Avec ${names.join(", ")}`}>
      {shown.map((n) => (
        <Avatar key={n} name={n} size={size} />
      ))}
      {rest > 0 && (
        <span
          aria-hidden
          className="grid shrink-0 place-items-center rounded-full border-2 border-card bg-card-3 font-semibold text-fg"
          style={{ width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.4)) }}
        >
          +{rest}
        </span>
      )}
    </span>
  );
}

/** Avatars + first names: "(LM)(HB) Lina et Hugo". */
export function PeopleLine({ names, max = 3, size = 18, className = "" }: { names: string[]; max?: number; size?: number; className?: string }) {
  if (names.length === 0) return null;
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${className}`}>
      <Faces names={names} max={max} size={size} />
      <span className="truncate">{withPeople(names).replace(/^avec /, "")}</span>
    </span>
  );
}
