import { useState } from "react";

export type ViewMode = "grid" | "list";
const key = "bookmark-library.view";

// Cards or rows; the choice is remembered in this browser.
export function useViewMode() {
  const [mode, setMode] = useState<ViewMode>(() => {
    try {
      return localStorage.getItem(key) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });
  function change(next: ViewMode) {
    setMode(next);
    try {
      localStorage.setItem(key, next);
    } catch {}
  }
  return [mode, change] as const;
}
