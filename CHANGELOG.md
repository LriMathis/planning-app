# Journal des versions

## 1.0.1 — 2026-12-09

Android et iPhone rejoignent le repo principal : une seule base de code, trois builds (Linux, Android, iPhone) dans chaque release.

- **iPhone** : `.ipa` non signé, compilé par la CI macOS et attaché aux releases, à installer avec SideStore ou AltStore.
- **Connexion sur iPhone** : même principe que sur Android, avec une WKWebView à part (plugin Swift `tauri-plugin-epilogin`), sans accès aux commandes de l'appli. Reconnexion silencieuse avec la session Microsoft gardée.
- L'interface traite l'iPhone comme un téléphone : mêmes onglets, mêmes pages masquées qu'Android.

## Android 1.0.0 — 2026-12-08

Première version Android, à partir d'Epiplan 1.0.0 (publiée à l'époque dans un repo à part).

- **Même appli sur téléphone** : même interface HeroUI, mêmes pages, même moteur Rust, compilés avec la cible Android de Tauri 2. APK arm64 et universel dans les releases GitHub.
- **Connexion** : my.epitech.eu s'ouvre en plein écran dans une WebView Android à part, sans accès aux commandes de l'appli, avec le même script que sur ordinateur. Reconnexion silencieuse avec la session Microsoft gardée.
- **Inscriptions activées d'office**, avec la même limite (5 par lancement) et le même journal `audit.jsonl`.
- **Navigation** : 4 onglets et « Plus » en bas, bouton Actualiser en haut, recherche en plein écran, bouton retour d'Android qui ferme la fiche ouverte.
- Masqué sur Android : barre système, lancement au démarrage, popups, transparence, dossier local des projets (clonage, archivage), raccourcis clavier.
- Ordinateur et Android : le script de connexion reclique sur « Epitech account » toutes les 4 s (6 fois au plus) tant que la page ne change pas. Sur une machine lente, le premier clic partait avant que le site soit prêt et ne faisait rien.

## 1.0.0 — 2026-12-08

- **Nouvelle apparence**, dans le style HeroUI : fond noir, cartes arrondies, menu latéral en carte avec l'onglet actif en bleu et des compteurs (propositions, messages Teams non lus), boutons et champs de 44 px, onglets segmentés, chips en pilule, anneaux et barres de progression. Police Inter embarquée. Nouveau thème « HeroUI » par défaut ; les autres thèmes restent au choix (ceux qui avaient gardé Tokyo Night par défaut passent une fois à HeroUI).
- **Semaine** : grille faite maison (plus de SVAR) : bleu inscrit, violet pointillé proposé, orange défense, rouge examen. À côté : prochaine activité, premières propositions et dernier passage de la moulinette.
- **Mouli** : le dernier passage en grand (anneau, barres par compétence, courbe de progression), les autres en cartes ; filtre « Tous / En échec » en onglets.
- Popups de rappel et Teams, fiche d'activité et `Ctrl K` dans le même style.
- **Connexion intégrée** : bouton « Se connecter à myEpitech » au premier lancement, qui ouvre une fenêtre my.epitech.eu et se ferme une fois connecté. Les outils Python epiplan (`epiplan login`, `epilogin.py`) ne sont plus nécessaires ; `tokens.json` reste partagé avec eux.
- Session expirée : reconnexion dans une fenêtre cachée avec la session Microsoft gardée ; sinon retour à l'écran de connexion, avec une notification si l'app est en arrière-plan.
- Paramètres › Compte : se reconnecter, se déconnecter.
- Paramètres : le pied de page affiche la vraie version de l'app.

## 0.3.0 — 2026-12-08

- **Mouli** : nouvelle page (touche `5`, aussi dans `Ctrl K`). Le dernier passage de la moulinette sur chaque projet, le plus récent d'abord : tests réussis sur le total et pourcentage, échecs traduits (erreur de livraison, ne compile pas, aucun test réussi, coding style éliminatoire, plantage), coding style (erreurs, pénalité ou « trop d'erreurs »), couverture. Filtre « En échec seulement ».
- Détail d'un passage : tests groupés par compétence (réussi, échoué, plantage, obligatoire) avec le message de la moulinette, erreurs de coding style par règle, erreur de livraison, fonctions interdites, couverture en lignes et branches, traces de compilation et d'analyse repliées.
- Historique d'un projet : tous ses passages et une courbe du pourcentage de tests réussis ; chaque point ouvre son passage.
- **Projets** : nouvelle page (touche `6`). Projets en cours et à venir avec l'échéance, les jours restants, la taille du groupe, le dernier résultat de moulinette et le dossier sur l'ordinateur. Fiche projet : dépôt GitHub du groupe (ouvrir, copier l'adresse de clonage), état git du dossier, résultats de moulinette du projet et leur courbe, description, tes activités (un clic ouvre l'activité), passages restants, dernier push, fichiers du sujet (texte affiché dans l'app, PDF ouvert dans le navigateur).
- **Dossier des projets** (Paramètres › Projets, enregistré dans `~/.config/epiplan/workspace.json`) : les projets clonés sont retrouvés dans ses sous-dossiers (4 niveaux) grâce à l'adresse de leur dépôt. « Cloner » clone en SSH (ou HTTPS) un projet absent, dans le sous-dossier choisi.
- **Archivage après la défense** : dès 18 h le jour de la défense (ou à l'ouverture suivante), le dossier du projet part dans `archive/<même chemin>` s'il n'y a rien à pousser, avec une notification ; sinon une notification « défense passée, mais des changements ne sont pas poussés » et un bouton « Archiver » qui demande confirmation. Réglable (« Archiver automatiquement après la défense », activé par défaut). Clonages et archivages notés dans `audit.jsonl`.
- Notification « Nouveau résultat : <projet> — X/Y tests (Z %) » (ou un résumé groupé) à chaque actualisation ; un clic sur le message dans l'app ouvre le passage. Paramètres › Notifications › Résultats de la moulinette (activé par défaut).
- Tout est en lecture seule : l'app ne lance jamais de moulinette. Seule la taille du groupe est gardée, jamais les logins des autres membres ; les correcteurs n'apparaissent pas. La liste des résultats est gardée sur le disque comme le planning ; ni le détail des passages, ni les projets (le nom du dépôt peut contenir le login de qui l'a créé).
- **Relais Teams** : bouton « Demander une URL au relais » dans Paramètres › Teams, plus d'URL à coller. Le relais donne à chacun sa propre clé, liée à son compte my.epitech.eu (vérifié auprès d'Epitech, réservé à la promo), et redemander remplace l'ancienne. Saisie manuelle toujours possible pour un relais perso. Code du Worker dans `relay/`.
- Les raccourcis changent : `5` Mouli, `6` Projets, `7` Règles, `8` Paramètres. Sur téléphone, la barre du bas tient les 8 pages avec des noms courts.
- Propositions : les activités « Toujours proposer » par mot-clé (kick-off, bootstrap…) sont proposées même si elles chevauchent une inscription.
- Paramètres › Projets : « Archiver maintenant » archive ce qui est dû, même avec l'archivage automatique désactivé.
- Popups Teams : l'île suit le thème de l'app, la fenêtre se réduit avec la pastille, le texte de la carte centrale est tronqué proprement.
- « Tester » une notification ne fige plus l'interface (#8).
- Linux : le navigateur s'ouvre hors XWayland, l'entrée de menu correspond à la fenêtre, script d'installation pour Ubuntu.
- Chaque version publiée sur GitHub contient le binaire Linux et les paquets .deb, .rpm et AppImage.

## 0.2.4 — 2026-12-07

- **Teams** : nouvelle page avec les derniers messages des canaux suivis (Général et Vie étudiante), groupés par jour, avec l'auteur, la provenance, les bannières d'annonce (titre et couleur) et le texte en Markdown, replié avec un fondu. Badge des messages non lus. Une notification à chaque nouveau message.
- Teams sans accord de l'admin : lecture par un relais perso (Power Automate + Worker, qui vérifie la session my.epitech.eu avant de répondre) ou par Microsoft To Do, sans connexion Microsoft dans l'app. La connexion directe (Microsoft Graph) reste prête pour quand l'admin aura validé l'app.
- **Rappels en popup** (Paramètres › Style du rappel) : une île en haut de l'écran, une carte en haut à droite ou une carte au centre, au lieu d'une notification. Aux couleurs du thème de l'app ; l'île se replie en pastille jusqu'au début de l'activité. `planning-app --preview-reminder island|card|center` montre un exemple.
- **Messages Teams en popup** (Paramètres › Teams) : les mêmes trois styles, plusieurs messages d'un coup dans un seul popup. Un rappel d'activité affiché reste prioritaire. `planning-app --preview-teams <style> [n]` pour essayer.
- **Arrière-plan** : fermer la fenêtre la cache, l'app reste dans la barre système (Ouvrir, Actualiser, Quitter) et les rappels continuent. `--hidden` démarre sans fenêtre ; lancement à la connexion dans Paramètres › Démarrage. Lancée depuis un terminal, la fermeture quitte l'app.
- Hors Hyprland, sur Wayland (GNOME, KDE), l'app passe par XWayland seulement si des popups sont activés, pour pouvoir les placer.
- Semaine : pour une activité à créneaux où tu es inscrit, seul ton créneau est affiché ; les activités des autres gardent leurs horaires.
- Alerte quand une autre séance de la même activité est déjà réservée cette semaine.
- L'app s'appelle Epiplan. Script d'installation Linux partagé (`install-linux.sh`) qui compile l'app et crée l'entrée de menu.

## 0.2.3 — 2026-11-01

- Nouvelle apparence « calendrier pro » : la grille Semaine et une vraie vue Mois sont dessinées par SVAR React Calendar (MIT). Blocs arrondis teintés de la couleur du module avec une barre à gauche, propositions en pointillés, ligne « maintenant » rouge, colonne du jour teintée.
- Vue Mois : le mois entier (6 semaines) d'un coup, l'heure de début devant chaque activité, un clic sur un numéro de jour ouvre sa semaine. `←` / `→` passent de mois en mois.
- Thèmes sombres uniquement : 13 au choix, avec une courte description chacun. Nouveaux : Catppuccin Macchiato, Gruvbox, Dracula, Rosé Pine, GitHub Dark, One Dark, Solarized Dark, Everforest, Kanagawa, Monokai Pro. Les couleurs officielles trop sombres pour être lues sont légèrement éclaircies.
- Les thèmes clairs (Tokyo Night Day, Catppuccin Latte) et le mode « Système » sont retirés : un thème enregistré qui n'existe plus revient à Tokyo Night.
- Emploi du temps des personnes suivies : dans Règles, « Emplois du temps visibles » permet de cocher qui ; dans Semaine, « Planning de … » affiche ses activités (semaine, 2 semaines ou mois), avec « avec toi » sur celles que vous partagez. L'intranet refuse le planning d'un autre étudiant et les inscrits des autres cursus (403) : il est reconstitué à partir des listes d'inscrits de ton cursus et semestre. Comme les listes d'inscrits, il reste dans l'app : jamais enregistré, ni écrit dans rules.md, ni envoyé à l'agent.
- Promotions suivies : dans Règles, ajoute une promotion (« 2029 », ou « MSC:2027 » pour un autre cursus) ; dans Semaine, « Promotion 2029 » affiche toutes les activités des modules de cette promotion (filtre `promotions` de l'intranet), avec « avec toi » sur celles que tu partages. Qui y est inscrit n'est pas lisible hors de ton cursus (403).
- Test de contraste : tous les thèmes sont vérifiés automatiquement (texte à 4,5:1 minimum sur chaque fond).
- Chaque personne suivie a sa propre couleur, la même partout (grille, listes, fiche, Règles).
- Grille : les blocs assez hauts affichent les prénoms (« Prénom, Prénom et Prénom »), les petits gardent les pastilles.
- Fiche d'activité : « Personnes que tu suis » en grandes cartes avec leur heure de passage, puis « Autres inscrits ». Bouton « Suivre » / « Ne plus suivre » sur chaque nom.
- Créneaux remplis dans l'ordre (soutenances…) : seuls les créneaux du premier horaire encore libre sont proposés, les suivants apparaissent en pointillés. La vérification le détecte avant l'inscription, au lieu de l'erreur « HTTP 409: You must fill the current slot block… ».
- Barre latérale : liste des personnes suivies et nombre d'activités communes sur 4 semaines. Un clic filtre la semaine sur cette personne, un second clic retire le filtre.
- Règles : les noms gardent leur écriture (plus de mise en minuscules), sans doublon quelle que soit l'orthographe.
- Plus rapide : ouvrir une fiche ou s'inscrire n'attend plus le chargement des personnes suivies, chaque activité n'est demandée qu'une fois par actualisation, et la même semaine n'est plus téléchargée plusieurs fois de suite (cache de 30 s, vidé par `Ctrl R` et après chaque inscription).
- Changer de page, revenir à une semaine déjà vue ou rouvrir une activité ne recharge plus rien jusqu'à la prochaine actualisation. Après une actualisation, l'ancien affichage reste visible pendant le chargement.
- Semaine : la période d'avant et celle d'après se chargent en arrière-plan, `←` / `→` sont instantanés (jusqu'à « Mois »).
- Le dernier planning, les propositions et les modules sont gardés sur le disque : ils s'affichent dès le lancement, puis se mettent à jour. Hors ligne, ils restent affichés avec « Pas à jour (chargé à 14:32) ». Les listes d'inscrits ne sont jamais enregistrées.
- Propositions : « S'inscrire » sur une activité qui chevauche une de tes inscriptions (ex. Bootstrap et Kick-off de my_sudo) ouvre la fiche avec la question « T'inscrire quand même ? », au lieu de refuser.
- Requêtes en parallèle : les personnes suivies se chargent 6 activités à la fois (40 activités : 3,2 s → environ 1 s), une semaine envoie ses 2 requêtes ensemble, et ouvrir une fiche n'attend plus qu'une autre page ait fini de charger. Un jeton expiré n'est renouvelé qu'une fois, même si plusieurs requêtes le découvrent en même temps.
- Binaire release 2 fois plus petit (24 → 11 Mo).
- Plus solide : une erreur inattendue dans une commande ne bloque plus toutes les suivantes jusqu'au redémarrage.
- Tests des inscriptions et désinscriptions (simulation, interrupteur, budget, journal, refus, créneaux, chevauchements) sans réseau et sans toucher à `~/.config` : 65 tests au total.

## 0.2.2 — 2026-11-01

- Fiche d'activité : liste des inscrits, les personnes suivies en tête et surlignées, ton créneau et celui des autres pour les activités à créneaux, recherche par nom.
- Personnes suivies visibles partout : contour et initiales dans la grille, « avec Prénom et Prénom » dans la liste, filtre « Avec des personnes que je suis ».
- Propositions : les activités ouvertes où une personne suivie est inscrite sont proposées, même sans mot-clé.
- Ces noms restent dans l'app : ils ne sont jamais envoyés au serveur MCP ni à l'agent.

## 0.2.1 — 2026-10-31

Audit qualité.

- Accessibilité : tous les thèmes respectent le contraste WCAG AA (4,5:1) pour le texte. Le focus clavier entre dans les panneaux et fenêtres, y reste avec Tab, et revient à sa place à la fermeture. La palette suit le modèle combobox du W3C.
- Erreurs en français avec la marche à suivre (connexion perdue, session expirée, activité complète…). Écran « Réessayer » si les règles ne peuvent pas être lues au démarrage.
- Une seule instance de l'app : plus de notifications en double. Taille et position de la fenêtre retenues.
- La ligne « maintenant » de la grille avance, et « aujourd'hui » change à minuit.
- 13 tests de l'interface (Vitest), lint (oxlint, clippy) sans avertissement, README.

## 0.2.0 — 2026-10-31

- 6 thèmes clairs et sombres, ou celui du système. Transparence sous Linux.
- Notifications : planning modifié, nouvelles propositions. Rappels avant chaque activité.
- Page Paramètres. Recherche `Ctrl K`, raccourcis clavier, aide `?`.
- Filtres avancés de la semaine. Interface responsive (ordinateur, tablette, téléphone).
- Sécurité : Content Security Policy stricte, permissions minimales. Compatibilité Windows et macOS du cœur.

## 0.1.0 — 2026-10-27

- Réécriture en Rust + Tauri + React de l'app Python : Propositions, Semaine, Modules, Règles.
