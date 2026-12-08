import { useEffect, useRef } from "react";

// Which build runs: the phone apps (Android, iOS) hide what only makes sense on a computer (tray,
// popup windows, autostart, local project folders, keyboard shortcuts).

const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
export const isAndroid = /android/i.test(ua);
export const isIOS = /iphone|ipad|ipod/i.test(ua);
export const isMobile = isAndroid || isIOS;

/** End of the "could not load" messages: no keyboard on a phone, the ↻ button of the top bar. */
export const RETRY = isMobile ? "Réessaie avec le bouton Actualiser ↻." : "Réessaie avec Ctrl+R.";

/**
 * Android's back button closes the open panel (activity sheet, search, "Plus") instead of leaving
 * the app: each open panel pushes a history entry, and going back closes the newest one.
 */
const panels: (() => void)[] = [];
/** History moves made here to drop the entry of a panel closed by its own button. */
let ownMoves = 0;
if (isAndroid && typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (ownMoves > 0) {
      ownMoves--;
      return;
    }
    panels.pop()?.();
  });
}

export function useBackClose(onClose: () => void, open = true) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!isAndroid || !open) return;
    const entry = () => close.current();
    panels.push(entry);
    history.pushState({ epiplanPanel: true }, "");
    return () => {
      const i = panels.indexOf(entry);
      if (i < 0) return; // closed by the back button: its entry is already gone
      panels.splice(i, 1);
      ownMoves++;
      history.back();
    };
  }, [open]);
}
