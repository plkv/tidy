import { useEffect } from "react";
import { timing } from "../config";

export function useClientVersion() {
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const loaded = document
      .querySelector('script[type="module"][src]')
      ?.getAttribute("src");
    if (!loaded) return;
    const loadedStyles = JSON.stringify(
      Array.from(
        document.querySelectorAll('link[rel="stylesheet"][href^="/assets/"]'),
      )
        .map((link) => link.getAttribute("href"))
        .sort(),
    );
    let disposed = false;
    let pending = false;
    let reloading = false;
    function canReload() {
      return (
        document.visibilityState === "visible" &&
        document.querySelector(".app-shell")?.getAttribute("data-view") ===
          "all" &&
        !document.querySelector(
          '[role="dialog"], [role="alertdialog"], .active-filter',
        ) &&
        !document.activeElement?.matches(
          'input, textarea, select, [contenteditable="true"]',
        ) &&
        !Array.from(
          document.querySelectorAll<HTMLInputElement>('input[type="search"]'),
        ).some((input) => input.value)
      );
    }
    async function check() {
      if (disposed || pending || reloading || !canReload()) return;
      pending = true;
      try {
        const response = await fetch("/api/client-version", {
          cache: "no-store",
        });
        if (!response.ok) return;
        const version = await response.json();
        if (
          version.entryScript &&
          (version.entryScript !== loaded ||
            JSON.stringify(version.stylesheets ?? []) !== loadedStyles) &&
          !disposed &&
          canReload()
        ) {
          reloading = true;
          window.location.reload();
        }
      } catch {
      } finally {
        pending = false;
      }
    }
    const timer = window.setInterval(check, timing.clientVersionPoll);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
}
