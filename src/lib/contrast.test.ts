// Every theme keeps text readable: WCAG AA, 4.5:1, for each text colour on each background.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
/** Theme ids offered on the settings page (read as text: prefs.ts needs a browser window). */
const offered = [...readFileSync(new URL("./prefs.ts", import.meta.url), "utf8").matchAll(/\{ id: "([\w-]+)", label:/g)].map((m) => m[1]);

/** Source tokens (--t-*) of each [data-theme="…"] block. */
function themes(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const [, name, body] of css.matchAll(/:root\[data-theme="([\w-]+)"\]\s*\{([^}]*)\}/g)) {
    const vars: Record<string, string> = {};
    for (const [, key, value] of body.matchAll(/--t-([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) vars[key] = value;
    out[name] = vars;
  }
  return out;
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function ratio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text tokens: body text, secondary text, and the light text of the flat (tinted) variants. */
const TEXT = ["fg", "fg-2", "muted", "accent-text", "info-text", "success-text", "warning-text", "danger-text", "secondary-text"];
const BACKGROUNDS = ["bg", "card"];

describe("theme contrast", () => {
  const all = themes();

  it("finds every theme of the settings page", () => {
    expect(offered.length).toBeGreaterThan(10);
    expect(Object.keys(all).sort()).toEqual([...offered].sort());
  });

  it("never uses zinc-500 (#71717A) for text", () => {
    for (const vars of Object.values(all)) for (const t of TEXT) expect(vars[t]?.toLowerCase()).not.toBe("#71717a");
  });

  for (const [name, vars] of Object.entries(all)) {
    it(`${name}: text colours reach 4.5:1 on its backgrounds`, () => {
      expect(TEXT.every((t) => vars[t])).toBe(true);
      const failures = TEXT.flatMap((t) =>
        BACKGROUNDS.filter((b) => ratio(vars[t], vars[b]) < 4.5).map((b) => `${t} on ${b}: ${ratio(vars[t], vars[b]).toFixed(2)}`),
      );
      expect(failures).toEqual([]);
    });
  }

  it("the primary button's text reads on its colour", () => {
    expect(ratio(all.heroui["on-accent"], all.heroui.accent)).toBeGreaterThanOrEqual(4.5);
  });
});
