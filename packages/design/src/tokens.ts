export const palette = {
  charcoal: "#10120F",
  ivory: "#F2F4EB",
  lime: "#D8FF45",
  limeSoft: "#E6FF84",
  ink: "#171B14",
  paper: "#F8FAEF",
} as const;

export const themes = {
  dark: {
    background: palette.charcoal,
    surface: "#1B201A",
    surfaceRaised: "#242A22",
    text: palette.paper,
    muted: "#AEB6A5",
    faintText: "#929B89",
    border: "#FFFFFF24",
    borderStrong: "#FFFFFF38",
    accent: palette.lime,
    accentSoft: palette.limeSoft,
    accentText: palette.ink,
    accentSurface: "#D8FF4517",
    track: "#FFFFFF18",
    success: "#B7E66A",
    glass: "#171B16E8",
  },
  light: {
    background: palette.ivory,
    surface: "#FFFFFF",
    surfaceRaised: "#E8ECDF",
    text: palette.ink,
    muted: "#68715E",
    faintText: "#68715E",
    border: "#303A251F",
    borderStrong: "#303A2540",
    accent: "#C4E933",
    accentSoft: "#536D1A",
    accentText: palette.ink,
    accentSurface: "#C4E93325",
    track: "#303A2517",
    success: "#48621A",
    glass: "#F2F4EBE8",
  },
} as const;

export type ThemeMode = "dark" | "light" | "system";
export type ResolvedTheme = keyof typeof themes;
export type ThemeTokens = (typeof themes)[ResolvedTheme];
