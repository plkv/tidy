import { useState } from "react";

const key = "bookmark-library.sidebar";

// Whether the sidebar is shown; the choice is remembered in this browser.
export function useSidebarOpen() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key) !== "closed";
    } catch {
      return true;
    }
  });
  function change(next: boolean) {
    setOpen(next);
    try {
      localStorage.setItem(key, next ? "open" : "closed");
    } catch {}
  }
  return [open, change] as const;
}
