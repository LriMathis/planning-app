// Paramètres › Teams: pour l'instant, juste l'URL du relais perso (la connexion à une app
// Microsoft est retirée temporairement, voir crates/planning-core/src/teams.rs pour le reste).

import { useEffect, useState } from "react";
import { api, type TeamsStatus } from "../lib/api";
import { usePrefs } from "../lib/prefs";
import { Button, FieldRow, Section, Switch } from "./ui";

const input = "h-8 w-72 rounded-md border border-line bg-bg px-3 text-[13px] text-fg outline-none focus:border-accent";

export function TeamsSettings({ toast }: { toast: (text: string) => void }) {
  const { prefs, setPrefs } = usePrefs();
  const [status, setStatus] = useState<TeamsStatus | null>(null);
  const [relayUrl, setRelayUrl] = useState("");

  const reload = () => api.teamsStatus().then(setStatus);

  useEffect(() => {
    reload().catch(() => setStatus(null));
  }, []);

  if (!status) return null;

  return (
    <Section title="Teams">
      <FieldRow label="URL de relais pour Teams">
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
      <FieldRow label="Nouveaux messages" hint="Une notification pour chaque nouveau message du canal, vérifié à chaque actualisation.">
        <Switch label="Nouveaux messages Teams" checked={prefs.notifyTeams} onChange={(v) => setPrefs({ notifyTeams: v })} />
      </FieldRow>
    </Section>
  );
}
