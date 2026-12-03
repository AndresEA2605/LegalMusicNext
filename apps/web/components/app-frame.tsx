"use client";

import { usePathname } from "next/navigation";
import { WorkspaceShell } from "./workspace-shell";

export function AppFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  return pathname === "/access" || pathname === "/listen" ? children : <WorkspaceShell>{children}</WorkspaceShell>;
}
