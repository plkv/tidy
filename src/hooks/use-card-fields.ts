import { useCallback, useEffect, useState } from "react";
import { cardFieldsConfig as config } from "../config";

export type CardField = (typeof config.fields)[number];

// Which parts of a card show, kept in this browser; all show at first.
export function useCardFields() {
  const [hidden, setHidden] = useState<CardField[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(config.storageKey) ?? "[]");
      return Array.isArray(saved)
        ? config.fields.filter((field) => saved.includes(field))
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(config.storageKey, JSON.stringify(hidden));
    } catch {}
  }, [hidden]);
  const setShown = useCallback(
    (field: CardField, shown: boolean) =>
      setHidden((current) =>
        shown
          ? current.filter((f) => f !== field)
          : config.fields.filter((f) => f === field || current.includes(f)),
      ),
    [],
  );
  // The grid hides them with CSS, so the loading cards match the real ones.
  const hide = hidden.length ? hidden.join(" ") : undefined;
  return { hidden, hide, setShown };
}
