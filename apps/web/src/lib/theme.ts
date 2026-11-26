import { useEffect, useState } from "react";
import { storageGet, storageSet } from "./utils";

export type ThemeMode = "light" | "dark" | "system";
const KEY = "selletiva-theme";

function apply(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", mode);
}

export function initTheme() {
  const saved = storageGet(KEY) as ThemeMode | null;
  apply(saved ?? "system");
}

export function useTheme() {
  const [mode, setMode] = useState<ThemeMode>(() => (storageGet(KEY) as ThemeMode | null) ?? "system");
  useEffect(() => {
    apply(mode);
    storageSet(KEY, mode === "system" ? null : mode);
  }, [mode]);
  const isDark =
    mode === "dark" || (mode === "system" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  return { mode, isDark, toggle: () => setMode(isDark ? "light" : "dark") };
}
