import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ReminderPopup } from "./components/ReminderPopup";
import { applyTheme, loadPrefs } from "./lib/prefs";
import "@fontsource-variable/inter";
import "./index.css";

// The same page serves the reminder popup window (index.html#reminder).
const popup = location.hash === "#reminder";
// Theme before the first paint (App applies it again on every change).
applyTheme(loadPrefs());
if (popup) document.documentElement.dataset.popup = "true";

createRoot(document.getElementById("root")!).render(<StrictMode>{popup ? <ReminderPopup /> : <App />}</StrictMode>);
