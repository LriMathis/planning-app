# Epiplan (Android et iPhone)

Epiplan sur téléphone, Android et iPhone : le même planning my.epitech.eu, le même design HeroUI et les
mêmes pages (Propositions, Semaine, Modules, Teams, Mouli, Projets, Règles, Paramètres).

Ce repo suit [LriMathis/planning-app](https://github.com/LriMathis/planning-app), l'appli de
bureau d'origine, et y ajoute les cibles Android et iOS de Tauri 2. Le code est le même : l'appli de bureau
se compile toujours depuis ce repo, à l'identique.

## iPhone

Pas d'App Store : l'appli s'installe avec [SideStore](https://sidestore.io) (ou AltStore), qui la
signe avec ton identifiant Apple gratuit et la renouvelle tout seul avant les 7 jours.

1. Installe SideStore une fois en suivant [son guide](https://docs.sidestore.io) (il faut un
   ordinateur pour cette étape seulement).
2. Sur l'iPhone, télécharge `epiplan-ios-unsigned.ipa` depuis les
   [Releases](https://github.com/LuckyTheCookie/epiplan-mobile/releases).
3. Dans SideStore : **My Apps**, **+**, puis choisis le fichier.
4. La première fois : Réglages › Général › VPN et gestion de l'appareil, fais confiance à ton
   identifiant ; sur iOS 16 ou plus, active aussi Réglages › Confidentialité et sécurité › Mode
   développeur.

La connexion marche comme sur Android : my.epitech.eu s'ouvre en plein écran dans une WebView à
part (`src-tauri/plugins/epilogin/ios`), sans accès aux commandes de l'appli, et la session
Microsoft reste mémorisée pour la reconnexion silencieuse. Le `.ipa` est compilé sans signature
par la CI macOS (`.github/workflows/ios.yml`) à chaque push sur `main` et attaché à chaque release.

## Android

### Installer l'APK

1. Sur le téléphone, ouvre la page [Releases](https://github.com/LuckyTheCookie/epiplan-mobile/releases)
   et télécharge `Epiplan-<version>-arm64.apk` (presque tous les téléphones récents) ou
   `Epiplan-<version>-universal.apk` (tous les processeurs, plus lourd).
2. Ouvre le fichier. Android demande d'autoriser l'installation depuis le navigateur ou le
   gestionnaire de fichiers (« sources inconnues ») : accepte pour cette application seulement.
3. Lance Epiplan et touche « Se connecter à myEpitech ». Autorise les notifications si tu veux
   les rappels.

Les mises à jour s'installent par-dessus : toutes les versions sont signées avec la même clé.

### Ce qui change par rapport à l'ordinateur

- **Connexion** : la page my.epitech.eu s'ouvre en plein écran dans l'appli, avec le même script
  que sur ordinateur, et se ferme d'elle-même. Elle tourne dans une WebView Android séparée, sans
  aucun accès aux commandes de l'appli. La session Microsoft reste mémorisée : quand les jetons
  expirent, l'appli se reconnecte seule, sans rien afficher.
- **Inscriptions activées d'office** (sur ordinateur, il faut `EPIPLAN_ENABLE_WRITES=1`). Chaque
  inscription est toujours vérifiée puis confirmée, avec au plus 5 inscriptions par lancement de
  l'appli, toutes notées dans `audit.jsonl`.
- **Fichiers** : `tokens.json`, les règles, `teams.json` et `audit.jsonl` sont dans le stockage
  privé de l'appli, pas dans `~/.config/epiplan`.
- **Navigation** : 4 onglets en bas (Propositions, Semaine, Mouli, Teams) et « Plus » pour les
  autres pages. Le bouton ↻ en haut actualise, « Rechercher » remplace `Ctrl K`, le bouton retour
  d'Android ferme la fiche ou la recherche ouverte.
- **Pas sur Android** : barre système, lancement au démarrage, rappels en popup (ce sont des
  notifications Android), fenêtre transparente, et dans Projets le dossier local, le clonage et
  l'archivage (les projets, échéances et résultats de moulinette restent).
- **Notifications** : elles arrivent quand l'appli est ouverte ou en arrière-plan depuis peu.
  Appli fermée, Android arrête la vérification : pas de notification avant la prochaine ouverture.

### Récupérer les changements de Mathis

```sh
git remote add upstream https://github.com/LriMathis/planning-app   # une seule fois
git pull upstream main
```

Les conflits possibles sont dans `src-tauri/src/lib.rs` (l'ancien `main.rs`) et dans les quelques
endroits marqués `isAndroid` côté interface.

### Compiler soi-même

Il faut le SDK Android (plateforme 37), le NDK 29, un JDK 21 et Rust avec les cibles Android :

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk
export ANDROID_HOME=~/Android/Sdk NDK_HOME=~/Android/Sdk/ndk/29.0.14206865
npm ci
npx tauri android build --apk                    # APK universel
npx tauri android build --apk --split-per-abi --target aarch64   # arm64 seulement
npx tauri android dev                            # sur un téléphone branché ou un émulateur
```

La signature n'est jamais dans le repo. En local, la compilation lit
`~/.config/epiplan-android/keystore.properties` (ou le fichier donné par `EPIPLAN_SIGNING`) :

```properties
storeFile=/chemin/vers/release.jks
storePassword=...
keyAlias=...
keyPassword=...
```

En CI, ce sont les secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` et `ANDROID_KEY_PASSWORD`. Sans signature, l'APK de release sort non signé.

Le workflow `.github/workflows/android.yml` lance `npm run check` et compile l'APK arm64 à chaque
push. Quand une release est publiée, il compile les APK arm64 et universel signés et les attache.

## L'appli de bureau

Application de bureau pour gérer son planning my.epitech.eu : propositions selon tes règles,
semaine heure par heure, inscriptions vérifiées, notifications et rappels.

Rust + Tauri 2 pour la coque et l'accès à l'API, React 19 + Tailwind 4 pour l'interface.
Linux, Windows et macOS.

## Fonctions

- **Propositions** : activités ouvertes qui correspondent à tes règles sur 4 semaines. « S'inscrire » vérifie puis inscrit.
- **Semaine** : grille horaire et vue mois dessinées par l'app, inscrites en bleu, proposées en violet pointillé, défenses en orange, examens en rouge, ligne « maintenant ». Liste pour 2 semaines, 3 mois et sur téléphone. Filtres par module, moment, examens, places.
- **Emplois du temps des personnes suivies** : à cocher dans Règles, puis « Planning de … » dans Semaine. Reconstitué à partir des listes d'inscrits de ton cursus et semestre (l'intranet refuse le reste).
- **Promotions suivies** : à ajouter dans Règles, puis « Promotion 2029 » dans Semaine pour voir toutes leurs activités.
- **Modules** : ceux qui ferment bientôt en premier.
- **Mouli** (touche `5`) : le dernier passage de la moulinette sur chaque projet, le plus récent d'abord (tests réussis, pourcentage, erreur de livraison, compilation, plantage, coding style, couverture), avec un filtre « En échec seulement ». Un clic ouvre le détail : tests par compétence avec leur message d'erreur, coding style par règle, couverture, traces repliées. « Historique » montre tous les passages d'un projet et la courbe du pourcentage de tests. Lecture seule : l'app ne lance jamais de moulinette.
- **Projets** (touche `6`) : projets en cours et à venir avec l'échéance, les jours restants, la taille du groupe, le dernier résultat de moulinette et leur dossier sur l'ordinateur (« Cloné dans maths/110borwein » ou « Pas sur cet ordinateur »). La fiche d'un projet donne le dépôt GitHub du groupe (ouvrir, copier l'adresse de clonage), l'état git du dossier (modifications non commitées, commits non poussés), les résultats de moulinette du projet avec leur courbe, la description, tes activités (kick-off, suivis, soutenances), les passages restants, le dernier push et les fichiers du sujet (texte affiché dans l'app, PDF ouvert dans le navigateur).
  - **Dossier des projets** (Paramètres › Projets, `~` accepté) : Epiplan y cherche les dépôts git sur 4 niveaux de sous-dossiers (sans suivre les liens symboliques, sans entrer dans les dossiers cachés, `node_modules`, `target` ni l'archive) et reconnaît chaque projet à l'adresse de son remote `origin`, quelle que soit sa forme (SSH ou HTTPS, avec ou sans `.git`).
  - **Cloner** : un projet absent se clone d'un bouton, en SSH (ou HTTPS), dans le dossier des projets ou un de ses sous-dossiers, sous le nom du dépôt. Le `git` du système, sans jamais demander de mot de passe (une clé SSH chargée est nécessaire), arrêté après 5 minutes.
  - **Archiver** : à partir de 18 h le jour de la défense (dernière activité « Défense » ou « Soutenance » du projet), le dossier part dans `<dossier des projets>/archive/<même chemin>`, automatiquement si c'est activé et que tout est commité et poussé, sinon par le bouton « Archiver » (qui demande confirmation s'il reste des changements). Si l'app était fermée à 18 h, c'est fait à la vérification suivante. Les projets archivés restent listés, repliés.
- **Règles** : mots-clés, personnes suivies, exclusions, horaires. Enregistrées dans `rules.md`, lu aussi par l'agent `/planning`.
- **Paramètres** : 13 thèmes sombres (Tokyo Night par défaut, Catppuccin Mocha et Macchiato, Nord, Gruvbox, Dracula, Rosé Pine, GitHub Dark, One Dark, Solarized Dark, Everforest, Kanagawa, Monokai Pro) (ou celui du système), transparence (Linux), notifications, rappels, actualisation.
- **Teams** : les derniers messages d'un canal d'équipe (page Teams), avec une notification à chaque nouveau message. Connexion Microsoft dans Paramètres › Teams (voir « Teams » plus bas), lecture seule.
- **Notifications** : planning modifié (ajout, retrait, horaire), nouvelles propositions, nouveau résultat de moulinette (« Nouveau résultat : my_hunter — 12/20 tests (60 %) », un clic sur le message dans l'app ouvre le détail), rappel avant chaque activité.
- **Rappels en popup** (Paramètres › Style du rappel, désactivé par défaut) : une île en haut de l'écran, une carte en haut à droite ou une carte au centre, par-dessus les autres fenêtres, au lieu d'une notification. « Tester » montre un exemple, tout comme `planning-app --preview-reminder island|card|center`, même quand l'app tourne déjà.
- **Messages Teams en popup** (Paramètres › Teams › Style des notifications, désactivé par défaut) : les mêmes trois styles et la même fenêtre (donc les mêmes règles Hyprland), avec l'auteur, le canal, un aperçu et la couleur de la bannière d'annonce. Plusieurs messages d'un coup tiennent dans un seul popup. Un rappel d'activité affiché reste prioritaire : le message part alors en notification système.
- **Arrière-plan** : fermer la fenêtre la cache, l'app reste dans la barre système (Ouvrir Epiplan, Actualiser, Quitter) et les notifications et rappels continuent. Lancée depuis un terminal, la fermeture quitte l'app pour rendre la main au shell. `--hidden` démarre sans fenêtre, pour le lancement à la connexion.
- **Recherche** : `Ctrl K` partout, sans tenir compte des accents. `?` affiche tous les raccourcis.
- Responsive : ordinateur, tablette, téléphone.

## Sécurité

- Les inscriptions sont **désactivées** sauf si l'app est lancée avec `EPIPLAN_ENABLE_WRITES=1`. Chaque inscription est d'abord simulée (dry run), puis confirmée. 5 au plus par lancement (`EPIPLAN_MAX_WRITES`), toutes notées dans `audit.jsonl`.
- Jetons dans `~/.config/epiplan/tokens.json`, lisibles par l'utilisateur seul (`0600` sous Unix).
- Moulinette et projets en lecture seule côté my.epitech.eu : uniquement des requêtes GET, aucune commande ne lance de passage.
- Dossiers des projets : `git` est lancé sans shell, avec une adresse GitHub vérifiée (`github.com/<org>/<dépôt>`, aucun argument commençant par `-`), `GIT_TERMINAL_PROMPT=0` et SSH en mode batch. Un dossier n'est déplacé que par un renommage à l'intérieur du dossier des projets (jamais copié ni supprimé, refusé si la destination existe ou si l'archive est sur un autre disque). Chaque clonage et archivage est noté dans `audit.jsonl`. Le dépôt du groupe n'est jamais enregistré par l'interface (son nom peut contenir le login de qui l'a créé). Seule la taille du groupe est gardée (jamais les logins des autres membres), les correcteurs n'apparaissent pas.
- Réseau : `https://my.epitech.eu/api` ; la fenêtre de connexion charge `my.epitech.eu` et la page de connexion Microsoft, isolées des commandes de l'app ; et seulement si Teams est connecté `login.microsoftonline.com` et `graph.microsoft.com` (depuis Rust, jamais depuis la page). Un PDF de sujet s'ouvre dans le navigateur du système par son lien signé temporaire (S3), relu par Rust auprès de my.epitech.eu et vérifié (https, signé) : la page ne peut pas faire ouvrir une autre adresse. Content Security Policy stricte (aucun script externe), prototypes JS figés, permissions Tauri minimales (`core:default`, `notification:default`).
- Une seule instance à la fois : un second lancement remet la fenêtre existante au premier plan (sauf avec `--hidden`). Hors lancement depuis un terminal, seul « Quitter » dans la barre système arrête l'app.

## Installer sur Linux

### Ubuntu (22.04 ou plus récent), Debian

```sh
sudo apt install build-essential curl wget file libwebkit2gtk-4.1-dev libxdo-dev libssl-dev \
  libayatana-appindicator3-dev librsvg2-dev
curl https://sh.rustup.rs -sSf | sh          # Rust
# Node.js 20 ou plus récent (nvm, ou le paquet de nodesource)
git clone https://github.com/LriMathis/planning-app.git   # dépôt privé : il faut y avoir accès
cd planning-app                                            # toutes les commandes suivantes, depuis ce dossier
npm ci
npx tauri build --bundles deb                 # puis : sudo apt install ./target/release/bundle/deb/*.deb
```

Sans paquet ni `sudo` : `./install-linux.sh` à la place de la dernière ligne (binaire dans `~/.local/bin`,
raccourci « Epiplan » dans le menu, comme sous Arch).

L'icône de la barre système s'affiche avec l'extension « Ubuntu AppIndicators » (active par défaut sur Ubuntu).
Sur un bureau Wayland autre que Hyprland (GNOME, KDE…), l'app passe par XWayland pour pouvoir placer ses popups,
seulement quand un style de popup est choisi (à partir du lancement suivant) ;
`GDK_BACKEND=wayland` force le Wayland natif, mais les popups s'ouvrent alors là où le bureau le décide.
Lancement à la connexion : Paramètres › Démarrage.

### Arch, Hyprland

```sh
sudo pacman -S --needed webkit2gtk-4.1 libappindicator-gtk3 librsvg rust nodejs npm
git clone https://github.com/LriMathis/planning-app.git   # dépôt privé : il faut y avoir accès
cd planning-app                                            # toutes les commandes suivantes, depuis ce dossier
npm ci
./install-linux.sh
```

Le script construit le binaire, l'installe dans `~/.local/bin` et crée le raccourci « Epiplan »
dans le menu des applications (icône comprise).

Hyprland ne lit pas les lancements automatiques des autres bureaux ni ne laisse une app placer ses fenêtres.
Dans la config (ici en Lua ; en `hyprland.conf` : `exec-once` et `windowrule`) :

```lua
hl.on("hyprland.start", function ()
    hl.exec_cmd("env EPIPLAN_ENABLE_WRITES=1 planning-app --hidden")
end)

local epiplan = "^(Epiplan rappel)(.*)$"
hl.window_rule({match = {title = epiplan }, float = true})
hl.window_rule({match = {title = epiplan }, pin = true})
hl.window_rule({match = {title = epiplan }, no_initial_focus = true})
hl.window_rule({match = {title = epiplan }, decorate = false})
hl.window_rule({match = {title = "^(Epiplan rappel île)$" },    move = {"(monitor_w*.5-window_w*.5)", 8}})
hl.window_rule({match = {title = "^(Epiplan rappel carte)$" },  move = {"(monitor_w-window_w-16)", 56}})
hl.window_rule({match = {title = "^(Epiplan rappel centre)$" }, center = true})
```

### Connexion

Au premier lancement, l'app affiche « Se connecter à myEpitech » : une fenêtre my.epitech.eu s'ouvre,
on s'y connecte avec son compte Office 365 Epitech (double authentification comprise) et elle se ferme
d'elle-même. Les outils Python epiplan ne sont pas nécessaires.

- Les jetons vont dans `~/.config/epiplan/tokens.json`, au même format que les
  [outils Python epiplan](https://github.com/daniilsys/epiplan) : si eux aussi sont installés, ils partagent la session.
- Le jeton est renouvelé par `/api/auth/refresh`. Quand ce n'est plus possible, l'app refait la connexion
  dans une fenêtre cachée, avec la session Microsoft gardée par la fenêtre de connexion (dossier
  `login-webview` des données de l'app). Si Microsoft redemande le mot de passe, l'écran de connexion
  revient (et une notification si l'app tourne en arrière-plan).
- La page my.epitech.eu de cette fenêtre n'a accès à aucune commande de l'app : les jetons sont lus par un
  petit script dans `localStorage`, puis passés à Rust par une adresse fictive (`planning-app.invalid`)
  que l'app intercepte et ne charge jamais.
- Paramètres › Compte : « Se reconnecter » et « Se déconnecter » (efface les jetons et la session Microsoft
  de la fenêtre).

## Teams

Une app Microsoft dans le tenant de l'école, créée une fois (https://entra.microsoft.com › App registrations) :
1. *New registration* : nom `Epiplan`, *Accounts in this organizational directory only*, pas de Redirect URI.
2. *Authentication* › *Allow public client flows* : **Yes**.
3. *API permissions* › Microsoft Graph › *Delegated* : `ChannelMessage.Read.All`, `Team.ReadBasic.All`,
   `Channel.ReadBasic.All`, `offline_access` (et `User.Read`, déjà présent).

Puis dans Epiplan, Paramètres › Teams : l'*Application (client) ID* et le *Directory (tenant) ID*, « Se connecter »
(un code à entrer sur microsoft.com/devicelogin), l'équipe et le canal à suivre. Tout est enregistré dans
`~/.config/epiplan/teams.json` (`0600`). Les élèves d'une même école peuvent utiliser la même app.

## Développement

```sh
npm ci
npx tauri dev            # fenêtre avec rechargement à chaud
npm run check            # types + lint + tests front + tests Rust
npx tauri build          # paquets .deb / .AppImage / .msi / .dmg selon le système
npx tauri build --no-bundle   # binaire seul : target/release/planning-app
```

| Dossier | Contenu |
|---|---|
| `crates/planning-core` | Client my.epitech.eu, règles, conseils, écritures gardées, moulinette et projets en lecture seule (`mouli.rs`, `projects.rs`) |
| `src-tauri` | Coque Tauri : commandes minces, plugins (notifications, instance unique, état de fenêtre), icône de la barre système |
| `src/lib` | Logique sans interface : dates, mise en page de la grille, surveillance, erreurs, thèmes, moulinette. Testée dans `*.test.ts` |
| `src/pages`, `src/components` | Interface |

Choix du lint (`.oxlintrc.json`) : les rôles ARIA sur `<button>` (radio, switch) suivent le modèle W3C et restent autorisés.
La remise en chargement dans un effet et la dépendance `version` (déclencheur d'actualisation) sont voulues.

## Configuration

`~/.config/epiplan/` : `planning_app.json` et `rules.md` (règles), `refused.json` (activités ignorées),
`workspace.json` (dossier des projets, dossier d'archive, archivage automatique),
`tokens.json` (connexion), `audit.jsonl` (journal). Les préférences d'affichage
sont dans le stockage local de la fenêtre. Connexion : bouton « Se connecter à myEpitech », ou Paramètres › Compte.

## Licences tierces

- [SVAR React Calendar](https://github.com/svar-widgets/react-calendar) et ses paquets `@svar-ui/*` : licence MIT, Copyright (c) 2025 XB Software Sp. z o.o. Texte complet dans `node_modules/@svar-ui/react-calendar/license.txt`. Seule l'édition open source est utilisée (pas de clé PRO).
