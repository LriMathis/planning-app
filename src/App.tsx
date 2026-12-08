import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EventDialog } from "./components/EventDialog";
import { SignIn } from "./components/SignIn";
import { notify as desktopNotify } from "./lib/notify";
import { Palette, ShortcutsHelp, type Command } from "./components/Palette";
import { BottomNav, NAV, PhoneNav, Sidebar, type Page } from "./components/Sidebar";
import { Spinner } from "@heroui/react";
import { RefreshCw, Search } from "lucide-react";
import { Button, Toast } from "./components/ui";
import { api } from "./lib/api";
import { addDays, mondayOf, upcomingMonday } from "./lib/format";
import { applyTheme, loadPrefs, PrefsContext, savePrefs, THEMES, type Prefs } from "./lib/prefs";
import { colorFor, PeopleContext, sameName, useFollowed, type People } from "./lib/followed";
import type { Profile, ProjectView, RunSummary, Settings as Rules } from "./lib/types";
import { peekCached } from "./lib/cache";
import { newestFirst, projectState, resultLabel, viewOfRun, type MouliView } from "./lib/mouli";
import { useWatcher } from "./lib/watcher";
import { isAndroid, useBackClose } from "./lib/platform";
import { Inbox } from "./pages/Inbox";
import { Modules } from "./pages/Modules";
import { PROJECTS_KEY } from "./pages/Projects";
import { Views } from "./pages/Views";
import { Rules as RulesPage } from "./pages/Rules";
import { Settings } from "./pages/Settings";
import { Teams } from "./pages/Teams";
import { Week } from "./pages/Week";

type ViewsPage = "mouli" | "projects";
const ROOTS: Record<ViewsPage, MouliView> = { mouli: { kind: "results" }, projects: { kind: "projects" } };

/** Typing in a field, or moving in a list (a select's options, tabs): single keys are not shortcuts there. */
const typing = (e: KeyboardEvent) => {
  const t = e.target;
  if (t instanceof HTMLInputElement) return !["checkbox", "radio"].includes(t.type);
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  return t instanceof Element && t.closest('[role="listbox"], [role="menu"]') !== null;
};

export default function App() {
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const [page, setPage] = useState<Page>(() => loadPrefs().startPage);
  const [rules, setRules] = useState<Rules | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [writes, setWrites] = useState(false);
  const [version, setVersion] = useState(0);
  const [openId, setOpenId] = useState<number | null>(null);
  /** The open activity came from "S'inscrire" in Propositions: its sheet starts the check by itself. */
  const [startRegister, setStartRegister] = useState(false);
  const openEvent = useCallback((id: number | null, register = false) => {
    setOpenId(id);
    setStartRegister(register);
  }, []);
  const [toast, setToast] = useState<{ text: string; open?: () => void } | null>(null);
  /** Where the Mouli and Projets pages are (their list, then a run, a history, a project). */
  const [stacks, setStacks] = useState<Record<ViewsPage, MouliView[]>>({ mouli: [ROOTS.mouli], projects: [ROOTS.projects] });
  const setStack = useCallback((p: ViewsPage, stack: MouliView[]) => setStacks((s) => ({ ...s, [p]: stack })), []);
  // A page of the sidebar clicked while already there goes back to its list.
  const goPage = useCallback(
    (p: Page) => {
      if ((p === "mouli" || p === "projects") && p === page) setStack(p, [ROOTS[p]]);
      setPage(p);
    },
    [page, setStack],
  );
  /** Shows `view` in the Mouli or Projets page (a toast, the palette), with "Retour" to its list. */
  const openView = useCallback(
    (p: ViewsPage, view: MouliView) => {
      setStack(p, view.kind === ROOTS[p].kind ? [ROOTS[p]] : [ROOTS[p], view]);
      setPage(p);
    },
    [setStack],
  );
  const [weekStart, setWeekStart] = useState(() => upcomingMonday());
  const [span, setSpan] = useState(7);
  const [overlay, setOverlay] = useState<"palette" | "help" | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [boot, setBoot] = useState(0);
  /** null until known; false shows the sign-in screen instead of the pages. */
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  useEffect(() => {
    applyTheme(prefs);
  }, [prefs]);

  useEffect(() => {
    setBootError(null);
    api
      .getSettings()
      .then(setRules)
      .catch((e) => setBootError(String(e)));
    api.writesEnabled().then(setWrites).catch(() => setWrites(false));
    api
      .authStatus()
      .then((s) => {
        setSignedIn(s.signedIn);
        if (s.signedIn) api.profile().then(setProfile).catch(() => setProfile(null));
      })
      .catch(() => setSignedIn(null));
  }, [boot]);

  // A toast that leads somewhere (a new moulinette result) stays longer, to leave time to click it.
  const notify = useCallback((text: string, open?: () => void) => {
    const shown = { text, open };
    setToast(shown);
    window.setTimeout(() => setToast((t) => (t === shown ? null : t)), open ? 8000 : 4000);
  }, []);

  // Every refresh (Ctrl R, timer, after a registration or a rules change) wants fresh data:
  // drop the backend's 30 s read cache first, then let every page reload.
  const refresh = useCallback(() => {
    api
      .clearCache()
      .catch(() => {})
      .finally(() => setVersion((v) => v + 1));
  }, []);

  // Android's back button closes the activity sheet.
  useBackClose(() => openEvent(null), openId !== null);

  const upcoming = useWatcher({ prefs, version, toast: notify, onOpenView: openView, onFilesMoved: refresh });

  // People you follow: their colours, follow / unfollow from anywhere, and the week filtered on one of them.
  const [focusPerson, setFocusPerson] = useState<string | null>(null);
  const followedList = useMemo(() => rules?.people ?? [], [rules]);
  const upcomingFollowed = useFollowed(
    upcoming.map((i) => i.event.id),
    version,
  );
  const friends = useMemo(
    () =>
      followedList.map((name) => ({
        name,
        count: upcoming.filter((i) => upcomingFollowed[i.event.id]?.some((n) => sameName(n, name))).length,
      })),
    [followedList, upcoming, upcomingFollowed],
  );
  const people = useMemo<People>(() => {
    const save = async (list: string[], message: string) => {
      if (!rules) return;
      const next = { ...rules, people: list };
      try {
        await api.saveSettings(next);
        setRules(next);
        notify(message);
        refresh();
      } catch (e) {
        notify(`Règles non enregistrées : ${String(e)}`);
      }
    };
    return {
      followed: followedList,
      colorOf: (name) => colorFor(name, followedList),
      isFollowed: (name) => followedList.some((f) => sameName(f, name)),
      follow: (name) => save([...followedList, name], `Tu suis maintenant ${name}`),
      unfollow: (name) => save(followedList.filter((f) => !sameName(f, name)), `Tu ne suis plus ${name}`),
      focus: (name) => {
        setFocusPerson((f) => (f && sameName(f, name) && page === "week" ? null : name));
        openEvent(null);
        setPage("week");
      },
      focused: page === "week" ? focusPerson : null,
    };
  }, [rules, followedList, notify, refresh, page, focusPerson, openEvent]);

  // Android pauses the page in the background: coming back shows fresh data at once.
  useEffect(() => {
    if (!isAndroid) return;
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  // Automatic refresh (pages + change detection).
  useEffect(() => {
    const id = window.setInterval(refresh, Math.max(1, prefs.refreshMinutes) * 60_000);
    return () => window.clearInterval(id);
  }, [refresh, prefs.refreshMinutes]);

  // "Voir l'activité" in a reminder popup.
  useEffect(() => {
    const unlisten = listen<number>("open-event", (e) => {
      setPage("week");
      openEvent(e.payload);
    }).catch(() => undefined);
    return () => void unlisten.then((stop) => stop?.());
  }, [openEvent]);

  // Popups on or off, also known to Rust at the next launch (XWayland on GNOME/KDE, reminder.rs).
  useEffect(() => {
    api.setPopupsEnabled(prefs.reminderPopup !== "none" || prefs.teamsPopupStyle !== "none").catch(() => undefined);
  }, [prefs.reminderPopup, prefs.teamsPopupStyle]);

  // "Ouvrir dans Epiplan" in a Teams popup.
  useEffect(() => {
    const unlisten = listen("open-teams", () => setPage("teams")).catch(() => undefined);
    return () => void unlisten.then((stop) => stop?.());
  }, []);

  // Sign-in done (button, Paramètres > Compte): reload the profile and every page.
  useEffect(() => {
    const unlisten = listen("signed-in", () => {
      setSignedIn(true);
      setBoot((b) => b + 1);
      refresh();
    }).catch(() => undefined);
    return () => void unlisten.then((stop) => stop?.());
  }, [refresh]);

  // Session gone and the hidden renewal needs the user: the sign-in screen, and a notification
  // when the app runs in the background (reminders only).
  useEffect(() => {
    const unlisten = listen("signed-out", () => {
      setSignedIn(false);
      setProfile(null);
      if (!document.hasFocus()) desktopNotify("Session myEpitech expirée", "Ouvre Planning pour te reconnecter.");
    }).catch(() => undefined);
    return () => void unlisten.then((stop) => stop?.());
  }, []);

  // "Actualiser" in the tray menu.
  useEffect(() => {
    const unlisten = listen("tray-refresh", refresh).catch(() => undefined);
    return () => void unlisten.then((stop) => stop?.());
  }, [refresh]);

  // Global shortcuts; page-specific ones (←, →, T, /, F) live in Week.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && k === "r") {
        e.preventDefault();
        refresh();
      } else if (mod && k === "k") {
        e.preventDefault();
        setOverlay((o) => (o === "palette" ? null : "palette"));
      } else if (mod && e.key === ",") {
        e.preventDefault();
        setPage("settings");
      } else if (!typing(e) && !mod && !e.altKey && overlay === null && openId === null) {
        const n = Number(e.key);
        if (n >= 1 && n <= NAV.length) setPage(NAV[n - 1].key);
        else if (e.key === "?") setOverlay("help");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [refresh, overlay, openId]);

  const goWeek = useCallback((d: Date) => {
    setWeekStart(mondayOf(d));
    setPage("week");
  }, []);

  const commands = useMemo<Command[]>(
    () => [
      ...NAV.map((n) => ({ id: `page-${n.key}`, group: "Pages", label: n.label, hint: isAndroid ? n.hint.replace(/ \(\d\)$/, "") : n.hint, run: () => setPage(n.key) })),
      { id: "today", group: "Actions", label: "Aller à cette semaine", hint: isAndroid ? undefined : "T", run: () => goWeek(upcomingMonday()) },
      { id: "next", group: "Actions", label: "Semaine suivante", run: () => goWeek(addDays(upcomingMonday(), 7)) },
      { id: "refresh", group: "Actions", label: "Actualiser", hint: isAndroid ? undefined : "Ctrl R", run: refresh },
      ...(isAndroid ? [] : [{ id: "help", group: "Actions", label: "Raccourcis clavier", hint: "?", run: () => setOverlay("help") }]),
      { id: "mouli-results", group: "Mouli", label: "Résultats de la moulinette", run: () => openView("mouli", ROOTS.mouli) },
      // The last results and projects loaded: each opens its page (none before the first load).
      ...newestFirst(peekCached<RunSummary[]>("mouli:results") ?? []).flatMap((r) => {
        const view = viewOfRun(r);
        return view ? [{ id: `mouli-${r.runId}`, group: "Mouli", label: `Résultat ${r.project}`, hint: resultLabel(r), run: () => openView("mouli", view) }] : [];
      }),
      ...(peekCached<ProjectView[]>(PROJECTS_KEY) ?? [])
        .filter((p) => projectState(p, new Date()) !== "past")
        .map((p) => ({ id: `project-${p.id}`, group: "Projets", label: `Projet ${p.name}`, hint: p.unitCode, run: () => openView("projects", { kind: "project", id: p.id, title: p.name }) })),
      ...THEMES.map((t) => ({ id: `theme-${t.id}`, group: "Thème", label: `Thème ${t.label}`, run: () => setPrefs({ theme: t.id }) })),
    ],
    // `overlay`: the results are read again each time the palette opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refresh, setPrefs, goWeek, openView, overlay],
  );

  if (signedIn === false) return <SignIn />;

  if (!rules)
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        {bootError ? (
          <div className="max-w-sm space-y-3 rounded-[20px] bg-card p-6">
            <p className="text-base font-bold text-fg">Tes règles n'ont pas pu être lues</p>
            <p className="text-[13px] text-muted">{bootError}</p>
            <p className="font-mono text-xs text-muted">~/.config/epiplan/planning_app.json</p>
            <Button variant="primary" onClick={() => setBoot((b) => b + 1)}>
              Réessayer
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-3 text-muted">
            <Spinner size="sm" />
            Chargement…
          </p>
        )}
      </div>
    );

  return (
    <PrefsContext.Provider value={{ prefs, setPrefs }}>
      <PeopleContext.Provider value={people}>
      <div className="flex h-full gap-4 md:p-4">
        <Sidebar
          page={page}
          onPage={goPage}
          profile={profile}
          weekStart={weekStart}
          onPickDay={(d) => setWeekStart(mondayOf(d))}
          writes={writes}
          version={version}
          onRefresh={refresh}
          onSearch={() => setOverlay("palette")}
          friends={friends}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Phone: compact top bar with search; BottomNav replaces the sidebar. */}
          <header className="flex shrink-0 items-center justify-between gap-3 px-4 pt-3 pb-1 md:hidden">
            <p className="text-[17px] font-bold tracking-tight text-fg">Epiplan</p>
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOverlay("palette")}
                className={`flex items-center gap-2 rounded-[14px] bg-card-2 px-3 text-[13px] text-muted ${isAndroid ? "h-11" : "h-10"}`}
              >
                <Search className="size-4" aria-hidden />
                Rechercher
              </button>
              {/* No Ctrl R on a phone. */}
              {isAndroid && (
                <button
                  type="button"
                  onClick={refresh}
                  aria-label="Actualiser"
                  className="grid size-11 place-items-center rounded-[14px] bg-card-2 text-muted active:text-fg"
                >
                  <RefreshCw className="size-4" aria-hidden />
                </button>
              )}
            </span>
          </header>

          <main className="min-h-0 flex-1 overflow-y-auto">
            {page === "week" ? (
              <Week
                settings={rules}
                myCursus={profile?.cursus ?? null}
                version={version}
                start={weekStart}
                onStart={setWeekStart}
                span={span}
                onSpan={setSpan}
                onOpen={openEvent}
                focusPerson={focusPerson}
                onFocusPerson={setFocusPerson}
                onRefresh={refresh}
                upcoming={upcoming}
                onPage={goPage}
                onMouli={(v) => (v ? openView("mouli", v) : goPage("mouli"))}
              />
            ) : (
              <div className={`mx-auto px-4 py-4 md:px-1 md:py-1 ${page === "mouli" || page === "projects" ? "max-w-[1200px]" : "max-w-4xl"}`}>
                {page === "inbox" && (
                  <Inbox writes={writes} version={version} notify={notify} onOpen={openEvent} onChanged={refresh} upcoming={upcoming} />
                )}
                {page === "modules" && <Modules settings={rules} version={version} />}
                {page === "teams" && <Teams version={version} onSettings={() => setPage("settings")} />}
                {(page === "mouli" || page === "projects") && (
                  <Views
                    key={page}
                    root={page === "mouli" ? "results" : "projects"}
                    version={version}
                    stack={stacks[page]}
                    onStack={(stack) => setStack(page, stack)}
                    onOpenEvent={(id) => openEvent(id)}
                    onSettings={() => setPage("settings")}
                    onChanged={refresh}
                    onRefresh={refresh}
                    notify={notify}
                  />
                )}
                {page === "rules" && (
                  <RulesPage
                    settings={rules}
                    myCursus={profile?.cursus ?? null}
                    notify={notify}
                    onSaved={(s) => {
                      setRules(s);
                      refresh();
                    }}
                  />
                )}
                {page === "settings" && <Settings writes={writes} toast={notify} onChanged={refresh} />}
              </div>
            )}
          </main>

          {isAndroid ? <PhoneNav page={page} onPage={goPage} /> : <BottomNav page={page} onPage={goPage} />}
        </div>

        {openId !== null && (
          <EventDialog
            key={openId}
            eventId={openId}
            version={version}
            writes={writes}
            startRegister={startRegister}
            onClose={() => openEvent(null)}
            onChanged={refresh}
            notify={notify}
          />
        )}
        {overlay === "palette" && (
          <Palette commands={commands} items={upcoming} onOpenEvent={(id) => openEvent(id)} onClose={() => setOverlay(null)} />
        )}
        {overlay === "help" && <ShortcutsHelp onClose={() => setOverlay(null)} />}
        {toast && (
          <Toast
            text={toast.text}
            onOpen={
              toast.open &&
              (() => {
                toast.open?.();
                setToast(null);
              })
            }
          />
        )}
      </div>
      </PeopleContext.Provider>
    </PrefsContext.Provider>
  );
}
