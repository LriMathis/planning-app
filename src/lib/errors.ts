// Messages of planning-core (shared with the MCP server, hence in English) and of the network,
// rewritten for the French interface: what happened, and what to do.

const RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/Writes are disabled/i, () => "Inscriptions désactivées : lance l'app depuis le menu, ou avec EPIPLAN_ENABLE_WRITES=1."],
  [/Write budget .* exhausted/i, () => "Limite de 5 inscriptions atteinte pour ce lancement. Relance l'app pour continuer."],
  [/Not registered to module (\S+)/i, (m) => `Inscris-toi d'abord au module ${m[1]}.`],
  [/Exam: refused/i, () => "Les examens s'inscrivent à la main sur myEpitech."],
  [/Registration closed since (.+?)\.?$/i, (m) => `Inscriptions fermées depuis ${m[1]}.`],
  [/Event is full/i, () => "Plus de place sur cette activité."],
  [/pick a slot first/i, () => "Choisis d'abord un créneau."],
  [/has no slots/i, () => "Cette activité n'a pas de créneau."],
  [/Already registered/i, () => "Tu es déjà inscrit."],
  [
    /Slots fill in order.*?\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/i,
    (m) => `Les créneaux se remplissent dans l'ordre : choisis-en un de ${m[1]}, les suivants ouvriront ensuite.`,
  ],
  [
    /Slots fill in order|fill the current slot block/i,
    () => "Les créneaux se remplissent dans l'ordre : choisis-en un du premier horaire encore libre.",
  ],
  [/Slot does not exist or is taken/i, () => "Ce créneau vient d'être pris. Choisis-en un autre."],
  [/Overlaps with my events/i, () => "Chevauche une activité où tu es déjà inscrit."],
  [/Unregistration window closed/i, () => "Il est trop tard pour se désinscrire de cette activité."],
  [/I have no slot on this event/i, () => "Tu n'as pas de créneau sur cette activité."],
  [/Not registered\.?$/i, () => "Tu n'es pas inscrit à cette activité."],
  [/Event not found/i, () => "Cette activité n'existe plus dans le planning."],
  [/Project \d+ is not one of my projects/i, () => "Ce projet n'est pas dans tes projets de l'année."],
  [/No subject link to open/i, () => "Pas de lien à ouvrir pour ce fichier : myEpitech n'en a pas donné de valide."],
  [/Bad file path|Bad project reference/i, () => "Référence de projet ou de fichier invalide."],
  [/No school year in the profile/i, () => "Ton année scolaire est introuvable dans ton profil myEpitech."],
  [/Login failed|SSO fallback|HTTP 401/i, () => "Session myEpitech expirée et reconnexion impossible. Relance `epiplan login` dans un terminal."],
  [/HTTP 403/i, () => "myEpitech refuse cette action pour ton compte."],
  [/HTTP 404/i, () => "Élément introuvable sur myEpitech."],
  [/HTTP 5\d\d/i, () => "myEpitech ne répond pas correctement. Réessaie dans quelques minutes."],
  [/error sending request|dns|connect|timed out|network|offline/i, () => "Pas de connexion à myEpitech. Vérifie ta connexion internet."],
];

export function frenchError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  for (const [re, make] of RULES) {
    const m = raw.match(re);
    if (m) return make(m);
  }
  return raw;
}
