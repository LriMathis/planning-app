import { useState } from "react";
import { CalendarDays, LogIn } from "lucide-react";
import { api } from "../lib/api";
import { frenchError } from "../lib/errors";
import { isAndroid } from "../lib/platform";
import { Button, Card } from "./ui";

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
    <div className="grid h-full place-items-center bg-background p-6">
      <Card className="flex w-full max-w-sm flex-col items-center gap-5 p-8 text-center" label="Connexion à myEpitech">
        <span className="grid size-14 place-items-center rounded-[18px] bg-accent text-accent-foreground shadow-[0_8px_24px_var(--accent-shadow)]">
          <CalendarDays className="size-7" aria-hidden />
        </span>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-fg">Bienvenue sur Epiplan</h1>
          <p className="text-sm text-muted">
            {isAndroid
              ? "La page my.epitech.eu s'ouvre : connecte-toi avec ton compte Office 365 Epitech. Elle se ferme d'elle-même une fois la connexion faite."
              : "Une fenêtre my.epitech.eu s'ouvre : connecte-toi avec ton compte Office 365 Epitech. Elle se ferme d'elle-même une fois la connexion faite."}
          </p>
        </div>
        <Button variant="primary" onClick={signIn} disabled={busy} className="w-full">
          <LogIn className="size-4" aria-hidden />
          {busy ? "Connexion en cours…" : "Se connecter à myEpitech"}
        </Button>
        {error && <p className="rounded-[14px] bg-danger-soft px-3 py-2 text-[13px] text-danger-soft-foreground">{error}</p>}
      </Card>
    </div>
  );
}
