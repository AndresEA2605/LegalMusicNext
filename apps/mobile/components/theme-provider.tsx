import AsyncStorage from "@react-native-async-storage/async-storage";
import { themes } from "@legalmusic/design/tokens";
import type { ResolvedTheme, ThemeMode, ThemeTokens } from "@legalmusic/design/tokens";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { PropsWithChildren } from "react";
import { useColorScheme } from "react-native";

const STORAGE_KEY = "legalmusic-theme-v1";
const choices: ThemeMode[] = ["dark", "light", "system"];

type ThemeContextValue = { mode: ThemeMode; resolved: ResolvedTheme; colors: ThemeTokens; setMode: (mode: ThemeMode) => void };
const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: PropsWithChildren) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>("dark");

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (active && saved && choices.includes(saved as ThemeMode)) setModeState(saved as ThemeMode);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const resolved: ResolvedTheme = mode === "system" ? systemScheme === "light" ? "light" : "dark" : mode;
  const setMode = useCallback((nextMode: ThemeMode) => {
    setModeState(nextMode);
    AsyncStorage.setItem(STORAGE_KEY, nextMode).catch(() => undefined);
  }, []);
  const value = useMemo(() => ({ mode, resolved, colors: themes[resolved], setMode }), [mode, resolved, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
