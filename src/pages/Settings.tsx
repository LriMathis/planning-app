import { useEffect, useState } from "react";
import { api, type ReminderStyle } from "../lib/api";
import {
    askPermission,
    notify,
    permission,
    type Permission,
} from "../lib/notify";
import { DEFAULT_PREFS, isLinux, POPUP_STYLES, THEMES, usePrefs } from "../lib/prefs";
import { isAndroid, isIOS, isMobile } from "../lib/platform";
import { SHORTCUTS } from "../lib/shortcuts";
import { TeamsSettings } from "../components/TeamsSettings";
import { AccountSettings } from "../components/AccountSettings";
import { ProjectsSettings } from "../components/ProjectsSettings";
import {
    Button,
    FieldRow,
    Kbd,
    PageHeader,
    Pill,
    Section,
    Select,
    Switch,
} from "../components/ui";
import { Check } from "lucide-react";

type Props = { writes: boolean; toast: (text: string) => void; onChanged: () => void };


/** A reminder 5 min ahead, to see the chosen style (id 0: "Voir" only shows the app). */
function preview(style: ReminderStyle, theme: string) {
    const at = (min: number) => {
        const d = new Date(Date.now() + min * 60_000);
        const p = (n: number) => String(n).padStart(2, "0");
        const off = -d.getTimezoneOffset();
        const tz = `${off >= 0 ? "+" : "-"}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}${tz}`;
    };
    return api.showReminder({
        kind: "activity",
        style,
        id: 0,
        title: "Mid-term ORGANIZED",
        module: "G-PRO-100",
        start: at(5),
        end: at(25),
        slot: true,
        leave: true,
        theme,
    });
}

const REMINDERS = [
    { value: 0, label: "Pas de rappel" },
    { value: 10, label: "10 min avant" },
    { value: 15, label: "15 min avant" },
    { value: 30, label: "30 min avant" },
    { value: 60, label: "1 h avant" },
    { value: 120, label: "2 h avant" },
];

const REFRESH = [2, 5, 10, 15, 30].map((m) => ({
    value: m,
    label: `Toutes les ${m} min`,
}));

const HOURS = Array.from({ length: 24 }, (_, h) => ({
    value: h,
    label: `${h}:00`,
}));

export function Settings({ writes, toast, onChanged }: Props) {
    const { prefs, setPrefs } = usePrefs();
    const [perm, setPerm] = useState<Permission>("unknown");
    const [autostart, setAutostart] = useState<Awaited<ReturnType<typeof api.autostartState>> | null>(null);

    useEffect(() => {
        permission().then(setPerm);
        if (!isMobile) api.autostartState().then(setAutostart).catch(() => setAutostart(null));
    }, []);

    const forget = () => {
        try {
            [
                "planning.snapshot",
                "planning.seenProposals",
                "planning.reminded",
                "planning.seenMouliRuns",
                "planning.archiveWarned",
            ].forEach((k) => localStorage.removeItem(k));
        } catch {
            /* nothing stored */
        }
        toast("Historique des notifications effacé");
    };

    return (
        <div className="space-y-4 pb-10">
            <PageHeader
                title="Paramètres"
                sub="Apparence, notifications et fonctionnement de l'app. Tes règles sont dans Règles."
            />

            <Section title="Apparence">
                <div className="px-4 py-3">
                    <p className="mb-3 font-medium text-fg">Thème</p>
                    <div
                        role="radiogroup"
                        aria-label="Thème"
                        className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2"
                    >
                        {THEMES.map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                role="radio"
                                aria-checked={prefs.theme === t.id}
                                onClick={() => setPrefs({ theme: t.id })}
                                className={`relative flex items-center gap-3 rounded-[14px] px-3 py-3 text-left transition-colors ${
                                    prefs.theme === t.id
                                        ? "bg-accent-soft shadow-[inset_0_0_0_2px_var(--accent)]"
                                        : "bg-card-2 hover:bg-card-3"
                                }`}
                            >
                                <span className="flex -space-x-1.5" aria-hidden>
                                    {t.swatch.map((c) => (
                                        <span
                                            key={c}
                                            className="size-5 rounded-full border-2 border-card-2"
                                            style={{ background: c }}
                                        />
                                    ))}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-semibold text-fg">
                                        {t.label}
                                    </span>
                                    <span className="block text-xs text-muted">
                                        {t.hint}
                                    </span>
                                </span>
                                {prefs.theme === t.id && (
                                    <Check className="size-4 shrink-0 text-accent-soft-foreground" aria-hidden />
                                )}
                            </button>
                        ))}
                    </div>
                </div>
                {!isMobile && (
                    <FieldRow
                        label="Fenêtre transparente"
                        hint={
                            isLinux
                                ? "Laisse voir le bureau à 10 %, comme Ghostty."
                                : "Disponible sous Linux uniquement."
                        }
                    >
                        <Switch
                            label="Fenêtre transparente"
                            checked={isLinux && prefs.transparency}
                            disabled={!isLinux}
                            onChange={(v) => setPrefs({ transparency: v })}
                        />
                    </FieldRow>
                )}
                <FieldRow
                    label="Heures affichées dans la semaine"
                    hint="La grille s'élargit si une activité tombe en dehors."
                >
                    <span className="flex items-center gap-2 text-fg-2">
                        <Select
                            label="Début"
                            value={prefs.hourStart}
                            options={HOURS.slice(0, 13)}
                            onChange={(v) => setPrefs({ hourStart: v })}
                        />
                        à
                        <Select
                            label="Fin"
                            value={prefs.hourEnd}
                            options={HOURS.slice(12)}
                            onChange={(v) => setPrefs({ hourEnd: v })}
                        />
                    </span>
                </FieldRow>
            </Section>

            <Section title="Notifications">
                <FieldRow
                    label="Notifications du système"
                    hint={
                        perm === "granted"
                            ? isMobile
                                ? "Autorisées. Elles arrivent quand l'app est ouverte ou en arrière-plan récent."
                                : "Autorisées. Elles s'affichent quand la fenêtre n'est pas au premier plan."
                            : perm === "denied"
                              ? isAndroid
                                  ? "Refusées. Autorise-les dans Réglages Android › Applications › Epiplan › Notifications."
                                  : isIOS
                                    ? "Refusées. Autorise-les dans Réglages › Notifications › Epiplan."
                                    : "Refusées. Autorise « Epiplan » dans les réglages de notifications de ton système."
                              : "Pas encore autorisées."
                    }
                >
                    {perm === "granted" ? (
                        <Button
                            variant="neutral"
                            onClick={() =>
                                notify(
                                    "Epiplan",
                                    "Les notifications fonctionnent.",
                                )
                            }
                        >
                            Tester
                        </Button>
                    ) : (
                        <Button
                            variant="neutral"
                            onClick={() => askPermission().then(setPerm)}
                        >
                            Autoriser
                        </Button>
                    )}
                </FieldRow>
                <FieldRow
                    label="Modifications du planning"
                    hint="Activité ajoutée, retirée ou déplacée sur les 4 prochaines semaines."
                >
                    <Switch
                        label="Modifications du planning"
                        checked={prefs.notifyChanges}
                        onChange={(v) => setPrefs({ notifyChanges: v })}
                    />
                </FieldRow>
                <FieldRow
                    label="Nouvelles propositions"
                    hint="Une activité ouverte correspond à tes règles."
                >
                    <Switch
                        label="Nouvelles propositions"
                        checked={prefs.notifyProposals}
                        onChange={(v) => setPrefs({ notifyProposals: v })}
                    />
                </FieldRow>
                <FieldRow
                    label="Résultats de la moulinette"
                    hint="Un nouveau passage sur un de tes projets, avec les tests réussis."
                >
                    <Switch
                        label="Résultats de la moulinette"
                        checked={prefs.notifyMouli}
                        onChange={(v) => setPrefs({ notifyMouli: v })}
                    />
                </FieldRow>
                <FieldRow
                    label="Rappel avant une activité"
                    hint="Pour les activités où tu es inscrit, quand l'app est ouverte."
                >
                    <Select
                        label="Rappel"
                        value={prefs.reminderMinutes}
                        options={REMINDERS}
                        onChange={(v) => setPrefs({ reminderMinutes: v })}
                    />
                </FieldRow>
                {!isMobile && (
                    <FieldRow
                        label="Style du rappel"
                        hint="Une petite fenêtre par-dessus tout le reste, au lieu d'une notification. « Tester » en montre un exemple. Sous GNOME ou KDE, son placement prend effet au prochain lancement de l'app."
                    >
                        <div className="flex items-center gap-2">
                            <Select
                                label="Style du rappel"
                                value={prefs.reminderPopup}
                                options={POPUP_STYLES}
                                onChange={(v) => setPrefs({ reminderPopup: v })}
                            />
                            <Button
                                variant="neutral"
                                onClick={() =>
                                    prefs.reminderPopup === "none"
                                        ? notify("Dans 5 min", "Mid-term ORGANIZED\nTon créneau : exemple")
                                        : preview(prefs.reminderPopup, prefs.theme).catch((e) => toast(`Rappel impossible : ${String(e)}`))
                                }
                            >
                                Tester
                            </Button>
                        </div>
                    </FieldRow>
                )}
                <FieldRow
                    label="Rappel 5 min avant"
                    hint="À l'heure de ton créneau quand l'activité en a, sinon au début de l'activité."
                >
                    <Switch
                        label="Rappel 5 min avant"
                        checked={prefs.leaveReminder}
                        onChange={(v) => setPrefs({ leaveReminder: v })}
                    />
                </FieldRow>
            </Section>

            <AccountSettings toast={toast} />

            <TeamsSettings toast={toast} />

            {!isMobile && <ProjectsSettings toast={toast} onChanged={onChanged} />}

            <Section title="Général">
                <FieldRow label="Page d'ouverture">
                    <Select
                        label="Page d'ouverture"
                        value={prefs.startPage}
                        options={[
                            { value: "inbox", label: "Propositions" },
                            { value: "week", label: "Semaine" },
                        ]}
                        onChange={(v) => setPrefs({ startPage: v })}
                    />
                </FieldRow>
                <FieldRow
                    label="Actualisation automatique"
                    hint="Vérifie aussi les modifications du planning."
                >
                    <Select
                        label="Actualisation"
                        value={prefs.refreshMinutes}
                        options={REFRESH}
                        onChange={(v) => setPrefs({ refreshMinutes: v })}
                    />
                </FieldRow>
            </Section>

            {!isMobile && (
                <Section title="Démarrage">
                    {autostart?.hyprland ? (
                        <FieldRow
                            label="Lancer à l'ouverture de session"
                            hint="Sur Hyprland, ajoute exec-once = planning-app --hidden à ta config (Hyprland ignore le réglage des autres bureaux)."
                        >
                            <span />
                        </FieldRow>
                    ) : (
                        autostart?.supported && (
                            <FieldRow
                                label="Lancer à l'ouverture de session"
                                hint="Démarre caché dans la barre système, pour que les rappels arrivent même sans ouvrir l'app."
                            >
                                <Switch
                                    label="Lancer à l'ouverture de session"
                                    checked={autostart.enabled}
                                    onChange={(v) =>
                                        api
                                            .setAutostart(v)
                                            .then(() => setAutostart({ ...autostart, enabled: v }))
                                            .catch((e) => toast(`Réglage non enregistré : ${String(e)}`))
                                    }
                                />
                            </FieldRow>
                        )
                    )}
                </Section>
            )}

            <Section title="Inscriptions">
                <FieldRow
                    label={writes ? "Inscriptions activées" : "Lecture seule"}
                    hint={
                        writes
                            ? isMobile
                                ? "Activées d'office sur téléphone. Chaque inscription est vérifiée puis confirmée. 5 inscriptions au plus par lancement, toutes notées dans audit.jsonl."
                                : "Chaque inscription est vérifiée puis confirmée. 5 inscriptions au plus par lancement, toutes notées dans audit.jsonl."
                            : "Lance l'app avec EPIPLAN_ENABLE_WRITES=1 pour pouvoir t'inscrire. Le lanceur du menu le fait déjà."
                    }
                >
                    <Pill tone={writes ? "ok" : "warn"}>
                        {writes ? "Activées" : "Lecture seule"}
                    </Pill>
                </FieldRow>
            </Section>

            <Section title="Données">
                <FieldRow
                    label="Dossier de configuration"
                    hint={
                        isMobile
                            ? "Règles, jetons de connexion et journal des inscriptions, dans le stockage privé de l'app."
                            : "Règles, jetons de connexion (lisibles par toi seul) et journal des inscriptions."
                    }
                >
                    <code className="rounded-[8px] bg-card-2 px-2 py-1 font-mono text-xs text-fg-2">
                        {isMobile ? "Stockage de l'app" : "~/.config/epiplan"}
                    </code>
                </FieldRow>
                <FieldRow
                    label="Activités ignorées"
                    hint="Les fait réapparaître dans Propositions."
                >
                    <Button
                        variant="neutral"
                        onClick={async () => {
                            await api.setRefused([]);
                            toast("Activités ignorées réaffichées");
                        }}
                    >
                        Réafficher
                    </Button>
                </FieldRow>
                <FieldRow
                    label="Historique des notifications"
                    hint="La prochaine vérification repartira de zéro, sans rien annoncer."
                >
                    <Button variant="neutral" onClick={forget}>
                        Effacer
                    </Button>
                </FieldRow>
                <FieldRow
                    label="Préférences de l'app"
                    hint="Thème, notifications et réglages ci-dessus. Tes règles ne changent pas."
                >
                    <Button
                        variant="danger"
                        onClick={() => {
                            setPrefs(DEFAULT_PREFS);
                            toast("Préférences réinitialisées");
                        }}
                    >
                        Réinitialiser
                    </Button>
                </FieldRow>
            </Section>

            {!isMobile && (
                <Section title="Raccourcis clavier">
                    <ul className="grid gap-x-6 sm:grid-cols-2">
                        {SHORTCUTS.map((s) => (
                            <li
                                key={s.label + s.keys.join()}
                                className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"
                            >
                                <span className="text-fg-2">
                                    {s.label}
                                    {s.where && (
                                        <span className="text-muted">
                                            {" "}
                                            ({s.where})
                                        </span>
                                    )}
                                </span>
                                <span className="flex shrink-0 gap-1">
                                    {s.keys.map((k) => (
                                        <Kbd key={k}>{k}</Kbd>
                                    ))}
                                </span>
                            </li>
                        ))}
                    </ul>
                </Section>
            )}

            <p className="text-center text-xs text-muted">
                Epiplan {__APP_VERSION__}, données my.epitech.eu
            </p>
        </div>
    );
}
