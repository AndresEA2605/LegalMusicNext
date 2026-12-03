import type { Metadata } from "next";
import { AppFrame } from "../components/app-frame";
import { ThemeProvider } from "../components/theme-provider";
import "./styles.css";

export const metadata: Metadata = {
  title: "LegalMusic — Tu estudio",
  description: "Organiza contratos, pagos y proyectos musicales.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es" data-theme="dark"><body><ThemeProvider><AppFrame>{children}</AppFrame></ThemeProvider></body></html>;
}
