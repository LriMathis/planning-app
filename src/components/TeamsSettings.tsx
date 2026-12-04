// Paramètres › Teams: app ids, Microsoft sign-in (device code), followed team and channel.

import { useEffect, useRef, useState } from "react";
import { api, type DeviceCode, type Named, type TeamsStatus } from "../lib/api";
import { usePrefs } from "../lib/prefs";
import { Button, FieldRow, Section, Select, Switch } from "./ui";

const input = "h-8 w-72 rounded-md border border-line bg-bg px-3 text-[13px] text-fg outline-none focus:border-accent";

/** Outside the component: the purity lint takes the login handler for render code. */
const secondsFromNow = (s: number) => Date.now() + s * 1000;

export function TeamsSettings({ toast }: { toast: (text: string) => void }) {
  const { prefs, setPrefs } = usePrefs();
  const [status, setStatus] = useState<TeamsStatus | null>(null);
  const [ids, setIds] = useState({ clientId: "", tenantId: "" });
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [teams, setTeams] = useState<Named[]>([]);
  const [channels, setChannels] = useState<Named[]>([]);
  const [relayUrl, setRelayUrl] = useState("");
  const polling = useRef<number | null>(null);

  const reload = () =>
    api.teamsStatus().then((s) => {
      setStatus(s);
      setIds({ clientId: s.clientId, tenantId: s.tenantId });
      return s;
    });

  useEffect(() => {
    reload().catch(() => setStatus(null));
    return () => {
      if (polling.current) window.clearTimeout(polling.current);
    };
  }, []);

  // Signed in: the teams to pick from, then the channels of the chosen one.
  useEffect(() => {
    if (!status?.signedIn) return;
    api.teamsTeams().then(setTeams).catch((e) => toast(`Équipes non chargées : ${String(e)}`));
  }, [status?.signedIn, toast]);
  const teamId = status?.team?.id;
  useEffect(() => {
    if (!teamId) return setChannels([]);
    api.teamsChannels(teamId).then(setChannels).catch((e) => toast(`Canaux non chargés : ${String(e)}`));
  }, [teamId, toast]);

  if (!status) return null;

  const saveIds = async () => {
    await api.teamsSetApp(ids.clientId, ids.tenantId);
    await reload();
    toast("Application Microsoft enregistrée");
  };

  const login = async () => {
    try {
      const c = await api.teamsLoginStart();
      setCode(c);
      const deadline = secondsFromNow(c.expiresIn);
      const poll = async () => {
        const r = await api.teamsLoginPoll(c.deviceCode).catch((e) => ({ state: "failed" as const, error: String(e) }));
        if (r.state === "pending" && Date.now() < deadline) {
          polling.current = window.setTimeout(poll, c.interval * 1000);
          return;
        }
        setCode(null);
        if (r.state === "done") {
          toast(`Teams connecté${r.account ? ` : ${r.account}` : ""}`);
          await reload();
          await auto();
        } else toast(r.state === "failed" ? `Connexion Teams impossible : ${r.error}` : "Code expiré, recommence.");
      };
      polling.current = window.setTimeout(poll, c.interval * 1000);
    } catch (e) {
      toast(`Connexion Teams impossible : ${String(e)}`);
    }
  };

  /** One team: follows its General channel. Several: lists them, General comes with the pick. */
  const auto = async () => {
    try {
      const r = await api.teamsAuto();
      if (r.state === "picked") toast(`Canal suivi : ${r.team.name} › ${r.channel.name}`);
      else {
        setTeams(r.teams);
        toast(`${r.teams.length} équipes trouvées : choisis la tienne, le canal Général suivra.`);
      }
      await reload();
    } catch (e) {
      toast(`Équipe non trouvée : ${String(e)}`);
    }
  };

  const logout = async () => {
    await api.teamsLogout();
    setTeams([]);
    await reload();
  };

  const pickTeam = async (id: string) => {
    const team = teams.find((t) => t.id === id) ?? null;
    const general = team ? await api.teamsPrimaryChannel(team.id).catch(() => null) : null;
    await api.teamsSelect(team, general);
    await reload();
    if (team && general) toast(`Canal suivi : ${team.name} › ${general.name}`);
  };
  const pickChannel = async (id: string) => {
    const channel = channels.find((c) => c.id === id) ?? null;
    await api.teamsSelect(status.team, channel);
    await reload();
    if (channel) toast(`Canal suivi : ${channel.name}`);
  };

  const idsChanged = ids.clientId !== status.clientId || ids.tenantId !== status.tenantId;

  return (
    <Section title="Teams">
      <FieldRow label="Application Microsoft" hint="Les ID de l'app Epiplan créée dans entra.microsoft.com (App registrations).">
        <div className="flex flex-col items-end gap-1.5">
          <input
            aria-label="ID d'application (client)"
            placeholder="Application (client) ID"
            value={ids.clientId}
            onChange={(e) => setIds({ ...ids, clientId: e.target.value })}
            className={input}
          />
          <input
            aria-label="ID d'annuaire (tenant)"
            placeholder="Directory (tenant) ID"
            value={ids.tenantId}
            onChange={(e) => setIds({ ...ids, tenantId: e.target.value })}
            className={input}
          />
          {idsChanged && (
            <Button variant="outline" onClick={saveIds}>
              Enregistrer
            </Button>
          )}
        </div>
      </FieldRow>

      <FieldRow
        label="Compte"
        hint={
          code
            ? "Ouvre la page, entre le code et connecte-toi avec ton compte Epitech. L'app attend ta connexion."
            : status.signedIn
              ? (status.account ?? "Connecté")
              : "Lecture seule : Epiplan ne peut rien publier dans Teams."
        }
      >
        {code ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              title="Copier le code"
              onClick={() => navigator.clipboard?.writeText(code.userCode).then(() => toast("Code copié"))}
              className="rounded-md border border-line-strong px-2.5 py-1 font-mono text-[15px] tracking-widest text-fg"
            >
              {code.userCode}
            </button>
            <Button variant="primary" onClick={() => api.openMicrosoftUrl(code.verificationUri).catch((e) => toast(String(e)))}>
              Ouvrir la page
            </Button>
          </div>
        ) : status.signedIn ? (
          <Button variant="outline" onClick={logout}>
            Déconnecter
          </Button>
        ) : (
          <Button variant="outline" onClick={login}>
            {status.clientId && status.tenantId ? "Se connecter" : "Renseigne les ID d'abord"}
          </Button>
        )}
      </FieldRow>

      {status.signedIn && (
        <>
          <FieldRow label="Équipe" hint="Le canal Général de l'équipe est choisi tout seul.">
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={auto}>
                Trouver automatiquement
              </Button>
              <Select
                label="Équipe"
                value={status.team?.id ?? ""}
                options={[{ value: "", label: teams.length ? "Choisir…" : "Chargement…" }, ...teams.map((t) => ({ value: t.id, label: t.name }))]}
                onChange={pickTeam}
              />
            </div>
          </FieldRow>
          {status.team && (
            <FieldRow label="Canal suivi">
              <Select
                label="Canal suivi"
                value={status.channel?.id ?? ""}
                options={[{ value: "", label: "Choisir…" }, ...channels.map((c) => ({ value: c.id, label: c.name }))]}
                onChange={pickChannel}
              />
            </FieldRow>
          )}
          <FieldRow
            label="Relais (si pas d'accord admin)"
            hint={
              status.relayConfigured
                ? "Configuré : les messages passent par ton relais tant que l'admin n'a pas validé ChannelMessage.Read.All."
                : "URL d'un relais à toi (ex. un Worker Cloudflare recevant un flux Power Automate), avec sa clé de lecture déjà dans l'URL."
            }
          >
            {status.relayConfigured ? (
              <Button
                variant="outline"
                onClick={async () => {
                  await api.teamsSetRelay(null);
                  await reload();
                  toast("Relais retiré");
                }}
              >
                Retirer le relais
              </Button>
            ) : (
              <div className="flex flex-col items-end gap-1.5">
                <input
                  aria-label="URL du relais"
                  placeholder="https://…workers.dev/messages?key=…"
                  value={relayUrl}
                  onChange={(e) => setRelayUrl(e.target.value)}
                  className={input}
                />
                <Button
                  variant="outline"
                  onClick={async () => {
                    if (!relayUrl.trim()) return;
                    await api.teamsSetRelay(relayUrl.trim());
                    setRelayUrl("");
                    await reload();
                    toast("Relais enregistré");
                  }}
                >
                  Enregistrer
                </Button>
              </div>
            )}
          </FieldRow>
          <FieldRow
            label="Microsoft To Do (si pas d'accord admin)"
            hint="Un flow Power Automate écrit chaque message dans une liste To Do dédiée de ton compte ; Epiplan la lit avec ton propre jeton Microsoft. Aucun serveur, rien de partagé."
          >
            <Switch
              label="Lire les messages depuis To Do"
              checked={status.useTodo}
              onChange={async (v) => {
                await api.teamsSetTodo(v);
                await reload();
                toast(v ? "Lecture via To Do activée" : "Lecture via To Do désactivée");
              }}
            />
          </FieldRow>
          <FieldRow label="Nouveaux messages" hint="Une notification pour chaque nouveau message du canal, vérifié à chaque actualisation.">
            <Switch label="Nouveaux messages Teams" checked={prefs.notifyTeams} onChange={(v) => setPrefs({ notifyTeams: v })} />
          </FieldRow>
        </>
      )}
    </Section>
  );
}
