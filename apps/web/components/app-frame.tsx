"use client";

import { usePathname } from "next/navigation";
import { WorkspaceShell } from "./workspace-shell";

export function AppFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const isStandalonePrelaunch = pathname.startsWith("/prelaunch/");
  const isPlatformAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  return pathname === "/access" || pathname === "/admin-access" || pathname === "/listen" || isStandalonePrelaunch || isPlatformAdmin
    ? children
    : <WorkspaceShell>{children}</WorkspaceShell>;
}
