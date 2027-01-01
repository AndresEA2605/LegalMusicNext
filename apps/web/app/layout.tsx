import type { Metadata, Viewport } from "next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { AppFrame } from "../components/app-frame";
import { ThemeProvider } from "../components/theme-provider";
import "./styles.css";

export const metadata: Metadata = {
  title: "LegalMusic — Tu estudio",
  description: "Organiza contratos, pagos y proyectos musicales.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es" data-theme="dark"><body><ThemeProvider><AppFrame>{children}</AppFrame></ThemeProvider><SpeedInsights /></body></html>;
}
