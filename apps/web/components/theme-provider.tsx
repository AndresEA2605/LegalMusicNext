"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ThemeMode, ResolvedTheme } from "@legalmusic/design/tokens";

type ThemeContextValue = {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = "legalmusic-theme-v1";
const modes = new Set<string>(["dark", "light", "system"]);

function isThemeMode(value: string | null): value is ThemeMode {
  return value !== null && modes.has(value);
}

export function ThemeProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [mode, setModeState] = useState<ThemeMode>("dark");
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>("dark");

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const syncSystem = () => setSystemTheme(media.matches ? "light" : "dark");
    syncSystem();
    media.addEventListener("change", syncSystem);
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (isThemeMode(saved)) setModeState(saved);
    } catch (storageError) {
      console.error("No se pudo recuperar la preferencia de tema del navegador.", storageError);
    }
    return () => media.removeEventListener("change", syncSystem);
  }, []);

  const resolved: ResolvedTheme = mode === "system" ? systemTheme : mode;
  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
  }, [resolved]);

  const setMode = useCallback((nextMode: ThemeMode) => {
    setModeState(nextMode);
    try {
      localStorage.setItem(STORAGE_KEY, nextMode);
    } catch (storageError) {
      console.error("No se pudo guardar la preferencia de tema en el navegador.", storageError);
    }
  }, []);

  const value = useMemo(() => ({ mode, resolved, setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
