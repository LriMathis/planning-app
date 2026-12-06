// What the Teams page and the Teams popup share: dates, banner colours and a post's short text.

import type { TeamsMessage, TeamsPost, TeamsStatus } from "./api";

/** Posts can be read: through the relay (no Microsoft sign-in needed), or signed in with a channel or To Do. */
export const teamsReady = (s: TeamsStatus | null | undefined) =>
  Boolean(s?.relayConfigured || (s?.signedIn && (s.channel || s.useTodo)));

export function postDate(iso: string, now = new Date()) {
  const d = new Date(iso);
  const minutes = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  if (minutes < 6 * 60) return `il y a ${Math.round(minutes / 60)} h`;
  return d.toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Teams' own announcement colour themes map to real hues here; an unknown name still gets a
 * reasonable colour from its name (e.g. "darkTeal" -> teal, darker) rather than nothing. */
const BANNER_HUES: Record<string, string> = {
  red: "#c4314b", orange: "#ca5010", yellow: "#986f0b", green: "#0b6a0b", teal: "#038387",
  blue: "#0078d4", purple: "#5c2e91", pink: "#e3008c", gray: "#5c6269", mulberry: "#a4262c",
};
export function bannerColorOf(theme: string | null): string {
  if (!theme) return "var(--color-accent)";
  const dark = theme.toLowerCase().startsWith("dark");
  const key = Object.keys(BANNER_HUES).find((k) => theme.toLowerCase().includes(k));
  if (!key) return "var(--color-accent)";
  return dark ? `color-mix(in srgb, ${BANNER_HUES[key]} 80%, black)` : BANNER_HUES[key];
}

/** The Markdown subset of lib/markdown as one line of plain text, cut at `max` characters. */
export function plainText(md: string, max = 220) {
  const s = md
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** A post as the popup shows it. `channel`: the followed channel's name, when the post has none. */
export function toMessage(p: TeamsPost, channel: string): TeamsMessage {
  return {
    id: p.id,
    author: p.author,
    channel: p.channel ?? channel,
    preview: [p.subject, plainText(p.text)].filter(Boolean).join(" · "),
    created: p.created,
    bannerTitle: p.bannerColor ? p.bannerTitle : null,
    bannerColor: p.bannerColor,
  };
}

/** Example posts for the settings' "Tester" buttons. */
export function sampleMessages(count: number): TeamsMessage[] {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const all: TeamsMessage[] = [
    {
      id: "sample-1",
      author: "Jordan De gruttola",
      channel: "Général",
      preview:
        "Le BDE d'EPITECH Mulhouse vous donne rendez-vous jeudi à 18h au foyer pour la soirée de Noël : raclette, blind test et Secret Santa. Pensez à vous inscrire avant mardi !",
      created: ago(0),
      bannerTitle: "Soirée de Noël du BDE",
      bannerColor: "mulberryRed",
    },
    {
      id: "sample-2",
      author: "Sofiane Benali",
      channel: "Général",
      preview: "La salle 2.04 est fermée demain matin, les suivis passent en 1.12.",
      created: ago(2),
      bannerTitle: null,
      bannerColor: null,
    },
    {
      id: "sample-3",
      author: "Camille Hertz",
      channel: "Vie étudiante",
      preview: "Les casiers du 2e étage seront vidés vendredi, pensez à récupérer vos affaires.",
      created: ago(4),
      bannerTitle: null,
      bannerColor: null,
    },
  ];
  return all.slice(0, Math.max(1, count));
}
