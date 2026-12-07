// Every keyboard shortcut of the app, shown in Paramètres and in the "?" help.

export const SHORTCUTS: { keys: string[]; label: string; where?: string }[] = [
  { keys: ["Ctrl", "K"], label: "Chercher une activité, une page ou une action" },
  { keys: ["1"], label: "Propositions" },
  { keys: ["2"], label: "Semaine" },
  { keys: ["3"], label: "Modules" },
  { keys: ["4"], label: "Teams" },
  { keys: ["5"], label: "Mouli" },
  { keys: ["6"], label: "Projets" },
  { keys: ["7"], label: "Règles" },
  { keys: ["8"], label: "Paramètres" },
  { keys: ["Ctrl", ","], label: "Paramètres" },
  { keys: ["Ctrl", "R"], label: "Actualiser" },
  { keys: ["←", "→"], label: "Période précédente ou suivante", where: "Semaine" },
  { keys: ["T"], label: "Revenir à aujourd'hui", where: "Semaine" },
  { keys: ["/"], label: "Rechercher dans la période", where: "Semaine" },
  { keys: ["F"], label: "Ouvrir les filtres", where: "Semaine" },
  { keys: ["Échap"], label: "Fermer un panneau ou une fenêtre" },
  { keys: ["?"], label: "Afficher cette aide" },
];
