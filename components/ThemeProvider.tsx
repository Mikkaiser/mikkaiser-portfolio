"use client";

import { createContext, useCallback, useContext, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { wipeTheme } from "@/lib/theme-wipe";

export type Theme = "dark" | "light";
const STORAGE_KEY = "mk-theme";

/* The theme lives on <html data-theme>. A tiny external store lets React hydrate
   with the server value ("dark") and then switch to whatever the pre-hydration
   script applied, without a hydration mismatch. */
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const getSnapshot = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");
const getServerSnapshot = (): Theme => "dark";
function writeTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(STORAGE_KEY, t); } catch { /* storage unavailable */ }
  listeners.forEach((l) => l());
}

type Ctx = { theme: Theme; toggle: (e?: MouseEvent<HTMLElement>) => void };
const ThemeContext = createContext<Ctx>({ theme: "dark", toggle: () => {} });

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const toggle = useCallback((e?: MouseEvent<HTMLElement>) => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    const apply = () => writeTheme(next);
    if (!e || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
    // The new theme grows as a circle from the toggle, with everything that moves kept moving.
    const r = e.currentTarget.getBoundingClientRect();
    if (!wipeTheme(theme, apply, r.left + r.width / 2, r.top + r.height / 2)) apply();
  }, [theme]);

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>;
}

/** Inline script run before hydration so the stored theme applies without a flash. */
export const themeInitScript = `(function(){try{var t=localStorage.getItem('${STORAGE_KEY}');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t}}catch(e){}})();`;
