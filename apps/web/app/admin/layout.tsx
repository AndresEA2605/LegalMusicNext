import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getPlatformAdminSession } from "../../lib/platform-admin";

export const dynamic = "force-dynamic";

export default async function PlatformAdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { user, isPlatformAdmin } = await getPlatformAdminSession();
  if (!user || !isPlatformAdmin) redirect("/admin-access");
  return children;
}
