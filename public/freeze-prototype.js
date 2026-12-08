// Same as Tauri's `freezePrototype`, but only in the app's own pages: Tauri's option applies to
// every window, and my.epitech.eu does not load with a frozen Object.prototype (sign-in window).
// Loaded as a classic script in <head>, so it runs before any module of the app.
Object.freeze(Object.prototype);
