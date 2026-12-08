// Paramètres › Teams: le relais (clé demandée au Worker partagé, ou URL perso saisie à la main).
// La connexion à une app Microsoft est retirée temporairement, voir crates/planning-core/src/teams.rs.

import { useEffect, useState } from "react";
import { api, type TeamsStatus } from "../lib/api";
import { notify } from "../lib/notify";
import { POPUP_STYLES, usePrefs } from "../lib/prefs";
import { sampleMessages } from "../lib/teams";
import { Button, FieldRow, Section, Select, Switch } from "./ui";

const input = "h-8 w-72 rounded-md border border-line bg-bg px-3 text-[13px] text-fg outline-none focus:border-accent";

export function TeamsSettings({ toast }: { toast: (text: string) => void }) {
  const { prefs, setPrefs } = usePrefs();
  const [status, setStatus] = useState<TeamsStatus | null>(null);
  const [relayUrl, setRelayUrl] = useState("");

  const [manual, setManual] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);

  const reload = () => api.teamsStatus().then(setStatus);

  const requestRelay = async () => {
    setRequesting(true);
    setRequestError(null);
    try {
      await api.teamsRequestRelay();
      await reload();
      toast("Relais connecté");
    } catch (e) {
      setRequestError(String(e));
    } finally {
      setRequesting(false);
    }
  };

  useEffect(() => {
    reload().catch(() => setStatus(null));
  }, []);

  if (!status) return null;

  /** Example posts in the chosen style (several: the grouped popup). */
  const test = (n: number) => {
    const style = prefs.teamsPopupStyle;
    if (style === "none") return notify("Teams · Général", n > 1 ? `${n} nouveaux messages` : `Jordan De gruttola : ${sampleMessages(1)[0].preview}`);
    api.showReminder({ kind: "teams", style, messages: sampleMessages(n) }).catch((e) => toast(`Popup impossible : ${String(e)}`));
  };

  return (
    <Section title="Teams">
      <FieldRow
        label="Relais Teams"
        hint="Le relais vérifie ta session my.epitech.eu et te donne ta propre clé. Redemander remplace l'ancienne."
      >
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-2">
            {status.relayConfigured && (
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
            )}
            <Button variant={status.relayConfigured ? "outline" : "primary"} disabled={requesting} onClick={requestRelay}>
              {requesting ? "Demande en cours…" : status.relayConfigured ? "Nouvelle clé" : "Demander une URL au relais"}
            </Button>
          </div>
          {requestError && <p className="max-w-72 text-right text-[12px] text-red">{requestError}</p>}
          {!status.relayConfigured &&
            (manual ? (
              <div className="flex items-center gap-2">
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
                    setManual(false);
                    await reload();
                    toast("Relais enregistré");
                  }}
                >
                  Enregistrer
                </Button>
              </div>
            ) : (
              <button type="button" className="text-[12px] text-muted underline-offset-2 hover:underline" onClick={() => setManual(true)}>
                Saisir une URL à la main
              </button>
            ))}
        </div>
      </FieldRow>
      <FieldRow label="Nouveaux messages" hint="Une notification pour chaque nouveau message du canal, vérifié à chaque actualisation.">
        <Switch label="Nouveaux messages Teams" checked={prefs.notifyTeams} onChange={(v) => setPrefs({ notifyTeams: v })} />
      </FieldRow>
      <FieldRow
        label="Style des notifications"
        hint="Comme les rappels : une île, une carte ou une fenêtre au centre. Plusieurs messages d'un coup sont regroupés dans un seul popup."
      >
        <div className="flex items-center gap-2">
          <Select label="Style des notifications Teams" value={prefs.teamsPopupStyle} options={POPUP_STYLES} onChange={(v) => setPrefs({ teamsPopupStyle: v })} />
          <Button variant="outline" onClick={() => test(1)}>
            Tester
          </Button>
          <Button variant="outline" onClick={() => test(3)} title="Trois messages arrivés d'un coup">
            Tester à 3
          </Button>
        </div>
      </FieldRow>
    </Section>
  );
}
