// App preferences (look, notifications, behaviour). Stored in the webview's localStorage,
// separate from the planning rules (rules.md), which the /planning agent also reads.

import { createContext, useContext } from "react";

export type ThemeId =
  | "night"
  | "mocha"
  | "macchiato"
  | "nord"
  | "gruvbox"
  | "dracula"
  | "rosepine"
  | "github-dark"
  | "onedark"
  | "solarized-dark"
  | "everforest"
  | "kanagawa"
  | "monokai";
export type StartPage = "inbox" | "week";
export type PopupStyle = "none" | "island" | "card" | "center";

/** The choices of Paramètres › Rappels and › Teams. */
export const POPUP_STYLES: { value: PopupStyle; label: string }[] = [
  { value: "none", label: "Notification du système" },
  { value: "island", label: "Île en haut de l'écran" },
  { value: "card", label: "Carte en haut à droite" },
  { value: "center", label: "Carte au centre" },
];

export interface Prefs {
  theme: ThemeId;
  transparency: boolean;
  startPage: StartPage;
  refreshMinutes: number;
  notifyChanges: boolean;
  notifyProposals: boolean;
  reminderMinutes: number; // 0 = no reminder
  leaveReminder: boolean; // 5 min before my slot / the activity
  /** Reminders as a popup window instead of a system notification ("none": notification). */
  reminderPopup: PopupStyle;
  /** New posts in the followed Teams channel. */
  notifyTeams: boolean;
  /** A new moulinette result on one of my projects. */
  notifyMouli: boolean;
  /** New Teams posts as a popup window, like reminders ("none": system notification). */
  teamsPopupStyle: PopupStyle;
  hourStart: number;
  hourEnd: number;
}

export const isLinux = /linux/i.test(navigator.userAgent) && !/android/i.test(navigator.userAgent);

export const DEFAULT_PREFS: Prefs = {
  theme: "night",
  transparency: isLinux,
  startPage: "inbox",
  refreshMinutes: 5,
  notifyChanges: true,
  notifyProposals: true,
  reminderMinutes: 30,
  leaveReminder: true,
  reminderPopup: "none",
  notifyTeams: true,
  notifyMouli: true,
  teamsPopupStyle: "none",
  hourStart: 8,
  hourEnd: 19,
};

/** Dark themes only. `hint` is the line shown under the name in the settings. */
export const THEMES: { id: ThemeId; label: string; hint: string; swatch: string[] }[] = [
  { id: "night", label: "Tokyo Night", hint: "Bleu nuit et violet", swatch: ["#101018", "#c0caf5", "#bb9af7"] },
  { id: "mocha", label: "Catppuccin Mocha", hint: "Pastels doux", swatch: ["#1e1e2e", "#cdd6f4", "#cba6f7"] },
  { id: "macchiato", label: "Catppuccin Macchiato", hint: "Pastels, fond moins noir", swatch: ["#24273a", "#cad3f5", "#c6a0f6"] },
  { id: "nord", label: "Nord", hint: "Bleus polaires", swatch: ["#2e3440", "#eceff4", "#88c0d0"] },
  { id: "gruvbox", label: "Gruvbox", hint: "Rétro, tons chauds", swatch: ["#282828", "#ebdbb2", "#d3869b"] },
  { id: "dracula", label: "Dracula", hint: "Violet et couleurs vives", swatch: ["#282a36", "#f8f8f2", "#bd93f9"] },
  { id: "rosepine", label: "Rosé Pine", hint: "Mauves feutrés", swatch: ["#191724", "#e0def4", "#c4a7e7"] },
  { id: "github-dark", label: "GitHub Dark", hint: "Neutre, accent bleu", swatch: ["#0d1117", "#e6edf3", "#58a6ff"] },
  { id: "onedark", label: "One Dark", hint: "Gris ardoise, l'éditeur Atom", swatch: ["#282c34", "#abb2bf", "#c678dd"] },
  { id: "solarized-dark", label: "Solarized Dark", hint: "Bleu canard", swatch: ["#002b36", "#eee8d5", "#268bd2"] },
  { id: "everforest", label: "Everforest", hint: "Vert forêt, reposant", swatch: ["#2d353b", "#d3c6aa", "#a7c080"] },
  { id: "kanagawa", label: "Kanagawa", hint: "Encre et estampe japonaise", swatch: ["#1f1f28", "#dcd7ba", "#957fb8"] },
  { id: "monokai", label: "Monokai Pro", hint: "Contraste vif", swatch: ["#2d2a2e", "#fcfcfa", "#ffd866"] },
];

/** A saved theme that no longer exists (the light ones, "system") falls back to the default. */
export function knownTheme(id: unknown): ThemeId {
  return THEMES.some((t) => t.id === id) ? (id as ThemeId) : DEFAULT_PREFS.theme;
}

const KEY = "planning.prefs";

/** localStorage can be missing or throw (private mode, cleared data): defaults are always usable. */
export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    const saved = { ...DEFAULT_PREFS, ...JSON.parse(raw) };
    return { ...saved, theme: knownTheme(saved.theme) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* preferences then last for this session only */
  }
}

/** Applies theme + transparency to <html>. */
export function applyTheme(p: Prefs) {
  const root = document.documentElement;
  if (p.theme === "night") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", p.theme);
  root.setAttribute("data-transparent", String(isLinux && p.transparency));
}

export const PrefsContext = createContext<{ prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void }>({
  prefs: DEFAULT_PREFS,
  setPrefs: () => {},
});

export const usePrefs = () => useContext(PrefsContext);
