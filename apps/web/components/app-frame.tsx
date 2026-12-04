"use client";

import { usePathname } from "next/navigation";
import { WorkspaceShell } from "./workspace-shell";

export function AppFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const isStandalonePrelaunch = pathname.startsWith("/prelaunch/");
  return pathname === "/access" || pathname === "/listen" || isStandalonePrelaunch
    ? children
    : <WorkspaceShell>{children}</WorkspaceShell>;
}
