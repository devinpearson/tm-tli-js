/**
 * Light / dark / system theme, without a library. The preference lives in localStorage (absent
 * means "system"); the `dark` class on <html> is what the CSS reads (see globals.css). The inline
 * script in the root layout applies it before first paint, so a reload never flashes the wrong
 * theme; the functions below keep it right afterwards.
 */

export type ThemePreference = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "tli-theme";

/** Page backgrounds (the --background token) for the browser's theme-color and the manifest. */
export const THEME_COLORS = { light: "#ffffff", dark: "#0a0a0a" } as const;

const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Runs in <head> before the body is parsed. Kept in step with readPreference and applyTheme by
 * hand: it can't import them.
 */
export const themeInitScript = `(function(){var p;try{p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){}var d=p==="dark"||(p!=="light"&&window.matchMedia(${JSON.stringify(DARK_QUERY)}).matches);var r=document.documentElement;if(d)r.classList.add("dark");else r.classList.remove("dark")})()`;

export function parsePreference(value: string | null | undefined): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export function readPreference(): ThemePreference {
  try {
    return parsePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    // Storage blocked (private mode, cookies off): follow the system.
    return "system";
  }
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): "light" | "dark" {
  if (preference === "system") return systemDark ? "dark" : "light";
  return preference;
}

export function applyTheme(preference: ThemePreference) {
  const theme = resolveTheme(preference, window.matchMedia(DARK_QUERY).matches);
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  // The viewport's theme-color tags pick a colour by the system's scheme; whichever one matches,
  // give it the theme on screen, so a hand-picked theme also colours the browser bar.
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = THEME_COLORS[theme];
  }
}

const listeners = new Set<() => void>();

export function setPreference(preference: ThemePreference) {
  try {
    if (preference === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Not saved, but still applied for this page.
  }
  current = preference;
  applyTheme(preference);
  for (const listener of listeners) listener();
}

// What the toggle shows. Seeded from storage on first read; storage can be unreadable, so the
// in-memory value is what counts within a page.
let current: ThemePreference | null = null;

export function getPreferenceSnapshot(): ThemePreference {
  current ??= readPreference();
  return current;
}

export function getServerPreferenceSnapshot(): ThemePreference {
  return "system";
}

/**
 * For useSyncExternalStore. Also keeps the page right when the system theme changes (in system
 * mode) and when another tab changes the preference.
 */
export function subscribeToPreference(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Wires the system and cross-tab listeners once per page; returns the cleanup. */
export function watchTheme() {
  const media = window.matchMedia(DARK_QUERY);
  const onSystemChange = () => {
    if (getPreferenceSnapshot() === "system") applyTheme("system");
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
    current = readPreference();
    applyTheme(current);
    for (const listener of listeners) listener();
  };
  media.addEventListener("change", onSystemChange);
  window.addEventListener("storage", onStorage);
  // Bring the theme-color tags in line with a stored choice.
  applyTheme(getPreferenceSnapshot());
  return () => {
    media.removeEventListener("change", onSystemChange);
    window.removeEventListener("storage", onStorage);
  };
}
