export const palette = {
  charcoal: "#0C1211",
  ivory: "#EDF3F0",
  lime: "#2EA190",
  limeSoft: "#52D1BE",
  ink: "#FFFFFF",
  paper: "#F2F7F5",
} as const;

export const themes = {
  dark: {
    background: palette.charcoal,
    surface: "#141D1B",
    surfaceRaised: "#1D2927",
    text: palette.paper,
    muted: "#A6B9B4",
    faintText: "#7F948E",
    border: "#FFFFFF1A",
    borderStrong: "#FFFFFF33",
    accent: palette.lime,
    accentSoft: palette.limeSoft,
    accentText: palette.ink,
    accentSurface: "#2EA19022",
    track: "#FFFFFF18",
    success: "#34D399",
    warning: "#FBBF24",
    danger: "#FB7185",
    info: "#38BDF8",
    glass: "#111A18EB",
  },
  light: {
    background: palette.ivory,
    surface: "#FFFFFF",
    surfaceRaised: "#EBF1ED",
    text: "#152320",
    muted: "#4F635E",
    faintText: "#667B75",
    border: "#152D281C",
    borderStrong: "#152D2836",
    accent: "#2A9A89",
    accentSoft: "#1B6E62",
    accentText: "#FFFFFF",
    accentSurface: "#2EA1901F",
    track: "#152D2814",
    success: "#15803D",
    warning: "#B45309",
    danger: "#BE123C",
    info: "#0369A1",
    glass: "#F4F8F6EE",
  },
} as const;

export type ThemeMode = "dark" | "light" | "system";
export type ResolvedTheme = keyof typeof themes;
export type ThemeTokens = (typeof themes)[ResolvedTheme];
