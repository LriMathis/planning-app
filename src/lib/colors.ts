// One colour per Epitech unit family, read from the module code ("G-CPE-110" -> "CPE").
// The actual hues live in index.css (--mod-*), so every theme can tune them for contrast.

const KNOWN = new Set(["CPE", "MUL", "MAT", "PSU", "CUS", "INN", "ADM", "PRO", "ENG"]);

export function familyOf(code: string) {
  return code.split("-")[1] ?? code;
}

export function moduleColor(code: string) {
  const family = familyOf(code);
  return KNOWN.has(family) ? `var(--mod-${family.toLowerCase()})` : "var(--mod-x)";
}

export const EXAM_COLOR = "var(--danger)";

/** A colour (hex or var()) at a given opacity, mixed by the browser. */
export function tint(color: string, alpha: number) {
  return `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`;
}

/**
 * What an activity is, for its colour in the week: an exam (red), a defense (orange), one I am
 * registered to (blue), one my rules propose (violet, dashed), or anything else (grey).
 */
export type ActivityKind = "exam" | "defense" | "registered" | "proposed" | "other";

const DEFENSE = /d[ée]fen[cs]e|soutenance/i;

export function activityKind(ev: { title: string; isExam: boolean; registered: boolean }, proposed: boolean): ActivityKind {
  if (ev.isExam) return "exam";
  if (DEFENSE.test(ev.title)) return "defense";
  if (ev.registered) return "registered";
  return proposed ? "proposed" : "other";
}

/** Fill colour and light text colour of each kind (theme variables). */
export const KIND_COLORS: Record<ActivityKind, { fill: string; text: string; label: string }> = {
  registered: { fill: "var(--info)", text: "var(--info-soft-foreground)", label: "Inscrit" },
  proposed: { fill: "var(--secondary)", text: "var(--secondary-soft-foreground)", label: "Proposé" },
  defense: { fill: "var(--warning)", text: "var(--warning-soft-foreground)", label: "Défense" },
  exam: { fill: "var(--danger)", text: "var(--danger-soft-foreground)", label: "Examen" },
  other: { fill: "var(--surface-tertiary)", text: "var(--muted)", label: "Autre" },
};
