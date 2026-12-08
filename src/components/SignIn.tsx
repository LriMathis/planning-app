import { useState } from "react";
import { api } from "../lib/api";
import { frenchError } from "../lib/errors";
import { Button } from "./ui";

/** Shown instead of the pages while the app has no myEpitech session. */
export function SignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = () => {
    setBusy(true);
    setError(null);
    // On success the backend emits "signed-in" and App reloads everything.
    api
      .login()
      .catch((e) => setError(frenchError(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div className="max-w-sm space-y-3">
        <p className="font-medium text-fg">Connexion à myEpitech</p>
        <p className="text-[13px] text-muted">
          Une fenêtre my.epitech.eu s'ouvre : connecte-toi avec ton compte Office 365 Epitech. Elle se ferme
          d'elle-même une fois la connexion faite.
        </p>
        <Button variant="primary" onClick={signIn} disabled={busy}>
          {busy ? "Connexion en cours…" : "Se connecter à myEpitech"}
        </Button>
        {error && <p className="text-[13px] text-red">{error}</p>}
      </div>
    </div>
  );
}
