import { redirect } from "next/navigation";
import { ADMIN_ROLES, getSessionUser } from "@/lib/auth";
import { AdminShell } from "@/components/admin/admin-shell";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  if (!ADMIN_ROLES.includes(user.role)) {
    redirect("/mechanic/tickets");
  }

  return <AdminShell user={user}>{children}</AdminShell>;
}
