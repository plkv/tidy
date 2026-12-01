import { useEffect, useState } from "react";
import { gridSizeConfig as config } from "../config";
export function useGridSize() {
  const [gridSize, setGridSize] = useState<number>(() => {
    try {
      const value = Number(localStorage.getItem(config.storageKey));
      return value >= config.minimum && value <= config.maximum
        ? value
        : config.defaultValue;
    } catch {
      return config.defaultValue;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(config.storageKey, String(gridSize));
    } catch {}
  }, [gridSize]);
  return { gridSize, setGridSize };
}
