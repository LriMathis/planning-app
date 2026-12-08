import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { frenchError } from "../lib/errors";
import { Button, FieldRow, Section } from "./ui";

/** Paramètres > Compte: who is signed in, sign in again, sign out. */
export function AccountSettings({ toast }: { toast: (text: string) => void }) {
  const [login, setLogin] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .profile()
      .then((p) => setLogin(p.login))
      .catch(() => setLogin(null));
  }, []);

  const act = (run: () => Promise<void>, done: string) => {
    setBusy(true);
    run()
      .then(() => toast(done))
      .catch((e) => toast(frenchError(e)))
      .finally(() => setBusy(false));
  };

  return (
    <Section title="Compte">
      <FieldRow label="myEpitech" hint={login ? `Connecté : ${login}` : "Session non vérifiée."}>
        <div className="flex gap-2">
          <Button variant="outline" disabled={busy} onClick={() => act(api.login, "Reconnecté à myEpitech.")}>
            Se reconnecter
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => act(api.logout, "Déconnecté de myEpitech.")}>
            Se déconnecter
          </Button>
        </div>
      </FieldRow>
    </Section>
  );
}
