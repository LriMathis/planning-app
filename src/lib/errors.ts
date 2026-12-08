// Messages of planning-core (shared with the MCP server, hence in English) and of the network,
// rewritten for the French interface: what happened, and what to do.

const RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [
    /Settings file .*?([^/\\]+) is invalid \((.*)\): fix or delete it/i,
    (m) => `${m[1]} est illisible (${m[2]}). Corrige-le ou supprime-le pour repartir des règles par défaut : l'app ne l'écrasera pas.`,
  ],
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
  [/SSH authentication failed/i, () => "GitHub a refusé ta clé SSH. Vérifie que ta clé est ajoutée à GitHub et chargée (ssh-add), puis réessaie."],
  [/SSH host key unknown/i, () => "GitHub n'est pas encore un hôte SSH connu : lance une fois `ssh -T git@github.com` dans un terminal et accepte la clé."],
  [/HTTPS authentication failed/i, () => "GitHub demande une connexion en HTTPS : clone plutôt en SSH, ou configure un gestionnaire d'identifiants git."],
  [/^Repository not found/i, () => "Dépôt introuvable sur GitHub (ou pas accessible avec ton compte)."],
  [/^Network unreachable/i, () => "GitHub est injoignable. Vérifie ta connexion internet."],
  [/Clone timed out/i, () => "Le clonage a pris trop de temps et a été arrêté. Vérifie ta connexion."],
  [/^Clone failed: ?(.*)/is, (m) => `Le clonage a échoué${m[1] ? ` : ${m[1]}` : "."}`],
  [/git is not installed/i, () => "git n'est pas installé sur cet ordinateur."],
  [/Destination already exists: (.+)/i, (m) => `Un dossier existe déjà à cet endroit : ${m[1]}`],
  [/Archive is on another file system/i, () => "Le dossier d'archive est sur un autre disque : déplacement refusé (pas de copie). Déplace le projet à la main."],
  [/Unpushed changes/i, () => "Des changements ne sont pas poussés : confirme pour archiver quand même."],
  [/Defense not over yet/i, () => "La défense n'est pas encore passée (archivage possible dès 18 h le jour de la défense)."],
  [/No defense for this project/i, () => "Aucune défense trouvée dans tes activités pour ce projet."],
  [/Project folder not found/i, () => "Le dossier de ce projet n'est pas dans ton dossier des projets."],
  [/No projects folder/i, () => "Choisis d'abord le dossier des projets dans Paramètres."],
  [/Projects folder not found: (.+)/i, (m) => `Dossier introuvable : ${m[1]}`],
  [/Projects folder must be an absolute path/i, () => "Indique un chemin complet, par exemple ~/Documents/epitech."],
  [/Bad archive folder name/i, () => "Le nom du dossier d'archive doit être un simple nom de dossier (ex. archive)."],
  [/Bad destination folder/i, () => "Ce dossier de destination n'est pas dans ton dossier des projets."],
  [/No repository for this project/i, () => "Pas de dépôt GitHub pour ce projet."],
  [/Already archived/i, () => "Ce projet est déjà archivé."],
  [/Not signed in to myEpitech|Login failed|SSO fallback|HTTP 401/i, () => "Pas connecté à myEpitech : reconnecte-toi depuis Paramètres > Compte."],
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
