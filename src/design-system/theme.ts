import { useEffect, useState } from "react";
import type { Theme } from "../types";
export const themeStorageKey = "bookmark-library.theme";
export function readTheme(): Theme {
  try {
    const stored = localStorage.getItem(themeStorageKey);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system";
  }
}
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme =
    theme === "system"
      ? matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;
}
export function initializeTheme() {
  applyTheme(readTheme());
}
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(themeStorageKey, theme);
    } catch {}
    const media = matchMedia("(prefers-color-scheme: dark)");
    const update = () => applyTheme(theme);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme]);
  // The new theme fades across the page where the browser can do it.
  function changeTheme(next: Theme) {
    const fade =
      "startViewTransition" in document &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fade) return setTheme(next);
    document.startViewTransition(() => {
      applyTheme(next);
      setTheme(next);
    });
  }
  return { theme, setTheme: changeTheme };
}
